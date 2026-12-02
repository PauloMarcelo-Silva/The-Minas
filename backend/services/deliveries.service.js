'use strict';
const {AppError} = require('./catalog.service');
const {getOrder} = require('./orders.service');

function id(value,name='Identificador') {
  const n=Number(value);
  if(!Number.isSafeInteger(n)||n<1)throw new AppError(`${name} inválido.`);
  return n;
}
function date(value,name='Data') {
  const v=String(value||new Date().toISOString().slice(0,10)).slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(v))throw new AppError(`${name} inválida.`);
  const check=new Date(v+'T12:00:00Z');
  if(Number.isNaN(check.getTime())||check.toISOString().slice(0,10)!==v)throw new AppError(`${name} inválida.`);
  return v;
}
function text(value,max=2000) {
  if(value===undefined||value===null||String(value).trim()==='')return null;
  const v=String(value).trim();
  if(v.length>max)throw new AppError(`Texto excede ${max} caracteres.`);
  return v;
}
function money(value,name,optional=false) {
  if(value===undefined||value===null||value===''){
    if(optional)return null;
    throw new AppError(`Informe ${name}.`);
  }
  const s=String(value).trim().replace(/^R\$\s*/i,'');
  const formatted=s.includes(',')?s.replace(/\./g,'').replace(',','.'):s;
  if(!/^\d+(?:\.\d{1,2})?$/.test(formatted))throw new AppError(`${name} inválido.`);
  const [whole,dec='']=formatted.split('.');
  const result=Number(whole)*100+Number((dec+'00').slice(0,2));
  if(!Number.isSafeInteger(result))throw new AppError(`${name} excede o limite.`);
  return result;
}
function quantity(value,unit,name) {
  const raw=String(value??'').trim().replace(',','.');
  if(unit==='piece'){
    const q=Number(raw);
    if(!/^\d+$/.test(raw)||!Number.isSafeInteger(q)||q<1)throw new AppError(`${name}: informe peças inteiras maiores que zero.`);
    return q;
  }
  if(!/^\d+(?:\.\d{1,3})?$/.test(raw))throw new AppError(`${name}: informe kg positivos com até três casas.`);
  const [w,d='']=raw.split('.');
  const q=Number(w)*1000+Number((d+'000').slice(0,3));
  if(!Number.isSafeInteger(q)||q<1)throw new AppError(`${name}: o peso deve ser maior que zero.`);
  return q;
}
function serial(db,table,column,prefix,iso) {
  const month=iso.slice(0,7).replace('-','');
  const full=`${prefix}-${month}-`;
  const last=db.prepare(`SELECT ${column} AS number FROM ${table} WHERE ${column} LIKE ? ORDER BY id DESC LIMIT 1`).get(full+'%');
  return full+String(last?Number(last.number.slice(full.length))+1:1).padStart(4,'0');
}
function orderItemsWithRemaining(db,orderId) {
  const order=getOrder(db,orderId);
  const items=order.items.map(item=>{
    const delivered=db.prepare(`SELECT COALESCE(SUM(CASE WHEN d.status='confirmed' THEN CASE WHEN di.unit='piece' THEN di.quantity_pieces ELSE di.weight_grams END ELSE 0 END),0) AS delivered
      FROM delivery_items di JOIN deliveries d ON d.id=di.delivery_id WHERE di.order_item_id=?`).get(item.id).delivered;
    const original=item.unit==='piece'?item.quantity_pieces:item.weight_grams;
    return {...item,original_quantity:original,delivered_quantity:delivered,remaining_quantity:Math.max(0,original-delivered)};
  });
  return {...order,items};
}
function listEligibleOrders(db) {
  return db.prepare(`SELECT o.id,o.order_number,o.ordered_at,COALESCE(o.expected_delivery_date,o.ordered_at) AS expected_delivery_date,o.status,c.name AS customer_name
    FROM customer_orders o JOIN customers c ON c.id=o.customer_id
    WHERE o.status IN ('confirmed','partially_delivered') AND o.origin='customer_order'
      AND NOT EXISTS (SELECT 1 FROM record_voids rv WHERE rv.entity_type='order' AND rv.entity_id=o.id)
      AND NOT EXISTS (SELECT 1 FROM deliveries d WHERE d.customer_order_id=o.id AND d.status IN ('draft','preparing'))
    ORDER BY COALESCE(o.expected_delivery_date,o.ordered_at) DESC,o.id DESC`).all();
}
function getDelivery(db,deliveryId) {
  const delivery=db.prepare(`SELECT d.*,co.order_number,co.customer_id,co.status AS order_status,c.name AS customer_name
    FROM deliveries d JOIN customer_orders co ON co.id=d.customer_order_id
      JOIN customers c ON c.id=co.customer_id WHERE d.id=?`).get(id(deliveryId,'Entrega'));
  if(!delivery)throw new AppError('Entrega não encontrada.',404,'DELIVERY_NOT_FOUND');
  const items=db.prepare(`SELECT di.*,oi.quantity_pieces AS ordered_pieces,oi.weight_grams AS ordered_weight_grams,
    COALESCE(oi.product_name_snapshot,p.name) AS product_name,p.code AS product_code
    FROM delivery_items di JOIN order_items oi ON oi.id=di.order_item_id
    JOIN products p ON p.id=di.product_id WHERE di.delivery_id=? ORDER BY di.id`).all(delivery.id)
    .map(item=>({...item,gross_cents:item.unit==='piece'?item.quantity_pieces*item.unit_price_cents:Math.round(item.weight_grams*item.unit_price_cents/1000)}));
  const sale=db.prepare(`SELECT s.*,r.id AS receivable_id,r.status AS receivable_status
    FROM sales s LEFT JOIN receivables r ON r.sale_id=s.id WHERE s.delivery_id=?`).get(delivery.id)||null;
  return {...delivery,items,sale,
    gross_cents:items.reduce((n,x)=>n+x.gross_cents,0),
    discount_cents:items.reduce((n,x)=>n+x.discount_cents,0),
    total_cents:items.reduce((n,x)=>n+x.gross_cents-x.discount_cents,0)};
}
function listDeliveries(db,query={}) {
  const status=String(query.status||'all');
  if(!['all','draft','preparing','confirmed','cancelled'].includes(status))throw new AppError('Filtro de entregas inválido.');
  return db.prepare(`SELECT d.id,d.delivery_number,d.customer_order_id,d.status,d.scheduled_at,d.delivered_at,d.confirmed_at,
      c.name AS customer_name,co.order_number,
      s.sale_number,s.total_cents
    FROM deliveries d JOIN customer_orders co ON co.id=d.customer_order_id
    JOIN customers c ON c.id=co.customer_id LEFT JOIN sales s ON s.delivery_id=d.id
    WHERE d.origin='customer_order' AND (?='all' OR d.status=?) ORDER BY d.id DESC`).all(status,status);
}
function createDelivery(db,input) {
  const orderId=id(input.orderId??input.customer_order_id,'Pedido');
  const scheduledAt=input.scheduled_at?date(input.scheduled_at,'Data prevista'):null;
  const notes=text(input.notes);
  const itemsInput=input.items;
  if(!Array.isArray(itemsInput)||itemsInput.length<1||itemsInput.length>100)throw new AppError('Informe de 1 a 100 itens da entrega.');
  return db.transaction(()=>{
    const order=orderItemsWithRemaining(db,orderId);
    if(!['confirmed','partially_delivered'].includes(order.status))throw new AppError('Apenas pedidos confirmados com saldo podem ser entregues.',409);
    if(db.prepare("SELECT id FROM deliveries WHERE customer_order_id=? AND status IN ('draft','preparing') LIMIT 1").get(orderId))
      throw new AppError('Finalize ou cancele a entrega em rascunho antes de criar outra.',409);
    const map=new Map(order.items.map(item=>[item.id,item]));
    const seen=new Set();
    const items=itemsInput.map((inputItem,index)=>{
      const itemId=id(inputItem.order_item_id??inputItem.orderItemId,`Item ${index+1}`);
      if(seen.has(itemId))throw new AppError('O mesmo item do pedido não pode aparecer duas vezes na entrega.');
      seen.add(itemId);
      const item=map.get(itemId);
      if(!item)throw new AppError('O produto selecionado não pertence ao pedido.',409);
      const unit=item.unit;
      const qty=quantity(inputItem.quantity??(unit==='piece'?(inputItem.quantity_pieces):(inputItem.weight_kg)),unit,`Item ${index+1}`);
      if(qty>item.remaining_quantity)throw new AppError(`A quantidade de ${item.product_name} ultrapassa o saldo pendente do pedido.`,409);
      const unitPrice=money(inputItem.unit_price??(inputItem.unit_price_cents===undefined?undefined:(Number(inputItem.unit_price_cents)/100).toFixed(2)),`preço de ${item.product_name}`,true);
      const price=unitPrice===null?item.quoted_unit_price_cents:unitPrice;
      if(price===null||price===undefined)throw new AppError(`Informe o preço de venda de ${item.product_name}.`);
      const gross=unit==='piece'?qty*price:Math.round(qty*price/1000);
      const discount=money(inputItem.discount??'0',`desconto de ${item.product_name}`);
      if(discount>gross)throw new AppError(`Desconto de ${item.product_name} não pode exceder o valor do item.`);
      return {orderItemId:itemId,productId:item.product_id,unit,qty,unitPrice:price,discount};
    });
    const deliveryNo=serial(db,'deliveries','delivery_number','ENT',scheduledAt||date());
    const result=db.prepare(`INSERT INTO deliveries (delivery_number,customer_order_id,status,scheduled_at,notes)
      VALUES (?,?,'draft',?,?)`).run(deliveryNo,orderId,scheduledAt,notes);
    const deliveryId=Number(result.lastInsertRowid);
    const insert=db.prepare(`INSERT INTO delivery_items (delivery_id,order_item_id,product_id,quantity_pieces,weight_grams,unit,unit_price_cents,discount_cents,cost_snapshot_cents)
      VALUES (?,?,?,?,?,?,?,?,0)`);
    for(const item of items)insert.run(deliveryId,item.orderItemId,item.productId,item.unit==='piece'?item.qty:0,item.unit==='kg'?item.qty:0,item.unit,item.unitPrice,item.discount);
    const created=getDelivery(db,deliveryId);
    db.prepare(`INSERT INTO audit_logs (entity_type,entity_id,action,after_json,reason)
      VALUES ('delivery',?,'create',?,'Separação de mercadoria')`).run(deliveryId,JSON.stringify(created));
    return created;
  })();
}
function confirmDelivery(db,deliveryId,input={}) {
  const deliveryDate=date(input.delivered_at,'Data da entrega');
  return db.transaction(()=>{
    const delivery=getDelivery(db,deliveryId);
    if(!['draft','preparing'].includes(delivery.status))throw new AppError('Esta entrega já foi finalizada ou cancelada.',409);
    const order=orderItemsWithRemaining(db,delivery.customer_order_id);
    if(!['confirmed','partially_delivered'].includes(order.status))throw new AppError('Pedido não permite entrega nesta situação.',409);
    for(const item of delivery.items){
      const related=order.items.find(row=>row.id===item.order_item_id);
      const qty=item.unit==='piece'?item.quantity_pieces:item.weight_grams;
      if(!related||qty>related.remaining_quantity)throw new AppError('Quantidade excede o saldo restante do pedido.',409);
    }
    // Checagem ANTES de quaisquer baixas para não reservar estoque de outro cliente.
    const required=new Map();
    for(const item of delivery.items){
      const key=`${item.product_id}:${item.unit}`;
      required.set(key,(required.get(key)||0)+(item.unit==='piece'?item.quantity_pieces:item.weight_grams));
    }
    for(const [key,needed] of required){
      const [productId,unit]=key.split(':');
      const balance=db.prepare('SELECT quantity FROM inventory_balances WHERE product_id=? AND unit=?').get(Number(productId),unit);
      const reservedOthers=db.prepare(`SELECT COALESCE(SUM(CASE WHEN oi.unit='piece' THEN r.quantity_pieces ELSE r.weight_grams END),0) AS qty
        FROM order_reservations r JOIN order_items oi ON oi.id=r.order_item_id
        JOIN customer_orders co ON co.id=oi.order_id
        WHERE oi.product_id=? AND oi.unit=? AND oi.order_id<>? AND r.status='active'
          AND co.status IN ('confirmed','partially_delivered')`).get(Number(productId),unit,delivery.customer_order_id).qty;
      if(!balance||balance.quantity<needed||balance.quantity-reservedOthers<needed)throw new AppError(`Estoque insuficiente para confirmar a entrega do produto #${productId} (${unit==='kg'?'kg':'peças'}). Saldo de outros pedidos reservados foi respeitado.`,409,'INSUFFICIENT_STOCK');
    }
    // Uma entrega confirmada gera exatamente uma venda, com valor e custo congelados.
    const saleNumber=serial(db,'sales','sale_number','VEN',deliveryDate);
    const insertSale=db.prepare(`INSERT INTO sales (sale_number,delivery_id,customer_id,sold_at,gross_cents,discount_cents,total_cents)
      VALUES (?,?,?,?,?,?,?)`);
    const saleResult=insertSale.run(saleNumber,delivery.id,delivery.customer_id,deliveryDate,delivery.gross_cents,delivery.discount_cents,delivery.total_cents);
    const saleId=Number(saleResult.lastInsertRowid);
    for(const item of delivery.items){
      const qty=item.unit==='piece'?item.quantity_pieces:item.weight_grams;
      const balance=db.prepare(`SELECT quantity,total_cost_cents FROM inventory_balances WHERE product_id=? AND unit=?`).get(item.product_id,item.unit);
      if(!balance||balance.quantity<qty||balance.quantity<=0)throw new AppError('Estoque insuficiente.',409);
      const cost=qty===balance.quantity?balance.total_cost_cents:Math.round(balance.total_cost_cents*qty/balance.quantity);
      const afterQty=balance.quantity-qty;
      const afterCost=balance.total_cost_cents-cost;
      db.prepare(`UPDATE inventory_balances SET quantity=?,total_cost_cents=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE product_id=? AND unit=?`).run(afterQty,afterCost,item.product_id,item.unit);
      db.prepare('UPDATE delivery_items SET cost_snapshot_cents=? WHERE id=?').run(cost,item.id);
      const saleItem=db.prepare(`INSERT INTO sale_items (sale_id,delivery_item_id,product_id,quantity_pieces,weight_grams,unit,unit_price_cents,discount_cents,cost_snapshot_cents)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(saleId,item.id,item.product_id,item.quantity_pieces,item.weight_grams,item.unit,item.unit_price_cents,item.discount_cents,cost);
      db.prepare(`INSERT INTO inventory_delivery_outflows (delivery_item_id,sale_item_id,product_id,unit,quantity_delta,value_delta_cents,quantity_after,value_after_cents,occurred_at)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(item.id,Number(saleItem.lastInsertRowid),item.product_id,item.unit,-qty,-cost,afterQty,afterCost,deliveryDate);
      // Atualizar a reserva de demanda: pedido original foi confirmado sem dar baixa.
      const reservations=db.prepare(`SELECT id,quantity_pieces,weight_grams FROM order_reservations
        WHERE order_item_id=? AND status='active' ORDER BY id`).all(item.order_item_id);
      let remaining=qty;
      for(const reservation of reservations){
        if(remaining<=0)break;
        const current=item.unit==='piece'?reservation.quantity_pieces:reservation.weight_grams;
        const consumed=Math.min(remaining,current);
        remaining-=consumed;
        const newQty=current-consumed;
        // CHECK legado proíbe ambas as quantidades zeradas mesmo com status released.
        // Ao liberar totalmente, conservamos o snapshot histórico da reserva.
        const nextPiece=item.unit==='piece'?(newQty===0?current:newQty):reservation.quantity_pieces;
        const nextGram=item.unit==='kg'?(newQty===0?current:newQty):reservation.weight_grams;
        db.prepare(`UPDATE order_reservations SET quantity_pieces=?,weight_grams=?,status=?,released_at=CASE WHEN ?=0 THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE released_at END
          WHERE id=?`).run(nextPiece,nextGram,newQty===0?'released':'active',newQty,reservation.id);
      }
      if(remaining>0)throw new AppError(`A reserva de ${item.product_name} está inconsistente. Operação desfeita.`,409);
    }
    db.prepare(`INSERT INTO receivables (sale_id,customer_id,total_cents,status) VALUES (?,?,?,?)`)
      .run(saleId,delivery.customer_id,delivery.total_cents,delivery.total_cents===0?'paid':'open');
    db.prepare(`UPDATE deliveries SET status='confirmed',delivered_at=?,confirmed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).run(deliveryDate,delivery.id);
    const remaining=orderItemsWithRemaining(db,order.id).items.some(item=>item.remaining_quantity>0);
    const orderStatus=remaining?'partially_delivered':'delivered';
    db.prepare(`UPDATE customer_orders SET status=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).run(orderStatus,order.id);
    db.prepare(`INSERT INTO order_status_history (order_id,from_status,to_status,notes) VALUES (?,?,?,?)`)
      .run(order.id,order.status,orderStatus,`Entrega ${delivery.delivery_number} confirmada. Venda ${saleNumber} gerada.`);
    const after=getDelivery(db,delivery.id);
    db.prepare(`INSERT INTO audit_logs(entity_type,entity_id,action,after_json,reason)
      VALUES ('delivery',?,'confirm',?,'Venda, baixa física e conta a receber geradas em transação')`).run(delivery.id,JSON.stringify(after));
    return after;
  })();
}
function cancelDelivery(db,deliveryId) {
  return db.transaction(()=>{
    const before=getDelivery(db,deliveryId);
    if(!['draft','preparing'].includes(before.status))throw new AppError('Somente entregas não confirmadas podem ser canceladas.',409);
    db.prepare(`UPDATE deliveries SET status='cancelled',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).run(before.id);
    const after=getDelivery(db,before.id);
    db.prepare(`INSERT INTO audit_logs (entity_type,entity_id,action,before_json,after_json,reason)
      VALUES ('delivery',?,'cancel',?,?,'Cancelamento de rascunho')`).run(before.id,JSON.stringify(before),JSON.stringify(after));
    return after;
  })();
}
function listSales(db,query={}) {
  const from=query.from?date(query.from,'Data inicial'):null;
  const to=query.to?date(query.to,'Data final'):null;
  if(from&&to&&from>to)throw new AppError('Data inicial posterior à data final.');
  return db.prepare(`SELECT s.*,d.delivery_number,co.order_number,c.name AS customer_name,r.id AS receivable_id,r.status AS receivable_status,
      CASE WHEN EXISTS (SELECT 1 FROM sale_items si WHERE si.sale_id=s.id AND si.cost_is_known=0) THEN NULL
        ELSE COALESCE((SELECT SUM(si.cost_snapshot_cents) FROM sale_items si WHERE si.sale_id=s.id),0) END AS cost_cents,
      EXISTS (SELECT 1 FROM sale_items si WHERE si.sale_id=s.id AND si.cost_is_known=0) AS costs_incomplete
    FROM sales s JOIN deliveries d ON d.id=s.delivery_id
    JOIN customer_orders co ON co.id=d.customer_order_id
    JOIN customers c ON c.id=s.customer_id
    LEFT JOIN receivables r ON r.sale_id=s.id
    WHERE s.status='active' AND (? IS NULL OR s.sold_at>=?) AND (? IS NULL OR s.sold_at<=?)
    ORDER BY s.sold_at DESC,s.id DESC`).all(from,from,to,to);
}
function getSale(db,saleId) {
  const sale=db.prepare(`SELECT s.*,d.delivery_number,co.order_number,c.name AS customer_name,
      r.id AS receivable_id,r.status AS receivable_status
    FROM sales s JOIN deliveries d ON d.id=s.delivery_id
    JOIN customer_orders co ON co.id=d.customer_order_id JOIN customers c ON c.id=s.customer_id
    LEFT JOIN receivables r ON r.sale_id=s.id WHERE s.id=?`).get(id(saleId,'Venda'));
  if(!sale)throw new AppError('Venda não encontrada.',404);
  const items=db.prepare(`SELECT si.*,p.name AS product_name FROM sale_items si
    JOIN products p ON p.id=si.product_id WHERE si.sale_id=? ORDER BY si.id`).all(sale.id);
  const costIncompleteItems=items.filter(item=>Number(item.cost_is_known)===0).length;
  const costCents=costIncompleteItems?null:items.reduce((sum,item)=>sum+Number(item.cost_snapshot_cents),0);
  return {...sale,items,cost_cents:costCents,costs_incomplete:costIncompleteItems>0,cost_incomplete_items:costIncompleteItems};
}
module.exports={listEligibleOrders,orderItemsWithRemaining,listDeliveries,getDelivery,createDelivery,confirmDelivery,cancelDelivery,listSales,getSale};
