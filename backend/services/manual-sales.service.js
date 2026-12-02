'use strict';

const { AppError } = require('./catalog.service');

function requireId(value, label='Identificador') {
  const n=Number(value);
  if(!Number.isSafeInteger(n)||n<1) throw new AppError(`${label} inválido.`);
  return n;
}
function cleanText(value,label,max=500) {
  if(value===undefined||value===null||String(value).trim()==='') return null;
  const v=String(value).trim();
  if(v.length>max) throw new AppError(`${label} deve ter no máximo ${max} caracteres.`);
  return v;
}
function cleanDate(value,label='Data da venda') {
  const v=String(value||'').trim();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new AppError(`${label} inválida. Use AAAA-MM-DD.`);
  const parsed=new Date(`${v}T12:00:00Z`);
  if(Number.isNaN(parsed.getTime())||parsed.toISOString().slice(0,10)!==v) throw new AppError(`${label} inválida.`);
  return v;
}
function moneyCents(value,centsValue,label,{optional=false}={}) {
  if(centsValue!==undefined&&centsValue!==null&&centsValue!=='') {
    const n=Number(centsValue);
    if(!Number.isSafeInteger(n)||n<0) throw new AppError(`${label} inválido.`);
    return n;
  }
  if(value===undefined||value===null||String(value).trim()==='') {
    if(optional) return null;
    throw new AppError(`Informe ${label}.`);
  }
  let raw=String(value).trim().replace(/^R\$\s*/i,'');
  if(raw.includes(',')) raw=raw.replace(/\./g,'').replace(',','.');
  if(!/^\d+(?:\.\d{1,2})?$/.test(raw)) throw new AppError(`${label} inválido.`);
  const [whole,decimal='']=raw.split('.');
  const result=Number(whole)*100+Number((decimal+'00').slice(0,2));
  if(!Number.isSafeInteger(result)) throw new AppError(`${label} excede o limite permitido.`);
  return result;
}
function quantity(input,unit,index) {
  const raw=String(input??'').trim().replace(',','.');
  if(unit==='piece') {
    const n=Number(raw);
    if(!/^\d+$/.test(raw)||!Number.isSafeInteger(n)||n<1) throw new AppError(`Item ${index}: informe uma quantidade inteira de peças maior que zero.`);
    return {pieces:n,grams:0,base:n};
  }
  if(!/^\d+(?:\.\d{1,3})?$/.test(raw)) throw new AppError(`Item ${index}: informe kg com até três casas decimais.`);
  const [whole,decimal='']=raw.split('.');
  const grams=Number(whole)*1000+Number((decimal+'000').slice(0,3));
  if(!Number.isSafeInteger(grams)||grams<1) throw new AppError(`Item ${index}: o peso deve ser maior que zero.`);
  return {pieces:0,grams,base:grams};
}
function currentPrice(db,product,unit) {
  const row=db.prepare(`SELECT price_cents FROM product_prices WHERE product_id=? AND unit=? AND valid_until IS NULL ORDER BY valid_from DESC,id DESC LIMIT 1`).get(product.id,unit);
  if(row) return Number(row.price_cents);
  return product.sale_unit===unit&&product.default_sale_price_cents!==null?Number(product.default_sale_price_cents):null;
}
function serial(db,table,column,prefix) {
  const latest=db.prepare(`SELECT ${column} AS value FROM ${table} WHERE ${column} LIKE ? ORDER BY id DESC LIMIT 1`).get(`${prefix}%`);
  const next=latest?Number(String(latest.value).slice(prefix.length))+1:1;
  return `${prefix}${String(next).padStart(4,'0')}`;
}
function normalizeItems(db,items) {
  if(!Array.isArray(items)||items.length<1||items.length>100) throw new AppError('Adicione de 1 a 100 itens à venda avulsa.');
  return items.map((input,index)=>{
    const productId=requireId(input.product_id??input.productId,`Produto do item ${index+1}`);
    const product=db.prepare('SELECT * FROM products WHERE id=?').get(productId);
    if(!product) throw new AppError(`Produto do item ${index+1} não encontrado.`,404);
    if(!product.is_active) throw new AppError(`O produto ${product.name} está inativo.`,409);
    if(Number(product.tracks_inventory)!==0) throw new AppError(`O produto ${product.name} controla estoque. Vendas com esse produto devem seguir o fluxo normal de pedido e entrega.`,409,'MANUAL_SALE_STOCK_TRACKED_PRODUCT');
    const unit=String(input.unit||product.sale_unit||'kg');
    if(!['piece','kg'].includes(unit)) throw new AppError(`Unidade inválida no item ${index+1}.`);
    const qty=quantity(input.quantity??(unit==='piece'?input.quantity_pieces:input.weight_kg),unit,index+1);
    let unitPrice=moneyCents(input.unit_price,input.unit_price_cents,`preço de venda do item ${index+1}`,{optional:true});
    if(unitPrice===null) unitPrice=currentPrice(db,product,unit);
    if(unitPrice===null||unitPrice<1) throw new AppError(`Informe o preço de venda por ${unit==='piece'?'peça':'kg'} do item ${index+1}.`);
    const discount=moneyCents(input.discount,input.discount_cents,`desconto do item ${index+1}`,{optional:true})??0;
    const gross=unit==='piece'?qty.base*unitPrice:Math.round(qty.base*unitPrice/1000);
    if(discount>gross) throw new AppError(`O desconto do item ${index+1} não pode superar o valor bruto.`);
    const unitCost=moneyCents(input.unit_cost,input.unit_cost_cents,`custo de aquisição do item ${index+1}`,{optional:true});
    const costKnown=unitCost!==null;
    const costTotal=!costKnown?0:(unit==='piece'?qty.base*unitCost:Math.round(qty.base*unitCost/1000));
    return {
      product,product_id:productId,unit,quantity_pieces:qty.pieces,weight_grams:qty.grams,
      quantity_base:qty.base,unit_price_cents:unitPrice,discount_cents:discount,
      gross_cents:gross,total_cents:gross-discount,unit_cost_cents:unitCost,
      cost_snapshot_cents:costTotal,cost_is_known:costKnown?1:0,
      description:cleanText(input.description??input.notes,`Descrição do item ${index+1}`,300)
    };
  });
}
function createManualSale(db,input={}) {
  const customerId=requireId(input.customer_id??input.customerId,'Cliente');
  const customer=db.prepare('SELECT * FROM customers WHERE id=?').get(customerId);
  if(!customer) throw new AppError('Cliente não encontrado.',404);
  const soldAt=cleanDate(input.sold_at??input.date,'Data da venda');
  const dueDate=input.due_date?cleanDate(input.due_date,'Vencimento'):null;
  if(dueDate&&dueDate<soldAt) throw new AppError('O vencimento não pode ser anterior à data da venda.');
  const notes=cleanText(input.notes,'Observações da venda',2000);
  const items=normalizeItems(db,input.items);
  const gross=items.reduce((sum,item)=>sum+item.gross_cents,0);
  const discount=items.reduce((sum,item)=>sum+item.discount_cents,0);
  const total=gross-discount;
  const costIncomplete=items.filter(item=>!item.cost_is_known).length;
  const now=new Date().toISOString();

  return db.transaction(()=>{
    const month=soldAt.slice(0,7).replace('-','');
    const orderNumber=serial(db,'customer_orders','order_number',`AVU-PED-${month}-`);
    const deliveryNumber=serial(db,'deliveries','delivery_number',`AVU-ENT-${month}-`);
    const saleNumber=serial(db,'sales','sale_number',`VEN-${month}-`);

    const orderResult=db.prepare(`INSERT INTO customer_orders
      (order_number,customer_id,ordered_at,expected_delivery_date,status,notes,origin)
      VALUES(?,?,?,?,'delivered',?,'manual_sale')`).run(orderNumber,customerId,soldAt,soldAt,notes||'Venda avulsa/histórica sem movimentação de estoque.');
    const orderId=Number(orderResult.lastInsertRowid);
    const insertOrderItem=db.prepare(`INSERT INTO order_items
      (order_id,product_id,quantity_pieces,weight_grams,unit,quoted_unit_price_cents,notes,product_name_snapshot,product_code_snapshot)
      VALUES(?,?,?,?,?,?,?,?,?)`);
    const orderItemIds=[];
    for(const item of items) {
      const result=insertOrderItem.run(orderId,item.product_id,item.quantity_pieces,item.weight_grams,item.unit,item.unit_price_cents,item.description,item.product.name,item.product.code);
      orderItemIds.push(Number(result.lastInsertRowid));
    }
    db.prepare(`INSERT INTO order_status_history(order_id,from_status,to_status,notes)
      VALUES(?,NULL,'delivered','Venda avulsa/histórica registrada sem pedido operacional e sem baixa de estoque.')`).run(orderId);

    const deliveryResult=db.prepare(`INSERT INTO deliveries
      (delivery_number,customer_order_id,status,scheduled_at,delivered_at,confirmed_at,notes,origin)
      VALUES(?,?,'confirmed',?,?,?,?,'manual_sale')`).run(deliveryNumber,orderId,soldAt,soldAt,now,notes||'Venda avulsa/histórica; não movimenta estoque.');
    const deliveryId=Number(deliveryResult.lastInsertRowid);

    const insertDeliveryItem=db.prepare(`INSERT INTO delivery_items
      (delivery_id,order_item_id,product_id,quantity_pieces,weight_grams,unit,unit_price_cents,discount_cents,cost_snapshot_cents,cost_is_known)
      VALUES(?,?,?,?,?,?,?,?,?,?)`);
    const deliveryItemIds=[];
    for(let i=0;i<items.length;i++) {
      const item=items[i];
      const result=insertDeliveryItem.run(deliveryId,orderItemIds[i],item.product_id,item.quantity_pieces,item.weight_grams,item.unit,item.unit_price_cents,item.discount_cents,item.cost_snapshot_cents,item.cost_is_known);
      deliveryItemIds.push(Number(result.lastInsertRowid));
    }

    const saleResult=db.prepare(`INSERT INTO sales
      (sale_number,delivery_id,customer_id,sold_at,gross_cents,discount_cents,total_cents,status,origin)
      VALUES(?,?,?,?,?,?,?,'active','manual_sale')`).run(saleNumber,deliveryId,customerId,soldAt,gross,discount,total);
    const saleId=Number(saleResult.lastInsertRowid);
    const insertSaleItem=db.prepare(`INSERT INTO sale_items
      (sale_id,delivery_item_id,product_id,quantity_pieces,weight_grams,unit,unit_price_cents,discount_cents,cost_snapshot_cents,cost_is_known,description)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
    for(let i=0;i<items.length;i++) {
      const item=items[i];
      insertSaleItem.run(saleId,deliveryItemIds[i],item.product_id,item.quantity_pieces,item.weight_grams,item.unit,item.unit_price_cents,item.discount_cents,item.cost_snapshot_cents,item.cost_is_known,item.description);
    }
    const receivable=db.prepare(`INSERT INTO receivables(sale_id,customer_id,total_cents,due_date,status)
      VALUES(?,?,?,?,?)`).run(saleId,customerId,total,dueDate,total===0?'paid':'open');
    const saleAfter=db.prepare(`SELECT * FROM sales WHERE id=?`).get(saleId);
    db.prepare(`INSERT INTO audit_logs(entity_type,entity_id,action,after_json,reason)
      VALUES('sale',?,'create',?,'Venda avulsa/histórica sem movimentação de estoque')`).run(saleId,JSON.stringify({sale:saleAfter,customer:customer.name,order_id:orderId,delivery_id:deliveryId,receivable_id:Number(receivable.lastInsertRowid),cost_incomplete_items:costIncomplete}));
    return {id:saleId,sale_number:saleNumber,order_id:orderId,delivery_id:deliveryId,receivable_id:Number(receivable.lastInsertRowid),sold_at:soldAt,total_cents:total,cost_incomplete_items:costIncomplete};
  })();
}
function updateManualSaleItemCost(db,saleIdValue,itemIdValue,input={}) {
  const saleId=requireId(saleIdValue,'Venda');
  const itemId=requireId(itemIdValue,'Item da venda');
  const unitCost=moneyCents(input.unit_cost,input.unit_cost_cents,'custo unitário');
  return db.transaction(()=>{
    const sale=db.prepare('SELECT * FROM sales WHERE id=?').get(saleId);
    if(!sale) throw new AppError('Venda não encontrada.',404);
    if(sale.origin!=='manual_sale'||sale.status!=='active') throw new AppError('O custo só pode ser ajustado em uma venda avulsa/histórica ativa.',409);
    const item=db.prepare(`SELECT si.*,p.name AS product_name FROM sale_items si JOIN products p ON p.id=si.product_id WHERE si.id=? AND si.sale_id=?`).get(itemId,saleId);
    if(!item) throw new AppError('Item da venda não encontrado.',404);
    const totalCost=item.unit==='piece'?Number(item.quantity_pieces)*unitCost:Math.round(Number(item.weight_grams)*unitCost/1000);
    const before={...item};
    db.prepare('UPDATE sale_items SET cost_snapshot_cents=?,cost_is_known=1 WHERE id=?').run(totalCost,itemId);
    db.prepare('UPDATE delivery_items SET cost_snapshot_cents=?,cost_is_known=1 WHERE id=?').run(totalCost,item.delivery_item_id);
    const after=db.prepare('SELECT * FROM sale_items WHERE id=?').get(itemId);
    db.prepare(`INSERT INTO audit_logs(entity_type,entity_id,action,before_json,after_json,reason)
      VALUES('sale_item',?,'update',?,?,'Custo de aquisição informado/corrigido em venda avulsa')`).run(itemId,JSON.stringify(before),JSON.stringify(after));
    return after;
  })();
}

module.exports={createManualSale,updateManualSaleItemCost};
