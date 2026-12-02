'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {openDatabase,databaseDiagnostics}=require('../backend/database');
const catalog=require('../backend/services/catalog.service');
const purchases=require('../backend/services/purchases.service');
const orders=require('../backend/services/orders.service');
const inventory=require('../backend/services/inventory.service');
const deliveries=require('../backend/services/deliveries.service');
const documents=require('../backend/services/order-document.service');

function seed(db,{unit='piece',stock=10}={}){
  const customer=catalog.createCustomer(db,{name:'Cliente São José'});
  const supplier=catalog.createSupplier(db,{name:'Fornecedor integrado'});
  const product=catalog.createProduct(db,{name:'Queijo Teste',sale_mode:unit==='piece'?'piece':'kg',sale_unit:unit,default_weight_kg:'0.500',
    ...(unit==='piece'?{sale_price_piece:'40.00'}:{sale_price_kg:'50.00'})});
  catalog.addProductToSupplier(db,supplier.id,{productId:product.id,supplier_cost:unit==='piece'?'20.00':'20.00',supplier_cost_unit:unit});
  if(stock>0){
    const buy=purchases.createPurchaseOrder(db,{supplierId:supplier.id,ordered_at:'2026-11-19',items:[{productId:product.id,unit,
      ...(unit==='piece'?{quantity_pieces:stock}:{weight_kg:(stock/1000).toFixed(3)})}]});
    purchases.createReceipt(db,buy.id,{received_at:'2026-11-20',items:[{purchaseItemId:buy.items[0].id,
      ...(unit==='piece'?{quantity_pieces:stock}:{weight_kg:(stock/1000).toFixed(3)})}]});
  }
  return {customer,supplier,product};
}
function confirmOrder(db,customerId,productId,qty,unit='piece'){
  const order=orders.createOrder(db,{customerId,ordered_at:'2026-11-21',items:[{productId,unit,
    ...(unit==='piece'?{quantity_pieces:qty}:{weight_kg:(qty/1000).toFixed(3)})}]});
  return orders.changeOrderStatus(db,order.id,'confirmed');
}
test('Etapa 7: entrega parcial e integral geram uma venda por entrega, estoque, reservas e contas a receber',()=>{
  const {db}=openDatabase({filename:':memory:'});
  try{
    const {customer,product}=seed(db);
    const order=confirmOrder(db,customer.id,product.id,6);
    assert.equal(deliveries.listEligibleOrders(db).length,1);
    const draft=deliveries.createDelivery(db,{orderId:order.id,scheduled_at:'2026-11-22',items:[{orderItemId:order.items[0].id,quantity:2,unit_price:'45.00',discount:'5.00'}]});
    assert.equal(draft.status,'draft');
    assert.equal(deliveries.listEligibleOrders(db).length,0,'não cria rascunho paralelo');
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM sales').get().total,0);
    const first=deliveries.confirmDelivery(db,draft.id,{delivered_at:'2026-11-22'});
    assert.equal(first.sale.total_cents,8500);
    assert.equal(orders.getOrder(db,order.id).status,'partially_delivered');
    assert.equal(db.prepare('SELECT quantity FROM inventory_balances WHERE product_id=? AND unit=?').get(product.id,'piece').quantity,8);
    assert.equal(inventory.listInventory(db).find(row=>row.product_id===product.id&&row.unit==='piece').reserved,4);
    assert.equal(deliveries.getDelivery(db,draft.id).sale.receivable_status,'open');
    assert.throws(()=>deliveries.confirmDelivery(db,draft.id,{delivered_at:'2026-11-22'}),/já foi finalizada/);
    const next=deliveries.createDelivery(db,{orderId:order.id,items:[{orderItemId:order.items[0].id,quantity:4}]});
    const done=deliveries.confirmDelivery(db,next.id,{delivered_at:'2026-11-23'});
    assert.equal(done.sale.total_cents,16000);
    assert.equal(orders.getOrder(db,order.id).status,'delivered');
    assert.equal(deliveries.listEligibleOrders(db).length,0);
    assert.equal(db.prepare('SELECT quantity FROM inventory_balances WHERE product_id=? AND unit=?').get(product.id,'piece').quantity,4);
    assert.equal(inventory.listInventory(db).find(row=>row.product_id===product.id&&row.unit==='piece').reserved,0);
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM sales').get().total,2);
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM receivables').get().total,2);
    assert.equal(databaseDiagnostics(db).foreignKeys,'ok');
  }finally{db.close();}
});
test('Etapa 7: não entrega mais do que o saldo do pedido nem deixa estoque negativo; sem venda órfã',()=>{
  const {db}=openDatabase({filename:':memory:'});
  try{
    const {customer,product}=seed(db,{stock:3});
    const order=confirmOrder(db,customer.id,product.id,5);
    assert.throws(()=>deliveries.createDelivery(db,{orderId:order.id,items:[{orderItemId:order.items[0].id,quantity:6}]}),/ultrapassa o saldo/);
    const draft=deliveries.createDelivery(db,{orderId:order.id,items:[{orderItemId:order.items[0].id,quantity:5}]});
    assert.throws(()=>deliveries.confirmDelivery(db,draft.id),/Estoque insuficiente/);
    assert.equal(db.prepare('SELECT quantity FROM inventory_balances WHERE product_id=? AND unit=?').get(product.id,'piece').quantity,3);
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM sales').get().total,0);
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM inventory_delivery_outflows').get().total,0);
  }finally{db.close();}
});
test('Etapa 7: pedido de outro cliente bloqueia uso de estoque já reservado',()=>{
  const {db}=openDatabase({filename:':memory:'});
  try{
    const {customer,product}=seed(db,{stock:10});
    const another=catalog.createCustomer(db,{name:'Outro cliente'});
    const order1=confirmOrder(db,customer.id,product.id,7);
    const order2=confirmOrder(db,another.id,product.id,4);
    const draft=deliveries.createDelivery(db,{orderId:order2.id,items:[{orderItemId:order2.items[0].id,quantity:4}]});
    assert.throws(()=>deliveries.confirmDelivery(db,draft.id),/Estoque insuficiente/);
    assert.equal(orders.getOrder(db,order1.id).status,'confirmed');
  }finally{db.close();}
});
test('Etapa 7: cancelamento apenas do rascunho de entrega não cancela o pedido',()=>{
  const {db}=openDatabase({filename:':memory:'});
  try{
    const {customer,product}=seed(db);
    const order=confirmOrder(db,customer.id,product.id,2);
    const draft=deliveries.createDelivery(db,{orderId:order.id,items:[{orderItemId:order.items[0].id,quantity:1}]});
    assert.throws(()=>deliveries.createDelivery(db,{orderId:order.id,items:[{orderItemId:order.items[0].id,quantity:1}]}),/Finalize ou cancele/);
    deliveries.cancelDelivery(db,draft.id);
    assert.equal(deliveries.listEligibleOrders(db).length,1);
    assert.equal(orders.getOrder(db,order.id).status,'confirmed');
    assert.throws(()=>deliveries.confirmDelivery(db,draft.id),/já foi finalizada ou cancelada/);
  }finally{db.close();}
});
test('Etapa 7: venda por kg com centavos, desconto, custo proporcional e saldo em gramas',()=>{
  const {db}=openDatabase({filename:':memory:'});
  try{
    const {customer,product}=seed(db,{unit:'kg',stock:3000});
    const order=confirmOrder(db,customer.id,product.id,2500,'kg');
    const delivery=deliveries.createDelivery(db,{orderId:order.id,items:[{orderItemId:order.items[0].id,quantity:'1.250',unit_price:'60.00',discount:'5.00'}]});
    const confirmed=deliveries.confirmDelivery(db,delivery.id,{delivered_at:'2026-11-22'});
    assert.equal(confirmed.sale.total_cents,7000);
    assert.equal(db.prepare('SELECT quantity FROM inventory_balances WHERE product_id=? AND unit=?').get(product.id,'kg').quantity,1750);
    assert.equal(db.prepare('SELECT quantity_delta FROM inventory_delivery_outflows WHERE delivery_item_id=?').get(confirmed.items[0].id).quantity_delta,-1250);
  }finally{db.close();}
});
test('Etapa 7: permite comprar por peça mesmo com produto vendido apenas por kg; converte custo pelo peso médio',()=>{
  const {db}=openDatabase({filename:':memory:'});
  try{
    const supplier=catalog.createSupplier(db,{name:'Fornecedor por peça'});
    const product=catalog.createProduct(db,{name:'Queijo vendido por kg',sale_mode:'kg',sale_unit:'kg',cost_basis:'kg',default_weight_kg:'0.500'});
    catalog.addProductToSupplier(db,supplier.id,{productId:product.id,supplier_cost:'40.00',supplier_cost_unit:'kg'});
    const buy=purchases.createPurchaseOrder(db,{supplierId:supplier.id,items:[{productId:product.id,unit:'piece',quantity_pieces:3}]});
    assert.equal(buy.items[0].unit,'piece');
    assert.equal(buy.items[0].unit_cost_cents,2000);
    assert.equal(buy.total_estimated_cents,6000);
    purchases.createReceipt(db,buy.id,{received_at:'2026-11-22',items:[{purchaseItemId:buy.items[0].id,quantity_pieces:3}]});
    assert.equal(db.prepare('SELECT quantity FROM inventory_balances WHERE product_id=? AND unit=?').get(product.id,'piece').quantity,3);
  }finally{db.close();}
});
test('Etapa 7: conversão de peças compradas para kg pesado mantém valor do estoque e permite vender por kg',()=>{
  const {db}=openDatabase({filename:':memory:'});
  try{
    const supplier=catalog.createSupplier(db,{name:'Fornecedor conversão'});
    const product=catalog.createProduct(db,{name:'Queijo por kg comprado em peças',sale_mode:'kg',sale_unit:'kg',cost_basis:'kg',default_weight_kg:'0.500',sale_price_kg:'60.00'});
    const customer=catalog.createCustomer(db,{name:'Cliente por kg'});
    catalog.addProductToSupplier(db,supplier.id,{productId:product.id,supplier_cost:'40.00',supplier_cost_unit:'kg'});
    const purchase=purchases.createPurchaseOrder(db,{supplierId:supplier.id,items:[{productId:product.id,unit:'piece',quantity_pieces:4}]});
    purchases.createReceipt(db,purchase.id,{items:[{purchaseItemId:purchase.items[0].id,quantity_pieces:4}]});
    const valueBefore=inventory.inventorySummary(db).value_cents;
    const conversion=inventory.convertPiecesToKg(db,{productId:product.id,pieces:4,weight_kg:'1.930',reason:'Pesagem real para venda'});
    assert.equal(conversion.weight_grams_in,1930);
    assert.equal(inventory.inventorySummary(db).value_cents,valueBefore);
    assert.equal(inventory.listInventory(db).find(x=>x.product_id===product.id&&x.unit==='piece').quantity,0);
    assert.equal(inventory.listInventory(db).find(x=>x.product_id===product.id&&x.unit==='kg').quantity,1930);
    assert.throws(()=>inventory.convertPiecesToKg(db,{productId:product.id,pieces:1,weight_kg:'0.500',reason:'Duplicar'}),/insuficientes/);
    const order=confirmOrder(db,customer.id,product.id,1500,'kg');
    const draft=deliveries.createDelivery(db,{orderId:order.id,items:[{orderItemId:order.items[0].id,quantity:'1.500'}]});
    const done=deliveries.confirmDelivery(db,draft.id);
    assert.equal(done.sale.total_cents,9000);
    assert.equal(inventory.listInventory(db).find(x=>x.product_id===product.id&&x.unit==='kg').quantity,430);
    assert.ok(inventory.listMovements(db,{productId:product.id}).some(x=>x.movement_type==='sale_exit'));
    assert.equal(databaseDiagnostics(db).foreignKeys,'ok');
  }finally{db.close();}
});
test('Etapa 7: nome do PDF/PNG usa data + nome do cliente + número do pedido',()=>{
  const {db}=openDatabase({filename:':memory:'});
  try{
    const customer=catalog.createCustomer(db,{name:'Maria de Fátima / João'});
    const product=catalog.createProduct(db,{name:'Queijo arquivo'});
    const order=orders.createOrder(db,{customerId:customer.id,ordered_at:'2026-11-22',items:[{productId:product.id,unit:'piece',quantity_pieces:1}]});
    const doc=documents.buildOrderDocument(db,order.id);
    assert.match(doc.filename_base,/^2026-11-22_Maria-de-Fatima-Joao_PED-202611-\d{4}$/);
  }finally{db.close();}
});
test('Etapa 7: migração aditiva preserva dados existentes ao atualizar banco da Etapa 6',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'de-minas-stage7-'));
  const filename=path.join(dir,'upgrade.sqlite');
  try{
    const {db}=openDatabase({filename});
    const customer=catalog.createCustomer(db,{name:'Cliente histórico'});
    const product=catalog.createProduct(db,{name:'Queijo histórico'});
    orders.createOrder(db,{customerId:customer.id,items:[{productId:product.id,unit:'piece',quantity_pieces:2}]});
    db.exec("DROP TABLE inventory_delivery_outflows;DELETE FROM schema_migrations WHERE version='007';");
    db.close();
    const next=openDatabase({filename});
    try{
      assert.equal(databaseDiagnostics(next.db).migrationsApplied,12);
      assert.equal(next.db.prepare('SELECT COUNT(*) AS c FROM customers WHERE name=?').get('Cliente histórico').c,1);
      assert.equal(next.db.prepare('SELECT COUNT(*) AS c FROM customer_orders').get().c,1);
      assert.equal(databaseDiagnostics(next.db).integrity,'ok');
      assert.equal(databaseDiagnostics(next.db).foreignKeys,'ok');
    }finally{next.db.close();}
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
