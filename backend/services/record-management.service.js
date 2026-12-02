'use strict';

const { AppError } = require('./catalog.service');

const ALLOWED_TYPES = new Set([
  'purchase','delivery','order','inventory_movement','inventory_conversion',
  'expense','trip','customer_payment','supplier_payment'
]);

function requireId(value, label='Registro') {
  const n=Number(value);
  if(!Number.isSafeInteger(n)||n<1) throw new AppError(`${label} inválido.`);
  return n;
}
function cleanReason(value) {
  const reason=String(value??'').trim();
  if(reason.length<5||reason.length>500) throw new AppError('Informe um motivo com pelo menos 5 e no máximo 500 caracteres.');
  return reason;
}
function nowIso() { return new Date().toISOString(); }
function localToday() {
  const d=new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function isVoided(db,type,id) {
  return Boolean(db.prepare('SELECT id FROM record_voids WHERE entity_type=? AND entity_id=?').get(type,id));
}
function insertVoid(db,type,id,reason,before,effects={}) {
  const result=db.prepare(`INSERT INTO record_voids(entity_type,entity_id,reason,before_json,effects_json)
    VALUES(?,?,?,?,?)`).run(type,id,reason,JSON.stringify(before),JSON.stringify(effects));
  db.prepare(`INSERT INTO audit_logs(entity_type,entity_id,action,before_json,after_json,reason)
    VALUES(?,?,'reverse',?,?,?)`).run(type,id,JSON.stringify(before),JSON.stringify({void_id:Number(result.lastInsertRowid),effects}),reason);
  return Number(result.lastInsertRowid);
}
function activeCustomerPaidForSale(db,saleId) {
  return Number(db.prepare(`SELECT COALESCE(SUM(pa.amount_cents),0) AS total
    FROM payment_allocations pa JOIN payments p ON p.id=pa.payment_id
    WHERE pa.receivable_id IN (SELECT id FROM receivables WHERE sale_id=?) AND p.voided_at IS NULL`).get(saleId).total);
}
function activeSupplierPaidForPurchase(db,purchaseId) {
  return Number(db.prepare(`SELECT COALESCE(SUM(spa.amount_cents),0) AS total
    FROM accounts_payable ap JOIN payable_installments pi ON pi.accounts_payable_id=ap.id
    JOIN supplier_payment_allocations spa ON spa.payable_installment_id=pi.id
    JOIN supplier_payments sp ON sp.id=spa.supplier_payment_id
    WHERE ap.purchase_order_id=? AND sp.voided_at IS NULL`).get(purchaseId).total);
}
function activeReservations(db,productId,unit) {
  const column=unit==='piece'?'quantity_pieces':'weight_grams';
  return Number(db.prepare(`SELECT COALESCE(SUM(r.${column}),0) AS total
    FROM order_reservations r JOIN order_items oi ON oi.id=r.order_item_id
    JOIN customer_orders co ON co.id=oi.order_id
    WHERE oi.product_id=? AND oi.unit=? AND r.status='active'
      AND co.status IN ('confirmed','partially_delivered')`).get(productId,unit).total);
}
function purchaseReversalPlan(db,purchaseId) {
  const items=db.prepare(`SELECT ri.id AS receipt_item_id,ri.product_id,ri.quantity_pieces,ri.weight_grams,
      pi.unit,im.id AS movement_id,im.quantity_delta,im.value_delta_cents,im.occurred_at,im.created_at
    FROM purchase_receipts pr JOIN receipt_items ri ON ri.purchase_receipt_id=pr.id
    JOIN purchase_items pi ON pi.id=ri.purchase_item_id
    LEFT JOIN inventory_movements im ON im.receipt_item_id=ri.id
    WHERE pr.purchase_order_id=? ORDER BY im.id`).all(purchaseId);
  const targetMovementIds=new Set(items.map(x=>x.movement_id).filter(Boolean));
  const groups=new Map();
  for(const item of items) {
    const quantity=item.unit==='piece'?Number(item.quantity_pieces):Number(item.weight_grams);
    if(quantity<=0) continue;
    if(!item.movement_id) return {ok:false,reason:`O recebimento ${item.receipt_item_id} não possui movimento de estoque correspondente. Verifique o estoque antes de cancelar a compra.`};
    const laterMovement=db.prepare(`SELECT m.id FROM inventory_movements m
      LEFT JOIN receipt_items ri ON ri.id=m.receipt_item_id
      LEFT JOIN purchase_items pi ON pi.id=ri.purchase_item_id
      LEFT JOIN purchase_orders po ON po.id=pi.purchase_order_id
      WHERE m.product_id=? AND m.unit=? AND m.id>?
        AND NOT (m.receipt_item_id IS NOT NULL AND po.status='cancelled')
        AND NOT EXISTS (SELECT 1 FROM record_voids v WHERE v.entity_type='inventory_movement' AND v.entity_id=m.id)
        AND NOT (m.source_type='delivery_void' AND EXISTS (SELECT 1 FROM deliveries d WHERE d.id=m.source_id AND d.status='cancelled'))
        AND NOT (m.source_type='purchase_void' AND EXISTS (SELECT 1 FROM record_voids v WHERE v.entity_type='purchase' AND v.entity_id=m.source_id))
        AND NOT (m.source_type='inventory_movement_void' AND EXISTS (SELECT 1 FROM record_voids v WHERE v.entity_type='inventory_movement' AND v.entity_id=m.source_id))
        AND NOT (m.source_type='inventory_conversion_void' AND EXISTS (SELECT 1 FROM record_voids v WHERE v.entity_type='inventory_conversion' AND v.entity_id=m.source_id))`)
      .all(item.product_id,item.unit,item.movement_id).find(row=>!targetMovementIds.has(row.id));
    if(laterMovement) return {ok:false,reason:`O produto #${item.product_id} teve outra movimentação de estoque depois do recebimento. Corrija primeiro as movimentações posteriores.`};
    const laterSale=db.prepare(`SELECT o.id FROM inventory_delivery_outflows o
      JOIN delivery_items di ON di.id=o.delivery_item_id JOIN deliveries d ON d.id=di.delivery_id
      WHERE o.product_id=? AND o.unit=? AND o.created_at>? AND d.status='confirmed' LIMIT 1`).get(item.product_id,item.unit,item.created_at);
    if(laterSale) return {ok:false,reason:`O produto #${item.product_id} já saiu em uma entrega posterior. Cancele/estorne a entrega antes da compra.`};
    const laterConversion=db.prepare(`SELECT c.id FROM inventory_unit_conversions c
      WHERE c.product_id=? AND c.created_at>? AND NOT EXISTS
        (SELECT 1 FROM record_voids v WHERE v.entity_type='inventory_conversion' AND v.entity_id=c.id) LIMIT 1`).get(item.product_id,item.created_at);
    if(laterConversion) return {ok:false,reason:`O produto #${item.product_id} passou por conversão de unidade após o recebimento. Estorne a conversão antes da compra.`};
    const key=`${item.product_id}:${item.unit}`;
    const group=groups.get(key)||{product_id:item.product_id,unit:item.unit,quantity:0,cost_cents:0,movements:[]};
    group.quantity+=Math.abs(Number(item.quantity_delta));
    group.cost_cents+=Math.abs(Number(item.value_delta_cents));
    group.movements.push(item.movement_id);
    groups.set(key,group);
  }
  for(const group of groups.values()) {
    const balance=db.prepare('SELECT quantity,total_cost_cents FROM inventory_balances WHERE product_id=? AND unit=?').get(group.product_id,group.unit)||{quantity:0,total_cost_cents:0};
    const reserved=activeReservations(db,group.product_id,group.unit);
    if(Number(balance.quantity)-reserved<group.quantity) return {ok:false,reason:`Estoque disponível insuficiente para estornar a entrada do produto #${group.product_id}. Há unidades vendidas ou reservadas.`};
    if(Number(balance.total_cost_cents)<group.cost_cents) return {ok:false,reason:`O custo atual do estoque do produto #${group.product_id} é inferior ao custo a estornar.`};
  }
  return {ok:true,groups:[...groups.values()],movementIds:[...targetMovementIds]};
}
function movementReversalEligibility(db,movement) {
  if(String(movement.reason||'').startsWith('Estorno da ') || String(movement.reason||'').startsWith('Retorno por estorno da ')) return 'Movimento criado por um estorno anterior; não pode ser estornado isoladamente.';
  if(movement.purchase_status==='cancelled') return 'Esta entrada já foi estornada pela compra de origem.';
  if(movement.movement_type==='purchase_entry') return 'Estorne a compra de origem, não a entrada de estoque isoladamente.';
  const balance=db.prepare('SELECT quantity,total_cost_cents FROM inventory_balances WHERE product_id=? AND unit=?').get(movement.product_id,movement.unit)||{quantity:0,total_cost_cents:0};
  if(Number(movement.quantity_delta)>0) {
    const free=Number(balance.quantity)-activeReservations(db,movement.product_id,movement.unit);
    if(free<Number(movement.quantity_delta)) return 'Não há estoque livre suficiente para desfazer esta entrada; parte pode ter sido vendida ou reservada.';
    if(Number(balance.total_cost_cents)<Number(movement.value_delta_cents)) return 'O custo atual do estoque é insuficiente para desfazer esta entrada.';
  }
  return null;
}
function deliveryEligibility(db,delivery) {
  if(delivery.status==='cancelled') {
    const activeSale=db.prepare("SELECT id FROM sales WHERE delivery_id=? AND status='active'").get(delivery.id);
    return activeSale?'A entrega está cancelada, mas ainda existe venda ativa vinculada. Verifique a integridade do registro.':null;
  }
  if(['draft','preparing'].includes(delivery.status)) return null;
  if(delivery.status!=='confirmed') return 'Situação da entrega não permite estorno.';
  const sale=db.prepare("SELECT id,status FROM sales WHERE delivery_id=?").get(delivery.id);
  if(!sale||sale.status!=='active') return 'Venda ativa vinculada não encontrada.';
  if(activeCustomerPaidForSale(db,sale.id)>0) return 'Há recebimentos vinculados à venda. Estorne primeiro os lançamentos de recebimento que foram registrados por engano.';
  return null;
}
function listRecords(db,query={}) {
  const type=String(query.type||'all');
  if(type!=='all'&&!ALLOWED_TYPES.has(type)) throw new AppError('Filtro de registros inválido.');
  const rows=[];
  const add=(row)=>{if(type==='all'||type===row.type)rows.push(row);};

  if(type==='all'||type==='purchase') {
    const purchases=db.prepare(`SELECT po.*,s.name AS party_name,
      (SELECT COUNT(*) FROM purchase_receipts pr WHERE pr.purchase_order_id=po.id) AS receipt_count
      FROM purchase_orders po JOIN suppliers s ON s.id=po.supplier_id
      WHERE NOT EXISTS (SELECT 1 FROM record_voids rv WHERE rv.entity_type='purchase' AND rv.entity_id=po.id)
      ORDER BY po.ordered_at DESC,po.id DESC LIMIT 200`).all();
    for(const p of purchases) {
      let blocker=activeSupplierPaidForPurchase(db,p.id)>0?'Há pagamentos de fornecedor vinculados. Estorne primeiro o pagamento lançado por engano.':null;
      if(!blocker&&p.receipt_count>0) blocker=purchaseReversalPlan(db,p.id).reason||null;
      add({type:'purchase',id:p.id,reference:p.purchase_number,date:p.ordered_at,party_name:p.party_name,status:p.status,amount_cents:p.total_estimated_cents,can_void:!blocker,blocked_reason:blocker||null,is_cancelled:p.status==='cancelled',description:p.status==='cancelled'?'Compra cancelada; disponível para remoção lógica do histórico.':p.receipt_count?`${p.receipt_count} recebimento(s) registrado(s)`:'Compra sem recebimento'});
    }
  }
  if(type==='all'||type==='delivery') {
    const deliveries=db.prepare(`SELECT d.*,co.order_number,c.name AS party_name,s.id AS sale_id,s.sale_number,s.status AS sale_status,s.total_cents,
      r.id AS receivable_id,r.status AS receivable_status
      FROM deliveries d JOIN customer_orders co ON co.id=d.customer_order_id JOIN customers c ON c.id=co.customer_id
      LEFT JOIN sales s ON s.delivery_id=d.id LEFT JOIN receivables r ON r.sale_id=s.id
      WHERE NOT EXISTS (SELECT 1 FROM record_voids rv WHERE rv.entity_type='delivery' AND rv.entity_id=d.id)
      ORDER BY COALESCE(d.delivered_at,d.scheduled_at,d.created_at) DESC,d.id DESC LIMIT 200`).all();
    for(const d of deliveries) {
      const blocker=deliveryEligibility(db,d);
      const requiresStockReturn=d.status==='confirmed'&&Boolean(d.sale_id&&db.prepare(`SELECT 1 FROM sale_items si JOIN products p ON p.id=si.product_id
        WHERE si.sale_id=? AND p.tracks_inventory=1 LIMIT 1`).get(d.sale_id));
      add({type:'delivery',id:d.id,reference:d.delivery_number,date:d.delivered_at||d.scheduled_at||d.created_at,party_name:d.party_name,status:d.status,amount_cents:d.total_cents||0,can_void:!blocker,blocked_reason:blocker||null,is_cancelled:d.status==='cancelled',description:d.origin==='manual_sale'?`Venda avulsa ${d.sale_number||''} · sem movimentação de estoque`:d.sale_number?`Venda ${d.sale_number} · pedido ${d.order_number}`:`Pedido ${d.order_number} · sem faturamento`,requires_stock_return:requiresStockReturn,sale_id:d.sale_id});
    }
  }
  if(type==='all'||type==='order') {
    const orders=db.prepare(`SELECT o.*,c.name AS party_name,
      (SELECT COUNT(*) FROM deliveries d WHERE d.customer_order_id=o.id AND d.status='confirmed') AS confirmed_deliveries
      FROM customer_orders o JOIN customers c ON c.id=o.customer_id
      WHERE o.origin='customer_order' AND NOT EXISTS (SELECT 1 FROM record_voids rv WHERE rv.entity_type='order' AND rv.entity_id=o.id)
      ORDER BY COALESCE(o.expected_delivery_date,o.ordered_at) DESC,o.id DESC LIMIT 300`).all();
    for(const o of orders) {
      let blocker=null;
      const openDeliveries=Number(db.prepare(`SELECT COUNT(*) AS total FROM deliveries WHERE customer_order_id=? AND status IN ('draft','preparing')`).get(o.id).total);
      if(!['draft','confirmed','cancelled'].includes(o.status)) blocker='Pedidos com entrega parcial ou total exigem estornar primeiro as entregas vinculadas.';
      else if(o.confirmed_deliveries>0) blocker='O pedido possui entrega confirmada. Estorne primeiro cada entrega.';
      else if(openDeliveries>0) blocker='O pedido possui entrega em rascunho ou preparação. Cancele primeiro a entrega.';
      add({type:'order',id:o.id,reference:o.order_number,date:o.expected_delivery_date||o.ordered_at,party_name:o.party_name,status:o.status,amount_cents:null,can_void:!blocker,blocked_reason:blocker,description:o.status==='cancelled'?'Pedido cancelado; disponível para exclusão lógica do histórico.':`${o.confirmed_deliveries} entrega(s) confirmada(s)`});
    }
  }
  if(type==='all'||type==='inventory_movement') {
    const movements=db.prepare(`SELECT m.*,p.name AS party_name,po.status AS purchase_status FROM inventory_movements m JOIN products p ON p.id=m.product_id
      LEFT JOIN receipt_items ri ON ri.id=m.receipt_item_id LEFT JOIN purchase_items pi ON pi.id=ri.purchase_item_id LEFT JOIN purchase_orders po ON po.id=pi.purchase_order_id
      WHERE NOT EXISTS (SELECT 1 FROM record_voids v WHERE v.entity_type='inventory_movement' AND v.entity_id=m.id)
      ORDER BY m.occurred_at DESC,m.id DESC LIMIT 300`).all();
    for(const m of movements) {
      const blocker=movementReversalEligibility(db,m);
      add({type:'inventory_movement',id:m.id,reference:`MOV-${String(m.id).padStart(6,'0')}`,date:m.occurred_at,party_name:m.party_name,status:m.movement_type,amount_cents:Math.abs(m.value_delta_cents),can_void:!blocker,blocked_reason:blocker||null,requires_stock_return:Number(m.quantity_delta)<0,description:`${m.unit==='piece'?`${m.quantity_delta} peça(s)`: `${(m.quantity_delta/1000).toFixed(3)} kg`} · ${m.reason||'Sem justificativa'}`});
    }
    const outflows=db.prepare(`SELECT o.id,o.product_id,o.unit,o.quantity_delta,o.value_delta_cents,o.occurred_at,d.delivery_number,p.name AS party_name
      FROM inventory_delivery_outflows o JOIN delivery_items di ON di.id=o.delivery_item_id JOIN deliveries d ON d.id=di.delivery_id JOIN products p ON p.id=o.product_id
      WHERE d.status='confirmed' ORDER BY o.occurred_at DESC,o.id DESC LIMIT 100`).all();
    for(const o of outflows) add({type:'inventory_movement',id:o.id,reference:`SAÍDA-${o.id}`,date:o.occurred_at,party_name:o.party_name,status:'sale_exit',amount_cents:Math.abs(o.value_delta_cents),can_void:false,blocked_reason:`Baixa vinculada à entrega ${o.delivery_number}. Estorne a entrega para corrigir o estoque.`,description:`${o.unit==='piece'?`${Math.abs(o.quantity_delta)} peça(s)`: `${Math.abs(o.quantity_delta/1000).toFixed(3)} kg`} · saída por venda`});
  }
  if(type==='all'||type==='inventory_conversion') {
    const conversions=db.prepare(`SELECT c.*,p.name AS party_name FROM inventory_unit_conversions c JOIN products p ON p.id=c.product_id
      WHERE NOT EXISTS (SELECT 1 FROM record_voids v WHERE v.entity_type='inventory_conversion' AND v.entity_id=c.id)
      ORDER BY c.occurred_at DESC,c.id DESC LIMIT 100`).all();
    for(const c of conversions) {
      const kgBalance=db.prepare("SELECT quantity,total_cost_cents FROM inventory_balances WHERE product_id=? AND unit='kg'").get(c.product_id)||{quantity:0,total_cost_cents:0};
      const reserved=activeReservations(db,c.product_id,'kg');
      const blocker=Number(kgBalance.quantity)-reserved<Number(c.weight_grams_in)?'Não há peso livre suficiente para desfazer a conversão; parte pode ter sido vendida ou reservada.':Number(kgBalance.total_cost_cents)<Number(c.cost_transferred_cents)?'Custo disponível em kg insuficiente para desfazer a conversão.':null;
      add({type:'inventory_conversion',id:c.id,reference:`CONV-${c.id}`,date:c.occurred_at,party_name:c.party_name,status:'conversion',amount_cents:c.cost_transferred_cents,can_void:!blocker,blocked_reason:blocker,description:`${c.pieces_out} peça(s) → ${(c.weight_grams_in/1000).toFixed(3)} kg`});
    }
  }
  if(type==='all'||type==='expense') {
    const expenses=db.prepare(`SELECT e.*,ec.name AS party_name FROM expenses e JOIN expense_categories ec ON ec.id=e.expense_category_id
      WHERE e.status<>'cancelled' ORDER BY e.incurred_on DESC,e.id DESC LIMIT 200`).all();
    for(const e of expenses) add({type:'expense',id:e.id,reference:`DES-${e.id}`,date:e.incurred_on,party_name:e.party_name,status:e.status,amount_cents:e.amount_cents,can_void:true,blocked_reason:null,description:e.description,requires_financial_confirmation:e.status==='paid'});
  }
  if(type==='all'||type==='trip') {
    const trips=db.prepare(`SELECT t.*,(SELECT COUNT(*) FROM trip_expenses te WHERE te.trip_id=t.id) AS expense_count,
      (SELECT COUNT(*) FROM trip_deliveries td WHERE td.trip_id=t.id) AS delivery_count
      FROM trips t WHERE t.status<>'cancelled' ORDER BY t.started_at DESC,t.id DESC LIMIT 100`).all();
    for(const t of trips) add({type:'trip',id:t.id,reference:t.trip_number,date:t.started_at,party_name:t.destination,status:t.status,amount_cents:null,can_void:true,blocked_reason:null,description:`${t.delivery_count} entrega(s) · ${t.expense_count} despesa(s) vinculada(s)`});
  }
  if(type==='all'||type==='customer_payment') {
    const payments=db.prepare(`SELECT p.*,c.name AS party_name,pm.name AS payment_method_name FROM payments p JOIN customers c ON c.id=p.customer_id LEFT JOIN payment_methods pm ON pm.id=p.payment_method_id
      WHERE p.voided_at IS NULL ORDER BY p.paid_at DESC,p.id DESC LIMIT 200`).all();
    for(const p of payments) add({type:'customer_payment',id:p.id,reference:`REC-${p.id}`,date:p.paid_at,party_name:p.party_name,status:'recebido',amount_cents:p.amount_cents,can_void:true,blocked_reason:null,description:`${p.payment_method_name||'Forma não informada'} · ${p.reference||p.notes||'Sem referência'}`,requires_financial_confirmation:true});
  }
  if(type==='all'||type==='supplier_payment') {
    const payments=db.prepare(`SELECT sp.*,s.name AS party_name,pm.name AS payment_method_name FROM supplier_payments sp JOIN suppliers s ON s.id=sp.supplier_id LEFT JOIN payment_methods pm ON pm.id=sp.payment_method_id
      WHERE sp.voided_at IS NULL ORDER BY sp.paid_at DESC,sp.id DESC LIMIT 200`).all();
    for(const p of payments) add({type:'supplier_payment',id:p.id,reference:`PAG-${p.id}`,date:p.paid_at,party_name:p.party_name,status:'pago',amount_cents:p.amount_cents,can_void:true,blocked_reason:null,description:`${p.payment_method_name||'Forma não informada'} · ${p.reference||p.notes||'Sem referência'}`,requires_financial_confirmation:true});
  }
  return rows.sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||b.id-a.id);
}

function updateReceivableAfterPaymentVoid(db,receivableId) {
  const row=db.prepare(`SELECT r.*,COALESCE((SELECT SUM(pa.amount_cents) FROM payment_allocations pa JOIN payments p ON p.id=pa.payment_id AND p.voided_at IS NULL WHERE pa.receivable_id=r.id),0) AS paid_cents
    FROM receivables r WHERE r.id=?`).get(receivableId);
  if(!row||row.status==='cancelled') return;
  const balance=Number(row.total_cents)-Number(row.paid_cents);
  const status=balance<=0?'paid':Number(row.paid_cents)>0?(row.due_date&&row.due_date<localToday()?'overdue':'partial'):(row.due_date&&row.due_date<localToday()?'overdue':'open');
  db.prepare('UPDATE receivables SET status=? WHERE id=?').run(status,receivableId);
}
function updatePayableAfterPaymentVoid(db,payableId) {
  const payable=db.prepare('SELECT * FROM accounts_payable WHERE id=?').get(payableId);
  if(!payable||payable.status==='cancelled') return;
  const installments=db.prepare('SELECT * FROM payable_installments WHERE accounts_payable_id=?').all(payableId);
  let totalPaid=0; let overdue=false;
  for(const item of installments) {
    const paid=Number(db.prepare(`SELECT COALESCE(SUM(spa.amount_cents),0) AS total FROM supplier_payment_allocations spa
      JOIN supplier_payments sp ON sp.id=spa.supplier_payment_id AND sp.voided_at IS NULL WHERE spa.payable_installment_id=?`).get(item.id).total);
    totalPaid+=paid;
    const balance=Number(item.amount_cents)-paid;
    const status=balance<=0?'paid':paid>0?(item.due_date<localToday()?'overdue':'partial'):(item.due_date<localToday()?'overdue':'open');
    overdue ||= status==='overdue';
    db.prepare('UPDATE payable_installments SET status=? WHERE id=?').run(status,item.id);
  }
  const balance=Number(payable.total_cents)-totalPaid;
  const status=balance<=0?'paid':overdue?'overdue':totalPaid>0?'partial':'open';
  db.prepare('UPDATE accounts_payable SET status=? WHERE id=?').run(status,payableId);
}

function voidRecord(db,typeValue,idValue,input={}) {
  const type=String(typeValue||'');
  if(!ALLOWED_TYPES.has(type)) throw new AppError('Tipo de registro não permitido para exclusão/estorno.');
  const id=requireId(idValue);
  const reason=cleanReason(input.reason);
  if(isVoided(db,type,id)) throw new AppError('Este registro já foi excluído/estornado.',409,'RECORD_ALREADY_VOIDED');
  return db.transaction(()=>{
    let before; let effects={};
    if(type==='purchase') {
      before=db.prepare('SELECT * FROM purchase_orders WHERE id=?').get(id);
      if(!before) throw new AppError('Compra não encontrada.',404);
      if(activeSupplierPaidForPurchase(db,id)>0) throw new AppError('Há pagamentos vinculados à compra. Estorne primeiro os pagamentos que foram registrados por engano.',409);
      const plan=purchaseReversalPlan(db,id);
      if(!plan.ok) throw new AppError(plan.reason,409,'PURCHASE_STOCK_DEPENDENCY');
      for(const group of plan.groups) {
        let balance=db.prepare('SELECT quantity,total_cost_cents FROM inventory_balances WHERE product_id=? AND unit=?').get(group.product_id,group.unit)||{quantity:0,total_cost_cents:0};
        const originals=db.prepare(`SELECT * FROM inventory_movements WHERE product_id=? AND unit=? AND id IN (${group.movements.map(()=>'?').join(',')}) ORDER BY id DESC`).all(group.product_id,group.unit,...group.movements);
        for(const movement of originals) {
          const nextQty=Number(balance.quantity)-Math.abs(Number(movement.quantity_delta));
          const nextCost=Number(balance.total_cost_cents)-Math.abs(Number(movement.value_delta_cents));
          if(nextQty<0||nextCost<0) throw new AppError('O estorno deixaria o estoque ou o custo negativo.',409);
          db.prepare(`INSERT INTO inventory_balances(product_id,unit,quantity,total_cost_cents) VALUES(?,?,?,?)
            ON CONFLICT(product_id,unit) DO UPDATE SET quantity=excluded.quantity,total_cost_cents=excluded.total_cost_cents,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`)
            .run(group.product_id,group.unit,nextQty,nextCost);
          db.prepare(`INSERT INTO inventory_movements(product_id,unit,movement_type,quantity_delta,value_delta_cents,quantity_after,value_after_cents,reason,occurred_at,source_type,source_id)
            VALUES(?,?,'adjustment_out',?,?,?,?,?,?, 'purchase_void', ?)`).run(movement.product_id,movement.unit,-Math.abs(movement.quantity_delta),-Math.abs(movement.value_delta_cents),nextQty,nextCost,`Estorno da compra ${before.purchase_number} · ${reason}`,nowIso(),id);
          balance={quantity:nextQty,total_cost_cents:nextCost};
        }
        effects.stock=(effects.stock||[]).concat({product_id:group.product_id,unit:group.unit,quantity_reversed:group.quantity,cost_reversed_cents:group.cost_cents,quantity_after:balance.quantity,value_after_cents:balance.total_cost_cents});
      }
      const payable=db.prepare('SELECT id FROM accounts_payable WHERE purchase_order_id=?').get(id);
      if(payable) {
        db.prepare("UPDATE accounts_payable SET status='cancelled' WHERE id=?").run(payable.id);
        db.prepare("UPDATE payable_installments SET status='cancelled' WHERE accounts_payable_id=?").run(payable.id);
      }
      db.prepare("UPDATE purchase_orders SET status='cancelled',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").run(id);
    } else if(type==='delivery') {
      before=db.prepare('SELECT * FROM deliveries WHERE id=?').get(id);
      if(!before) throw new AppError('Entrega não encontrada.',404);
      const blocker=deliveryEligibility(db,before);
      if(blocker) throw new AppError(blocker,409,'DELIVERY_CANNOT_BE_VOIDED');
      if(before.status==='confirmed') {
        const sale=db.prepare('SELECT * FROM sales WHERE delivery_id=? AND status=\'active\'').get(id);
        const items=db.prepare(`SELECT si.*,di.order_item_id,o.id AS outflow_id,o.quantity_delta,o.value_delta_cents,p.tracks_inventory
          FROM sale_items si JOIN delivery_items di ON di.id=si.delivery_item_id
          JOIN products p ON p.id=si.product_id
          LEFT JOIN inventory_delivery_outflows o ON o.sale_item_id=si.id WHERE si.sale_id=?`).all(sale.id);
        const trackedItems=items.filter(item=>Number(item.tracks_inventory)===1);
        if(trackedItems.length>0&&input.stock_return_confirmed!==true) throw new AppError('Confirme que os produtos da entrega retornaram ao estoque ou que a baixa foi lançada por engano.',409,'STOCK_RETURN_CONFIRMATION_REQUIRED');
        for(const item of trackedItems) {
          if(!item.outflow_id) throw new AppError(`A baixa de estoque do item ${item.id} não foi encontrada. A correção foi bloqueada para preservar o saldo.`,409);
          const qty=Math.abs(Number(item.quantity_delta)); const cost=Math.abs(Number(item.value_delta_cents));
          const balance=db.prepare('SELECT quantity,total_cost_cents FROM inventory_balances WHERE product_id=? AND unit=?').get(item.product_id,item.unit)||{quantity:0,total_cost_cents:0};
          const nextQty=Number(balance.quantity)+qty; const nextCost=Number(balance.total_cost_cents)+cost;
          db.prepare(`INSERT INTO inventory_balances(product_id,unit,quantity,total_cost_cents) VALUES(?,?,?,?)
            ON CONFLICT(product_id,unit) DO UPDATE SET quantity=excluded.quantity,total_cost_cents=excluded.total_cost_cents,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`)
            .run(item.product_id,item.unit,nextQty,nextCost);
          db.prepare(`INSERT INTO inventory_movements(product_id,unit,movement_type,quantity_delta,value_delta_cents,quantity_after,value_after_cents,reason,occurred_at,source_type,source_id)
            VALUES(?,?,'adjustment_in',?,?,?,?,?,?, 'delivery_void', ?)`).run(item.product_id,item.unit,qty,cost,nextQty,nextCost,`Retorno por estorno da entrega ${before.delivery_number} · ${reason}`,nowIso(),id);
          if(before.origin!=='manual_sale') {
            db.prepare(`INSERT INTO order_reservations(order_item_id,stock_lot_id,stock_unit_id,quantity_pieces,weight_grams,status,allocation_status,allocated_pieces,allocated_weight_grams)
              VALUES(?,NULL,NULL,?,?, 'active','pending_stock',0,0)`).run(item.order_item_id,item.unit==='piece'?qty:0,item.unit==='kg'?qty:0);
          }
          effects.stock=(effects.stock||[]).concat({product_id:item.product_id,unit:item.unit,quantity_returned:qty,cost_returned_cents:cost});
        }
        db.prepare("UPDATE sales SET status='reversed' WHERE id=?").run(sale.id);
        db.prepare("UPDATE receivables SET status='cancelled' WHERE sale_id=?").run(sale.id);
      }
      db.prepare("UPDATE deliveries SET status='cancelled',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").run(id);
      const orderId=before.customer_order_id;
      const order=db.prepare('SELECT * FROM customer_orders WHERE id=?').get(orderId);
      if(order&&before.origin==='manual_sale'&&order.status!=='cancelled') {
        db.prepare("UPDATE customer_orders SET status='cancelled',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").run(orderId);
        db.prepare(`INSERT INTO order_status_history(order_id,from_status,to_status,notes) VALUES(?,?,'cancelled',?)`).run(orderId,order.status,`Venda avulsa estornada: ${reason}`);
      } else if(order&&order.status!=='cancelled') {
        const counts=db.prepare(`SELECT oi.id,CASE WHEN oi.unit='piece' THEN oi.quantity_pieces ELSE oi.weight_grams END AS ordered,
          COALESCE((SELECT SUM(CASE WHEN d.status='confirmed' THEN CASE WHEN di.unit='piece' THEN di.quantity_pieces ELSE di.weight_grams END ELSE 0 END)
            FROM delivery_items di JOIN deliveries d ON d.id=di.delivery_id WHERE di.order_item_id=oi.id),0) AS delivered
          FROM order_items oi WHERE oi.order_id=?`).all(orderId);
        const anyDelivered=counts.some(x=>Number(x.delivered)>0);
        const allDelivered=counts.length>0&&counts.every(x=>Number(x.delivered)>=Number(x.ordered));
        const nextStatus=allDelivered?'delivered':anyDelivered?'partially_delivered':'confirmed';
        if(nextStatus!==order.status) {
          db.prepare("UPDATE customer_orders SET status=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").run(nextStatus,orderId);
          db.prepare(`INSERT INTO order_status_history(order_id,from_status,to_status,notes) VALUES(?,?,?,?)`).run(orderId,order.status,nextStatus,`Entrega ${before.delivery_number} estornada: ${reason}`);
        }
      }
    } else if(type==='order') {
      before=db.prepare('SELECT * FROM customer_orders WHERE id=?').get(id);
      if(!before) throw new AppError('Pedido não encontrado.',404);
      if(!['draft','confirmed','cancelled'].includes(before.status)) throw new AppError('Pedido com entrega parcial ou total: estorne primeiro as entregas vinculadas.',409);
      const delivered=db.prepare("SELECT COUNT(*) AS total FROM deliveries WHERE customer_order_id=? AND status='confirmed'").get(id).total;
      if(delivered>0) throw new AppError('Estorne primeiro as entregas confirmadas vinculadas ao pedido.',409);
      const openDeliveries=db.prepare("SELECT COUNT(*) AS total FROM deliveries WHERE customer_order_id=? AND status IN ('draft','preparing')").get(id).total;
      if(openDeliveries>0) throw new AppError('Cancele primeiro as entregas em rascunho ou preparação vinculadas ao pedido.',409);
      db.prepare(`UPDATE order_reservations SET status='released',released_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id=?) AND status='active'`).run(id);
      if(before.status!=='cancelled') {
        db.prepare("UPDATE customer_orders SET status='cancelled',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").run(id);
      }
      db.prepare(`INSERT INTO order_status_history(order_id,from_status,to_status,notes) VALUES(?,?,'cancelled',?)`).run(id,before.status,`Exclusão lógica: ${reason}`);
      effects.note='Pedido ocultado da listagem operacional. Registro, itens e histórico permanecem preservados para auditoria.';
    } else if(type==='inventory_movement') {
      before=db.prepare('SELECT * FROM inventory_movements WHERE id=?').get(id);
      if(!before) throw new AppError('Movimentação de estoque não encontrada.',404);
      const blocker=movementReversalEligibility(db,before);
      if(blocker) throw new AppError(blocker,409,'STOCK_MOVEMENT_CANNOT_BE_VOIDED');
      if(Number(before.quantity_delta)<0&&input.stock_return_confirmed!==true) throw new AppError('Confirme que a saída/perda foi lançada por engano e que os produtos estão fisicamente no estoque.',409,'STOCK_RETURN_CONFIRMATION_REQUIRED');
      const balance=db.prepare('SELECT quantity,total_cost_cents FROM inventory_balances WHERE product_id=? AND unit=?').get(before.product_id,before.unit)||{quantity:0,total_cost_cents:0};
      const reverseQty=-Number(before.quantity_delta); const reverseValue=-Number(before.value_delta_cents);
      const nextQty=Number(balance.quantity)+reverseQty; const nextCost=Number(balance.total_cost_cents)+reverseValue;
      if(nextQty<0||nextCost<0) throw new AppError('O estorno deixaria o saldo ou custo do estoque negativo.',409);
      db.prepare(`INSERT INTO inventory_balances(product_id,unit,quantity,total_cost_cents) VALUES(?,?,?,?)
        ON CONFLICT(product_id,unit) DO UPDATE SET quantity=excluded.quantity,total_cost_cents=excluded.total_cost_cents,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`)
        .run(before.product_id,before.unit,nextQty,nextCost);
      db.prepare(`INSERT INTO inventory_movements(product_id,unit,movement_type,quantity_delta,value_delta_cents,quantity_after,value_after_cents,reason,occurred_at,source_type,source_id)
        VALUES(?,?,?,?,?,?,?,?,?,'inventory_movement_void',?)`).run(before.product_id,before.unit,reverseQty>0?'adjustment_in':'adjustment_out',reverseQty,reverseValue,nextQty,nextCost,`Estorno da movimentação ${id} · ${reason}`,nowIso(),id);
      effects.stock={product_id:before.product_id,unit:before.unit,quantity_delta:reverseQty,value_delta_cents:reverseValue,quantity_after:nextQty,value_after_cents:nextCost};
    } else if(type==='inventory_conversion') {
      before=db.prepare('SELECT * FROM inventory_unit_conversions WHERE id=?').get(id);
      if(!before) throw new AppError('Conversão de estoque não encontrada.',404);
      const kg=db.prepare("SELECT quantity,total_cost_cents FROM inventory_balances WHERE product_id=? AND unit='kg'").get(before.product_id)||{quantity:0,total_cost_cents:0};
      const reserved=activeReservations(db,before.product_id,'kg');
      if(Number(kg.quantity)-reserved<Number(before.weight_grams_in)||Number(kg.total_cost_cents)<Number(before.cost_transferred_cents)) throw new AppError('Não há peso livre/custo suficiente para desfazer esta conversão. Verifique vendas e reservas posteriores.',409);
      const pieces=db.prepare("SELECT quantity,total_cost_cents FROM inventory_balances WHERE product_id=? AND unit='piece'").get(before.product_id)||{quantity:0,total_cost_cents:0};
      const kgQty=Number(kg.quantity)-Number(before.weight_grams_in); const kgCost=Number(kg.total_cost_cents)-Number(before.cost_transferred_cents);
      const pieceQty=Number(pieces.quantity)+Number(before.pieces_out); const pieceCost=Number(pieces.total_cost_cents)+Number(before.cost_transferred_cents);
      db.prepare(`INSERT INTO inventory_balances(product_id,unit,quantity,total_cost_cents) VALUES(?, 'kg', ?, ?)
        ON CONFLICT(product_id,unit) DO UPDATE SET quantity=excluded.quantity,total_cost_cents=excluded.total_cost_cents,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`).run(before.product_id,kgQty,kgCost);
      db.prepare(`INSERT INTO inventory_balances(product_id,unit,quantity,total_cost_cents) VALUES(?, 'piece', ?, ?)
        ON CONFLICT(product_id,unit) DO UPDATE SET quantity=excluded.quantity,total_cost_cents=excluded.total_cost_cents,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`).run(before.product_id,pieceQty,pieceCost);
      db.prepare(`INSERT INTO inventory_movements(product_id,unit,movement_type,quantity_delta,value_delta_cents,quantity_after,value_after_cents,reason,occurred_at,source_type,source_id)
        VALUES(?, 'kg','adjustment_out',?,?,?,?,?,?,'inventory_conversion_void',?)`).run(before.product_id,-Number(before.weight_grams_in),-Number(before.cost_transferred_cents),kgQty,kgCost,`Estorno da conversão ${id} · ${reason}`,nowIso(),id);
      db.prepare(`INSERT INTO inventory_movements(product_id,unit,movement_type,quantity_delta,value_delta_cents,quantity_after,value_after_cents,reason,occurred_at,source_type,source_id)
        VALUES(?, 'piece','adjustment_in',?,?,?,?,?,?,'inventory_conversion_void',?)`).run(before.product_id,Number(before.pieces_out),Number(before.cost_transferred_cents),pieceQty,pieceCost,`Estorno da conversão ${id} · ${reason}`,nowIso(),id);
      effects.stock={kg_after:kgQty,pieces_after:pieceQty,cost_transferred_cents:before.cost_transferred_cents};
    } else if(type==='expense') {
      before=db.prepare('SELECT * FROM expenses WHERE id=?').get(id);
      if(!before) throw new AppError('Despesa não encontrada.',404);
      if(before.status==='cancelled') throw new AppError('A despesa já está cancelada.',409);
      if(before.status==='paid') {
        if(input.financial_entry_error_confirmed!==true) throw new AppError('Confirme que o pagamento foi registrado por engano e que não houve saída real de dinheiro.',409,'FINANCIAL_ERROR_CONFIRMATION_REQUIRED');
        db.prepare(`UPDATE cash_transactions SET voided_at=?,void_reason=? WHERE source_type='expense' AND source_id=? AND voided_at IS NULL`).run(nowIso(),reason,id);
      }
      db.prepare("UPDATE expenses SET status='cancelled' WHERE id=?").run(id);
    } else if(type==='trip') {
      before=db.prepare('SELECT * FROM trips WHERE id=?').get(id);
      if(!before) throw new AppError('Viagem não encontrada.',404);
      if(before.status==='cancelled') throw new AppError('A viagem já está cancelada.',409);
      db.prepare("UPDATE trips SET status='cancelled' WHERE id=?").run(id);
      effects.note='As despesas vinculadas permanecem no financeiro e devem ser corrigidas individualmente se também estiverem erradas.';
    } else if(type==='customer_payment') {
      before=db.prepare('SELECT * FROM payments WHERE id=?').get(id);
      if(!before) throw new AppError('Recebimento não encontrado.',404);
      if(before.voided_at) throw new AppError('O recebimento já foi estornado.',409);
      if(input.financial_entry_error_confirmed!==true) throw new AppError('Confirme que o recebimento foi registrado por engano e que não houve entrada real de dinheiro.',409,'FINANCIAL_ERROR_CONFIRMATION_REQUIRED');
      db.prepare('UPDATE payments SET voided_at=?,void_reason=? WHERE id=?').run(nowIso(),reason,id);
      db.prepare(`UPDATE cash_transactions SET voided_at=?,void_reason=? WHERE source_type='customer_payment' AND source_id=? AND voided_at IS NULL`).run(nowIso(),reason,id);
      const receivables=db.prepare('SELECT receivable_id FROM payment_allocations WHERE payment_id=?').all(id);
      for(const row of receivables) updateReceivableAfterPaymentVoid(db,row.receivable_id);
      effects.receivables_recalculated=receivables.map(x=>x.receivable_id);
    } else if(type==='supplier_payment') {
      before=db.prepare('SELECT * FROM supplier_payments WHERE id=?').get(id);
      if(!before) throw new AppError('Pagamento ao fornecedor não encontrado.',404);
      if(before.voided_at) throw new AppError('O pagamento já foi estornado.',409);
      if(input.financial_entry_error_confirmed!==true) throw new AppError('Confirme que o pagamento foi registrado por engano e que não houve saída real de dinheiro.',409,'FINANCIAL_ERROR_CONFIRMATION_REQUIRED');
      db.prepare('UPDATE supplier_payments SET voided_at=?,void_reason=? WHERE id=?').run(nowIso(),reason,id);
      db.prepare(`UPDATE cash_transactions SET voided_at=?,void_reason=? WHERE source_type='supplier_payment' AND source_id=? AND voided_at IS NULL`).run(nowIso(),reason,id);
      const payables=db.prepare(`SELECT DISTINCT ap.id FROM supplier_payment_allocations spa JOIN payable_installments pi ON pi.id=spa.payable_installment_id
        JOIN accounts_payable ap ON ap.id=pi.accounts_payable_id WHERE spa.supplier_payment_id=?`).all(id);
      for(const row of payables) updatePayableAfterPaymentVoid(db,row.id);
      effects.payables_recalculated=payables.map(x=>x.id);
    }
    insertVoid(db,type,id,reason,before,effects);
    return {type,id,reason,effects,voided_at:nowIso()};
  })();
}

function listVoidHistory(db,query={}) {
  const limit=Math.min(500,Math.max(1,Number(query.limit)||200));
  const rows=db.prepare('SELECT * FROM record_voids ORDER BY created_at DESC,id DESC LIMIT ?').all(limit);
  return rows.map(row=>{
    let reference=`${row.entity_type} #${row.entity_id}`; let party_name='—'; let description='Registro estornado';
    if(row.entity_type==='purchase') { const x=db.prepare('SELECT po.purchase_number,s.name AS party_name FROM purchase_orders po JOIN suppliers s ON s.id=po.supplier_id WHERE po.id=?').get(row.entity_id); if(x){reference=x.purchase_number;party_name=x.party_name;} }
    else if(row.entity_type==='delivery') { const x=db.prepare('SELECT d.delivery_number,c.name AS party_name FROM deliveries d JOIN customer_orders o ON o.id=d.customer_order_id JOIN customers c ON c.id=o.customer_id WHERE d.id=?').get(row.entity_id); if(x){reference=x.delivery_number;party_name=x.party_name;} }
    else if(row.entity_type==='order') { const x=db.prepare('SELECT o.order_number,c.name AS party_name FROM customer_orders o JOIN customers c ON c.id=o.customer_id WHERE o.id=?').get(row.entity_id); if(x){reference=x.order_number;party_name=x.party_name;} }
    else if(row.entity_type==='inventory_movement') { const x=db.prepare('SELECT m.id,p.name AS party_name,m.reason FROM inventory_movements m JOIN products p ON p.id=m.product_id WHERE m.id=?').get(row.entity_id); if(x){reference=`MOV-${String(x.id).padStart(6,'0')}`;party_name=x.party_name;description=x.reason||description;} }
    else if(row.entity_type==='inventory_conversion') { const x=db.prepare('SELECT c.id,p.name AS party_name,c.reason FROM inventory_unit_conversions c JOIN products p ON p.id=c.product_id WHERE c.id=?').get(row.entity_id); if(x){reference=`CONV-${x.id}`;party_name=x.party_name;description=x.reason||description;} }
    else if(row.entity_type==='expense') { const x=db.prepare('SELECT e.description,ec.name AS party_name FROM expenses e JOIN expense_categories ec ON ec.id=e.expense_category_id WHERE e.id=?').get(row.entity_id); if(x){reference=`DES-${row.entity_id}`;party_name=x.party_name;description=x.description;} }
    else if(row.entity_type==='trip') { const x=db.prepare('SELECT trip_number,destination AS party_name FROM trips WHERE id=?').get(row.entity_id); if(x){reference=x.trip_number;party_name=x.party_name;} }
    else if(row.entity_type==='customer_payment') { const x=db.prepare('SELECT p.id,c.name AS party_name FROM payments p JOIN customers c ON c.id=p.customer_id WHERE p.id=?').get(row.entity_id); if(x){reference=`REC-${x.id}`;party_name=x.party_name;} }
    else if(row.entity_type==='supplier_payment') { const x=db.prepare('SELECT p.id,s.name AS party_name FROM supplier_payments p JOIN suppliers s ON s.id=p.supplier_id WHERE p.id=?').get(row.entity_id); if(x){reference=`PAG-${x.id}`;party_name=x.party_name;} }
    return {...row,reference,party_name,description};
  });
}

module.exports={listRecords,listVoidHistory,voidRecord};
