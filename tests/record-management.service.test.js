'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {openDatabase,databaseDiagnostics}=require('../backend/database');
const catalog=require('../backend/services/catalog.service');
const purchases=require('../backend/services/purchases.service');
const orders=require('../backend/services/orders.service');
const inventory=require('../backend/services/inventory.service');
const deliveries=require('../backend/services/deliveries.service');
const finance=require('../backend/services/finance.service');
const records=require('../backend/services/record-management.service');

function fixture({stock=10,unit='piece'}={}){
  const {db}=openDatabase({filename:':memory:'});
  const customer=catalog.createCustomer(db,{name:'Cliente Correção'});
  const supplier=catalog.createSupplier(db,{name:'Fornecedor Correção'});
  const product=catalog.createProduct(db,{name:'Queijo Correção',sale_mode:unit,sale_unit:unit,default_weight_kg:'0.500',...(unit==='piece'?{sale_price_piece:'40.00'}:{sale_price_kg:'50.00'})});
  catalog.addProductToSupplier(db,supplier.id,{productId:product.id,supplier_cost:'20.00',supplier_cost_unit:unit});
  let purchase=null;
  if(stock>0){
    purchase=purchases.createPurchaseOrder(db,{supplierId:supplier.id,ordered_at:'2026-11-20',items:[{productId:product.id,unit,...(unit==='piece'?{quantity_pieces:stock}:{weight_kg:(stock/1000).toFixed(3)})}]});
    purchases.createReceipt(db,purchase.id,{received_at:'2026-11-20',items:[{purchaseItemId:purchase.items[0].id,...(unit==='piece'?{quantity_pieces:stock}:{weight_kg:(stock/1000).toFixed(3)})}]});
  }
  const method=db.prepare("SELECT id FROM payment_methods WHERE name='Pix'").get();
  return {db,customer,supplier,product,purchase,method};
}
function createSale(f,qty=2){
  const order=orders.createOrder(f.db,{customerId:f.customer.id,ordered_at:'2026-11-21',items:[{productId:f.product.id,unit:'piece',quantity_pieces:qty,unit_price:'40.00'}]});
  orders.changeOrderStatus(f.db,order.id,'confirmed');
  const delivery=deliveries.createDelivery(f.db,{orderId:order.id,items:[{orderItemId:order.items[0].id,quantity:qty,unit_price:'40.00'}]});
  const confirmed=deliveries.confirmDelivery(f.db,delivery.id,{delivered_at:'2026-11-22'});
  return {order,delivery:confirmed,sale:confirmed.sale,receivable:confirmed.sale.receivable_id};
}

test('Etapa 9.1: cancela compra sem recebimento e preserva trilha de auditoria',()=>{
  const f=fixture({stock:0});
  try{
    const purchase=purchases.createPurchaseOrder(f.db,{supplierId:f.supplier.id,ordered_at:'2026-11-22',items:[{productId:f.product.id,unit:'piece',quantity_pieces:2}]});
    const result=records.voidRecord(f.db,'purchase',purchase.id,{reason:'Compra cadastrada em duplicidade'});
    assert.equal(result.type,'purchase');
    assert.equal(f.db.prepare('SELECT status FROM purchase_orders WHERE id=?').get(purchase.id).status,'cancelled');
    assert.equal(f.db.prepare("SELECT COUNT(*) AS total FROM record_voids WHERE entity_type='purchase' AND entity_id=?").get(purchase.id).total,1);
    assert.throws(()=>records.voidRecord(f.db,'purchase',purchase.id,{reason:'Repetir estorno'}),/já foi excluído|já está cancelada/i);
  }finally{f.db.close();}
});

test('Etapa 9.1: estorna compra recebida quando não existem movimentos posteriores',()=>{
  const f=fixture({stock:5});
  try{
    const before=f.db.prepare("SELECT quantity,total_cost_cents FROM inventory_balances WHERE product_id=? AND unit='piece'").get(f.product.id);
    records.voidRecord(f.db,'purchase',f.purchase.id,{reason:'Recebimento lançado na compra errada'});
    const after=f.db.prepare("SELECT quantity,total_cost_cents FROM inventory_balances WHERE product_id=? AND unit='piece'").get(f.product.id);
    assert.equal(after.quantity,0);
    assert.equal(after.total_cost_cents,0);
    assert.equal(f.db.prepare('SELECT status FROM purchase_orders WHERE id=?').get(f.purchase.id).status,'cancelled');
    assert.ok(before.quantity>after.quantity);
    assert.equal(databaseDiagnostics(f.db).foreignKeys,'ok');
  }finally{f.db.close();}
});

test('Etapa 9.1: bloqueia estorno de compra quando já houve movimentação posterior',()=>{
  const f=fixture({stock:5});
  try{
    inventory.createAdjustment(f.db,{productId:f.product.id,unit:'piece',kind:'adjustment_in',quantity:1,unit_cost:'20.00',reason:'Entrada posterior'});
    assert.throws(()=>records.voidRecord(f.db,'purchase',f.purchase.id,{reason:'Compra errada'}),/outra movimentação|movimentação posterior/i);
    assert.equal(f.db.prepare('SELECT status FROM purchase_orders WHERE id=?').get(f.purchase.id).status,'received');
  }finally{f.db.close();}
});

test('Etapa 9.1: estorna entrega, reverte venda e conta a receber e devolve estoque',()=>{
  const f=fixture({stock:10});
  try{
    const sale=createSale(f,2);
    assert.equal(f.db.prepare("SELECT quantity FROM inventory_balances WHERE product_id=? AND unit='piece'").get(f.product.id).quantity,8);
    assert.throws(()=>records.voidRecord(f.db,'delivery',sale.delivery.id,{reason:'Entrega lançada errada'}),/Confirme que os produtos/);
    records.voidRecord(f.db,'delivery',sale.delivery.id,{reason:'Entrega registrada por engano',stock_return_confirmed:true});
    assert.equal(f.db.prepare("SELECT quantity FROM inventory_balances WHERE product_id=? AND unit='piece'").get(f.product.id).quantity,10);
    assert.equal(f.db.prepare('SELECT status FROM sales WHERE id=?').get(sale.sale.id).status,'reversed');
    assert.equal(f.db.prepare('SELECT status FROM receivables WHERE sale_id=?').get(sale.sale.id).status,'cancelled');
    assert.equal(f.db.prepare('SELECT status FROM deliveries WHERE id=?').get(sale.delivery.id).status,'cancelled');
    assert.equal(orders.getOrder(f.db,sale.order.id).status,'confirmed');
    assert.equal(inventory.listInventory(f.db).find(x=>x.product_id===f.product.id&&x.unit==='piece').reserved,2);
    assert.equal(finance.getFinancialSummary(f.db,{from:'2026-11-01',to:'2026-11-30'}).revenue_cents,0);
  }finally{f.db.close();}
});

test('Etapa 9.1: bloqueia estorno de entrega com recebimento ativo e permite após estornar pagamento incorreto',()=>{
  const f=fixture({stock:10});
  try{
    const sale=createSale(f,2);
    finance.registerCustomerPayment(f.db,{customer_id:f.customer.id,receivable_id:sale.receivable,amount:'80.00',paid_at:'2026-11-22',payment_method_id:f.method.id});
    const payment=f.db.prepare('SELECT id FROM payments ORDER BY id DESC LIMIT 1').get();
    assert.throws(()=>records.voidRecord(f.db,'delivery',sale.delivery.id,{reason:'Venda lançada por engano',stock_return_confirmed:true}),/recebimentos vinculados/i);
    assert.throws(()=>records.voidRecord(f.db,'customer_payment',payment.id,{reason:'Pagamento errado'}),/Confirme que o recebimento/);
    records.voidRecord(f.db,'customer_payment',payment.id,{reason:'Recebimento lançado por engano',financial_entry_error_confirmed:true});
    assert.equal(finance.listReceivables(f.db)[0].paid_cents,0);
    assert.equal(finance.listCashTransactions(f.db,{type:'all'}).length,0);
    records.voidRecord(f.db,'delivery',sale.delivery.id,{reason:'Entrega registrada por engano',stock_return_confirmed:true});
    assert.equal(f.db.prepare("SELECT quantity FROM inventory_balances WHERE product_id=? AND unit='piece'").get(f.product.id).quantity,10);
  }finally{f.db.close();}
});

test('Etapa 9.1: estorno de ajuste manual cria movimento inverso e impede saldo negativo',()=>{
  const f=fixture({stock:0});
  try{
    const movement=inventory.createAdjustment(f.db,{productId:f.product.id,unit:'piece',kind:'opening',quantity:5,unit_cost:'10.00',reason:'Estoque inicial de teste'});
    records.voidRecord(f.db,'inventory_movement',movement.id,{reason:'Estoque inicial informado errado'});
    const balance=f.db.prepare("SELECT quantity,total_cost_cents FROM inventory_balances WHERE product_id=? AND unit='piece'").get(f.product.id);
    assert.equal(balance.quantity,0);assert.equal(balance.total_cost_cents,0);
    assert.equal(f.db.prepare("SELECT COUNT(*) AS total FROM inventory_movements WHERE reason LIKE 'Estorno da movimentação%'").get().total,1);
  }finally{f.db.close();}
});

test('Etapa 9.1: estorno de despesa paga exige confirmação e retira lançamento do caixa',()=>{
  const f=fixture({stock:0});
  try{
    const category=finance.listExpenseCategories(f.db).find(x=>x.name==='Combustível');
    const expense=finance.createExpense(f.db,{expense_category_id:category.id,description:'Despesa de teste',incurred_on:'2026-11-22',amount:'50.00',status:'paid',paid_at:'2026-11-22',payment_method_id:f.method.id});
    assert.equal(finance.listCashTransactions(f.db,{type:'outflow'}).length,1);
    assert.throws(()=>records.voidRecord(f.db,'expense',expense.id,{reason:'Despesa duplicada'}),/Confirme que o pagamento/);
    records.voidRecord(f.db,'expense',expense.id,{reason:'Despesa paga lançada por engano',financial_entry_error_confirmed:true});
    assert.equal(finance.listCashTransactions(f.db,{type:'all'}).length,0);
    assert.equal(finance.listExpenses(f.db).find(x=>x.id===expense.id).status,'cancelled');
  }finally{f.db.close();}
});

test('Etapa 9.1: estorno de pagamento de fornecedor recalcula conta a pagar e caixa',()=>{
  const f=fixture({stock:0});
  try{
    const purchase=purchases.createPurchaseOrder(f.db,{supplierId:f.supplier.id,items:[{productId:f.product.id,unit:'piece',quantity_pieces:2}]});
    const payable=finance.createPayableFromPurchase(f.db,{purchase_order_id:purchase.id,first_due_date:'2026-12-01'});
    finance.registerSupplierPayment(f.db,{supplier_id:f.supplier.id,installment_id:payable.installments[0].id,amount:'10.00',paid_at:'2026-11-22',payment_method_id:f.method.id});
    const payment=f.db.prepare('SELECT id FROM supplier_payments ORDER BY id DESC LIMIT 1').get();
    assert.equal(finance.getPayable(f.db,payable.id).total_paid_cents,1000);
    records.voidRecord(f.db,'supplier_payment',payment.id,{reason:'Pagamento lançado em duplicidade',financial_entry_error_confirmed:true});
    assert.equal(finance.getPayable(f.db,payable.id).total_paid_cents,0);
    assert.equal(finance.listCashTransactions(f.db,{type:'all'}).length,0);
  }finally{f.db.close();}
});

test('Etapa 9.1: cancela pedido confirmado sem entrega e libera reserva',()=>{
  const f=fixture({stock:5});
  try{
    const order=orders.createOrder(f.db,{customerId:f.customer.id,ordered_at:'2026-11-22',items:[{productId:f.product.id,unit:'piece',quantity_pieces:2}]});
    orders.changeOrderStatus(f.db,order.id,'confirmed');
    assert.equal(inventory.listInventory(f.db).find(x=>x.product_id===f.product.id&&x.unit==='piece').reserved,2);
    records.voidRecord(f.db,'order',order.id,{reason:'Pedido duplicado pelo operador'});
    assert.equal(orders.getOrder(f.db,order.id).status,'cancelled');
    assert.equal(inventory.listInventory(f.db).find(x=>x.product_id===f.product.id&&x.unit==='piece').reserved,0);
  }finally{f.db.close();}
});

test('Etapa 9.1: desfaz conversão de peças para kg sem alterar o valor total do estoque',()=>{
  const f=fixture({stock:4});
  try{
    const before=inventory.inventorySummary(f.db).value_cents;
    const conversion=inventory.convertPiecesToKg(f.db,{productId:f.product.id,pieces:2,weight_kg:'0.950',reason:'Pesagem de teste'});
    records.voidRecord(f.db,'inventory_conversion',conversion.id,{reason:'Conversão informada incorretamente'});
    const pieces=f.db.prepare("SELECT quantity,total_cost_cents FROM inventory_balances WHERE product_id=? AND unit='piece'").get(f.product.id);
    const kg=f.db.prepare("SELECT quantity,total_cost_cents FROM inventory_balances WHERE product_id=? AND unit='kg'").get(f.product.id);
    assert.equal(pieces.quantity,4);assert.equal(kg.quantity,0);
    assert.equal(inventory.inventorySummary(f.db).value_cents,before);
  }finally{f.db.close();}
});

test('Etapa 9.1: lista registros corrigíveis e mantém histórico com motivo',()=>{
  const f=fixture({stock:0});
  try{
    const purchase=purchases.createPurchaseOrder(f.db,{supplierId:f.supplier.id,items:[{productId:f.product.id,unit:'piece',quantity_pieces:1}]});
    const visible=records.listRecords(f.db,{type:'purchase'});
    assert.equal(visible.length,1);
    assert.equal(visible[0].reference,purchase.purchase_number);
    records.voidRecord(f.db,'purchase',purchase.id,{reason:'Compra de teste duplicada'});
    const history=records.listVoidHistory(f.db);
    assert.equal(history.length,1);
    assert.equal(history[0].reference,purchase.purchase_number);
    assert.equal(history[0].reason,'Compra de teste duplicada');
    assert.equal(records.listRecords(f.db,{type:'purchase'}).length,0);
  }finally{f.db.close();}
});

test('Etapa 9.1: estorno de saída manual exige confirmar que a mercadoria está fisicamente disponível',()=>{
  const f=fixture({stock:5});
  try{
    const movement=inventory.createAdjustment(f.db,{productId:f.product.id,unit:'piece',kind:'adjustment_out',quantity:2,reason:'Saída manual para teste'});
    assert.throws(()=>records.voidRecord(f.db,'inventory_movement',movement.id,{reason:'Saída digitada errada'}),/Confirme que a saída/);
    records.voidRecord(f.db,'inventory_movement',movement.id,{reason:'Saída digitada errada',stock_return_confirmed:true});
    const balance=f.db.prepare("SELECT quantity FROM inventory_balances WHERE product_id=? AND unit='piece'").get(f.product.id);
    assert.equal(balance.quantity,5);
  }finally{f.db.close();}
});

test('Etapa 9.1: permite estornar compra depois de estornar entrega e cancelar pedido vinculado',()=>{
  const f=fixture({stock:10});
  try{
    const sale=createSale(f,2);
    records.voidRecord(f.db,'delivery',sale.delivery.id,{reason:'Entrega registrada por engano',stock_return_confirmed:true});
    records.voidRecord(f.db,'order',sale.order.id,{reason:'Pedido vinculado também foi lançado por engano'});
    const result=records.voidRecord(f.db,'purchase',f.purchase.id,{reason:'Compra original lançada por engano'});
    assert.equal(result.type,'purchase');
    const balance=f.db.prepare("SELECT quantity,total_cost_cents FROM inventory_balances WHERE product_id=? AND unit='piece'").get(f.product.id);
    assert.equal(balance.quantity,0);assert.equal(balance.total_cost_cents,0);
  }finally{f.db.close();}
});
