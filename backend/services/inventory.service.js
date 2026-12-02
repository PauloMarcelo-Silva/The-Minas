'use strict';
const { AppError } = require('./catalog.service');

function requireId(value, name) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw new AppError(`${name} inválido.`);
  return n;
}
function parseQuantity(input, unit) {
  const value = String(input ?? '').trim().replace(',', '.');
  if (unit === 'piece') {
    if (!/^\d+$/.test(value)) throw new AppError('Peças devem ser números inteiros.');
    const n = Number(value);
    if (!Number.isSafeInteger(n) || n < 1) throw new AppError('A quantidade de peças deve ser maior que zero.');
    return n;
  }
  if (!/^\d+(?:\.\d{1,3})?$/.test(value)) throw new AppError('Peso deve ser positivo, com no máximo três casas decimais.');
  const [whole, dec = ''] = value.split('.');
  const grams = Number(whole) * 1000 + Number((dec + '000').slice(0,3));
  if (!Number.isSafeInteger(grams) || grams < 1) throw new AppError('O peso deve ser maior que zero.');
  return grams;
}
function parseMoney(value) {
  if (value === '' || value === undefined || value === null) return null;
  const raw = String(value).trim().replace(/^R\$\s*/i, '').replace(',', '.');
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) throw new AppError('Custo informado inválido.');
  const [whole, dec = ''] = raw.split('.');
  const cents = Number(whole) * 100 + Number((dec + '00').slice(0,2));
  if (!Number.isSafeInteger(cents)) throw new AppError('Custo fora do limite permitido.');
  return cents;
}
function getBalance(db, productId, unit) {
  return db.prepare('SELECT quantity, total_cost_cents FROM inventory_balances WHERE product_id=? AND unit=?').get(productId, unit) || {quantity:0,total_cost_cents:0};
}
function adjustBalance(db, {productId,unit,delta,costCents,movementType,reason,occurredAt,receiptItemId = null}) {
  if (!['piece','kg'].includes(unit)) throw new AppError('Unidade inválida.');
  const current = getBalance(db, productId, unit);
  const nextQuantity = current.quantity + delta;
  if (nextQuantity < 0) throw new AppError('Saldo de estoque insuficiente para a saída.', 409, 'INSUFFICIENT_STOCK');
  let valueDelta;
  if (delta > 0) {
    if (!Number.isSafeInteger(costCents) || costCents < 0) throw new AppError('Custo de entrada inválido.');
    valueDelta = costCents;
  } else {
    // Saída ao custo médio móvel para não alterar artificialmente o custo médio das unidades remanescentes.
    valueDelta = nextQuantity === 0 ? -current.total_cost_cents : -Math.round(current.total_cost_cents * (-delta) / current.quantity);
  }
  const nextCost = current.total_cost_cents + valueDelta;
  if (nextCost < 0) throw new AppError('O custo remanescente ficaria negativo.');
  db.prepare(`INSERT INTO inventory_balances (product_id, unit, quantity, total_cost_cents)
    VALUES (?,?,?,?) ON CONFLICT(product_id,unit) DO UPDATE SET
    quantity=excluded.quantity, total_cost_cents=excluded.total_cost_cents,
    updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`).run(productId,unit,nextQuantity,nextCost);
  const movement = db.prepare(`INSERT INTO inventory_movements
    (product_id,unit,movement_type,quantity_delta,value_delta_cents,quantity_after,value_after_cents,receipt_item_id,reason,occurred_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(productId,unit,movementType,delta,valueDelta,nextQuantity,nextCost,receiptItemId,reason || null,occurredAt);
  return {id:Number(movement.lastInsertRowid),product_id:productId,unit,quantity_delta:delta,value_delta_cents:valueDelta,quantity_after:nextQuantity,value_after_cents:nextCost};
}
function allocateCosts(items, costsToAllocate) {
  const base = items.map(item => item.unit === 'kg'
    ? Math.round(item.weight_grams * item.unit_cost_cents / 1000)
    : item.quantity_pieces * item.unit_cost_cents);
  const sum = base.reduce((x,y)=>x+y,0);
  let assigned = 0;
  return base.map((subtotal,i) => {
    const surcharge = i === base.length-1 ? costsToAllocate - assigned : sum > 0
      ? Math.floor(costsToAllocate * subtotal / sum) : Math.floor(costsToAllocate / base.length);
    assigned += surcharge;
    return subtotal+surcharge;
  });
}
function postReceipt(db, receiptId) {
  const receipt = db.prepare('SELECT * FROM purchase_receipts WHERE id=?').get(receiptId);
  if (!receipt) throw new AppError('Recebimento não encontrado.',404);
  const items = db.prepare(`SELECT ri.*, pi.unit FROM receipt_items ri
    JOIN purchase_items pi ON pi.id=ri.purchase_item_id
    WHERE ri.purchase_receipt_id=? ORDER BY ri.id`).all(receiptId);
  const surcharge = (receipt.freight_actual_cents ?? receipt.freight_calculated_cents ?? 0) + receipt.other_direct_costs_cents;
  const costs = allocateCosts(items,surcharge);
  let posted = 0;
  items.forEach((item,index) => {
    const existing = db.prepare('SELECT id FROM inventory_movements WHERE receipt_item_id=?').get(item.id);
    if (existing) return;
    const qty = item.unit === 'piece' ? item.quantity_pieces : item.weight_grams;
    if (qty <= 0) throw new AppError('Recebimento não possui quantidade válida.');
    adjustBalance(db,{productId:item.product_id,unit:item.unit,delta:qty,costCents:costs[index],movementType:'purchase_entry',reason:`Entrada automática do recebimento ${receipt.receipt_number}`,occurredAt:receipt.received_at,receiptItemId:item.id});
    posted++;
  });
  return posted;
}
function syncPreviousReceipts(db) {
  // Idempotente: importa apenas recebimentos antigos da Etapa 5 ainda sem movimento.
  return db.transaction(() => {
    const rows = db.prepare(`SELECT DISTINCT pr.id FROM purchase_receipts pr
      JOIN receipt_items ri ON ri.purchase_receipt_id=pr.id
      LEFT JOIN inventory_movements im ON im.receipt_item_id=ri.id
      WHERE im.id IS NULL ORDER BY pr.received_at,pr.id`).all();
    let posted=0;
    for (const row of rows) posted += postReceipt(db,row.id);
    return posted;
  })();
}
function listInventory(db, query={}) {
  const filter=String(query.q||'').trim().toLowerCase();
  const products=db.prepare(`SELECT id,name,code,sale_mode,sale_unit,default_weight_grams,minimum_stock_pieces,minimum_stock_grams
    FROM products WHERE is_active=1 AND tracks_inventory=1 ORDER BY name COLLATE NOCASE`).all();
  const result=[];
  for(const product of products) {
    if(filter && !`${product.name} ${product.code||''}`.toLowerCase().includes(filter)) continue;
    for(const unit of ['piece','kg']) {
      const balance=getBalance(db,product.id,unit);
      const minimum=unit==='piece' ? product.minimum_stock_pieces : product.minimum_stock_grams;
      const reservation = db.prepare(`SELECT COALESCE(SUM(CASE WHEN oi.unit='piece' THEN r.quantity_pieces ELSE r.weight_grams END),0) AS amount
        FROM order_reservations r JOIN order_items oi ON oi.id=r.order_item_id
        JOIN customer_orders co ON co.id=oi.order_id
        WHERE oi.product_id=? AND oi.unit=? AND r.status='active' AND co.status IN ('confirmed','partially_delivered')`).get(product.id,unit);
      result.push({product_id:product.id,product_name:product.name,product_code:product.code,unit,
        quantity:balance.quantity,reserved:reservation.amount,free_quantity:Math.max(0,balance.quantity-reservation.amount),
        total_cost_cents:balance.total_cost_cents,
        average_cost_cents_per_unit:balance.quantity>0 ? Math.round(balance.total_cost_cents*(unit==='kg'?1000:1)/balance.quantity) : null,
        minimum_stock:minimum, low_stock: minimum>0 && balance.quantity<minimum,
        default_weight_grams:product.default_weight_grams});
    }
  }
  return result;
}
function inventorySummary(db) {
  const result = db.prepare(`SELECT COALESCE(SUM(total_cost_cents),0) AS value_cents,
    SUM(CASE WHEN quantity > 0 THEN 1 ELSE 0 END) AS active_positions,
    COALESCE(SUM(CASE WHEN unit='piece' THEN quantity ELSE 0 END),0) AS pieces,
    COALESCE(SUM(CASE WHEN unit='kg' THEN quantity ELSE 0 END),0) AS grams FROM inventory_balances`).get();
  const rows=listInventory(db);
  return {...result,low_stock_positions:rows.filter(x=>x.low_stock).length};
}
function listMovements(db, query={}) {
  const productId = query.productId || query.product_id ? requireId(query.productId||query.product_id,'Produto') : null;
  const limit = Math.min(300,Math.max(1, Number(query.limit)||100));
  return db.prepare(`SELECT x.*,p.name AS product_name,p.code AS product_code FROM (
    SELECT m.id,m.product_id,m.unit,m.movement_type,m.quantity_delta,m.value_delta_cents,
      m.quantity_after,m.value_after_cents,m.receipt_item_id,m.reason,m.occurred_at,m.created_at
    FROM inventory_movements m
    UNION ALL
    SELECT o.id,o.product_id,o.unit,'sale_exit' AS movement_type,o.quantity_delta,o.value_delta_cents,
      o.quantity_after,o.value_after_cents,NULL AS receipt_item_id,
      'Baixa por entrega '||d.delivery_number AS reason,o.occurred_at,o.created_at
    FROM inventory_delivery_outflows o
      JOIN delivery_items di ON di.id=o.delivery_item_id JOIN deliveries d ON d.id=di.delivery_id
    UNION ALL
    SELECT c.id,c.product_id,'piece' AS unit,'conversion_out' AS movement_type,-c.pieces_out AS quantity_delta,
      -c.cost_transferred_cents AS value_delta_cents,c.pieces_after AS quantity_after,
      NULL AS value_after_cents,NULL AS receipt_item_id,c.reason,c.occurred_at,c.created_at
    FROM inventory_unit_conversions c
    UNION ALL
    SELECT c.id,c.product_id,'kg' AS unit,'conversion_in' AS movement_type,c.weight_grams_in AS quantity_delta,
      c.cost_transferred_cents AS value_delta_cents,c.grams_after AS quantity_after,
      NULL AS value_after_cents,NULL AS receipt_item_id,c.reason,c.occurred_at,c.created_at
    FROM inventory_unit_conversions c
  ) x JOIN products p ON p.id=x.product_id
  WHERE (? IS NULL OR x.product_id=?) ORDER BY x.occurred_at DESC,x.created_at DESC,x.id DESC LIMIT ?`).all(productId,productId,limit);
}
// Peças compradas para revenda por kg: transforma a posição SOMENTE com o peso
// real medido e transfere o custo proporcional entre as duas posições.
function convertPiecesToKg(db,input) {
  const productId=requireId(input.productId??input.product_id,'Produto');
  const pieces=parseQuantity(input.pieces??input.quantity_pieces,'piece');
  const grams=parseQuantity(input.weight_kg??input.weight,'kg');
  const reason=String(input.reason||'').trim();
  if(reason.length<3||reason.length>500)throw new AppError('Informe justificativa de 3 a 500 caracteres.');
  const occurredAt=String(input.occurred_at||new Date().toISOString().slice(0,10));
  const check=new Date(occurredAt+'T12:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(occurredAt)||Number.isNaN(check.getTime())||check.toISOString().slice(0,10)!==occurredAt)
    throw new AppError('Data da conversão inválida.');
  return db.transaction(()=>{
    const product=db.prepare('SELECT id,is_active FROM products WHERE id=?').get(productId);
    if(!product||!product.is_active)throw new AppError('Produto não encontrado ou inativo.',404);
    const pieceBalance=getBalance(db,productId,'piece');
    const kgBalance=getBalance(db,productId,'kg');
    const reserved=db.prepare(`SELECT COALESCE(SUM(r.quantity_pieces),0) AS qty FROM order_reservations r
      JOIN order_items oi ON oi.id=r.order_item_id JOIN customer_orders co ON co.id=oi.order_id
      WHERE oi.product_id=? AND oi.unit='piece' AND r.status='active' AND co.status IN ('confirmed','partially_delivered')`).get(productId).qty;
    if(pieceBalance.quantity-reserved<pieces)throw new AppError('Peças insuficientes ou reservadas para pedidos de outros clientes.',409);
    const cost=pieces===pieceBalance.quantity?pieceBalance.total_cost_cents:Math.round(pieceBalance.total_cost_cents*pieces/pieceBalance.quantity);
    const newPieces=pieceBalance.quantity-pieces;
    const newPieceCost=pieceBalance.total_cost_cents-cost;
    const newGrams=kgBalance.quantity+grams;
    const newKgCost=kgBalance.total_cost_cents+cost;
    db.prepare(`INSERT INTO inventory_balances(product_id,unit,quantity,total_cost_cents)
      VALUES (?,?,?,?) ON CONFLICT(product_id,unit) DO UPDATE SET
      quantity=excluded.quantity,total_cost_cents=excluded.total_cost_cents,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`).run(productId,'piece',newPieces,newPieceCost);
    db.prepare(`INSERT INTO inventory_balances(product_id,unit,quantity,total_cost_cents)
      VALUES (?,?,?,?) ON CONFLICT(product_id,unit) DO UPDATE SET
      quantity=excluded.quantity,total_cost_cents=excluded.total_cost_cents,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`).run(productId,'kg',newGrams,newKgCost);
    const result=db.prepare(`INSERT INTO inventory_unit_conversions (product_id,pieces_out,weight_grams_in,cost_transferred_cents,pieces_after,grams_after,reason,occurred_at)
      VALUES (?,?,?,?,?,?,?,?)`).run(productId,pieces,grams,cost,newPieces,newGrams,reason,occurredAt);
    const conversion={id:Number(result.lastInsertRowid),product_id:productId,pieces_out:pieces,weight_grams_in:grams,cost_transferred_cents:cost,pieces_after:newPieces,grams_after:newGrams};
    db.prepare(`INSERT INTO audit_logs(entity_type,entity_id,action,after_json,reason)
      VALUES ('inventory_conversion',?,'create',?,?)`).run(conversion.id,JSON.stringify(conversion),reason);
    return conversion;
  })();
}

function listWeights(db,query={}) {
  const productId=query.productId||query.product_id?requireId(query.productId||query.product_id,'Produto'):null;
  return db.prepare(`SELECT w.*, p.name AS product_name, pr.receipt_number, pr.received_at
    FROM inventory_piece_weights w JOIN products p ON p.id=w.product_id
    JOIN receipt_items ri ON ri.id=w.receipt_item_id
    JOIN purchase_receipts pr ON pr.id=ri.purchase_receipt_id
    WHERE (? IS NULL OR w.product_id=?) ORDER BY pr.received_at DESC,w.id DESC LIMIT 500`).all(productId,productId);
}

function createAdjustment(db,input) {
  const productId=requireId(input.productId??input.product_id,'Produto');
  const product=db.prepare('SELECT * FROM products WHERE id=?').get(productId);
  if(!product||!product.is_active) throw new AppError('Produto não encontrado ou inativo.',404);
  const unit=String(input.unit||'');
  if(!['piece','kg'].includes(unit)) throw new AppError('Selecione peça ou kg.');
  const kind=String(input.kind||'');
  const allowed=['opening','adjustment_in','adjustment_out','loss','damage'];
  if(!allowed.includes(kind)) throw new AppError('Tipo de movimentação inválido.');
  const rawQty = input.quantity ?? (unit==='kg'?input.weight_kg:input.quantity_pieces);
  const quantity = parseQuantity(rawQty,unit);
  const reason=String(input.reason||'').trim();
  if(reason.length<3||reason.length>500) throw new AppError('Informe justificativa com 3 a 500 caracteres.');
  const occurredAt=String(input.occurred_at||new Date().toISOString().slice(0,10));
  const dateCheck=new Date(occurredAt+'T12:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(occurredAt) || Number.isNaN(dateCheck.getTime()) || dateCheck.toISOString().slice(0,10)!==occurredAt) throw new AppError('Data da movimentação inválida.');
  const positive=kind==='opening'||kind==='adjustment_in';
  const price=parseMoney(input.unit_cost ?? input.unit_cost_cents);
  const current=getBalance(db,productId,unit);
  if(kind==='opening' && db.prepare('SELECT id FROM inventory_movements WHERE product_id=? AND unit=? LIMIT 1').get(productId,unit)) throw new AppError('O estoque inicial já foi configurado para este produto/unidade. Use ajuste de entrada.',409);
  const avg= current.quantity>0 ? current.total_cost_cents / current.quantity : 0;
  const unitCost = price !== null ? price : Math.round(avg*(unit==='kg'?1000:1));
  const cost=positive ? (unit==='kg'?Math.round(quantity*unitCost/1000):quantity*unitCost):null;
  return db.transaction(()=>adjustBalance(db,{productId,unit,delta:positive?quantity:-quantity,costCents:cost,movementType:kind,reason,occurredAt}))();
}
module.exports={postReceipt,syncPreviousReceipts,listInventory,inventorySummary,listMovements,listWeights,createAdjustment,convertPiecesToKg,parseQuantity};
