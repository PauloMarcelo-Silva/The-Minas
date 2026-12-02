const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {openDatabase,databaseDiagnostics}=require('../backend/database');
const catalog=require('../backend/services/catalog.service');
const purchases=require('../backend/services/purchases.service');
const inventory=require('../backend/services/inventory.service');
const orders=require('../backend/services/orders.service');

function seed(db){
  const supplier=catalog.createSupplier(db,{name:'Fornecedor testes estoque'});
  const product=catalog.createProduct(db,{name:'Queijo estoque',code:'EST-001',sale_mode:'both',sale_unit:'kg',default_weight_kg:'0.500',cost_basis:'kg',minimum_stock_kg:'3.000',minimum_stock_pieces:2});
  catalog.addProductToSupplier(db,supplier.id,{productId:product.id,supplier_cost:'40.00',supplier_cost_unit:'kg'});
  return {supplier,product};
}
function createReceiveKg(db,supplier,product,{kg='2.000',freight='10.00'}={}){
  const buy=purchases.createPurchaseOrder(db,{supplierId:supplier.id,ordered_at:'2026-11-19',status:'placed',items:[{productId:product.id,unit:'kg',weight_kg:kg}]});
  const after=purchases.createReceipt(db,buy.id,{received_at:'2026-11-20',freight_actual:freight,items:[{purchaseItemId:buy.items[0].id,weight_kg:kg}]});
  return {buy,after};
}

test('Etapa 6: recebimento gera estoque com frete e custo médio, sem registrar duas vezes',()=>{
  const {db}=openDatabase({filename:':memory:'});
  try{
    const {supplier,product}=seed(db);
    const {after}=createReceiveKg(db,supplier,product);
    assert.equal(after.status,'received');
    let [kg]=inventory.listInventory(db).filter(x=>x.product_id===product.id&&x.unit==='kg');
    assert.equal(kg.quantity,2000);
    assert.equal(kg.total_cost_cents,9000); // R$ 80 mercadoria + R$ 10 frete
    assert.equal(kg.average_cost_cents_per_unit,4500);
    assert.equal(kg.low_stock,true);
    const movements=inventory.listMovements(db,{productId:product.id});
    assert.equal(movements.length,1);
    assert.equal(movements[0].movement_type,'purchase_entry');
    assert.equal(inventory.syncPreviousReceipts(db),0);
    kg=inventory.listInventory(db).find(x=>x.product_id===product.id&&x.unit==='kg');
    assert.equal(kg.quantity,2000);
    assert.equal(databaseDiagnostics(db).integrity,'ok');
  }finally{db.close();}
});

test('Etapa 6: ajustes respeitam saldos, saídas por custo médio e não aceitam saldo negativo',()=>{
  const {db}=openDatabase({filename:':memory:'});
  try{
    const {product}=seed(db);
    inventory.createAdjustment(db,{productId:product.id,unit:'piece',kind:'opening',quantity:10,unit_cost:'20.00',reason:'Contagem inicial'});
    inventory.createAdjustment(db,{productId:product.id,unit:'piece',kind:'adjustment_in',quantity:10,unit_cost:'30.00',reason:'Nova mercadoria'});
    let balance=inventory.listInventory(db).find(x=>x.product_id===product.id&&x.unit==='piece');
    assert.equal(balance.quantity,20);
    assert.equal(balance.total_cost_cents,50000);
    assert.equal(balance.average_cost_cents_per_unit,2500);
    inventory.createAdjustment(db,{productId:product.id,unit:'piece',kind:'loss',quantity:4,reason:'Perda por validade'});
    balance=inventory.listInventory(db).find(x=>x.product_id===product.id&&x.unit==='piece');
    assert.equal(balance.quantity,16);
    assert.equal(balance.total_cost_cents,40000);
    assert.throws(()=>inventory.createAdjustment(db,{productId:product.id,unit:'piece',kind:'adjustment_out',quantity:17,reason:'Saída inválida'}),/insuficiente/);
    assert.equal(inventory.listMovements(db,{productId:product.id}).length,3);
  }finally{db.close();}
});

test('Etapa 6: pedidos reservados reduzem livre mas não removem estoque físico',()=>{
  const {db}=openDatabase({filename:':memory:'});
  try{
    const {product}=seed(db);
    const customer=catalog.createCustomer(db,{name:'Cliente reserva etapa 6'});
    inventory.createAdjustment(db,{productId:product.id,unit:'piece',kind:'opening',quantity:10,unit_cost:'20.00',reason:'Contagem inicial'});
    const order=orders.createOrder(db,{customerId:customer.id,items:[{productId:product.id,unit:'piece',quantity_pieces:6}]});
    orders.changeOrderStatus(db,order.id,'confirmed');
    let balance=inventory.listInventory(db).find(x=>x.product_id===product.id&&x.unit==='piece');
    assert.equal(balance.quantity,10);
    assert.equal(balance.reserved,6);
    assert.equal(balance.free_quantity,4);
    orders.changeOrderStatus(db,order.id,'cancelled');
    balance=inventory.listInventory(db).find(x=>x.product_id===product.id&&x.unit==='piece');
    assert.equal(balance.reserved,0);
    assert.equal(balance.free_quantity,10);
  }finally{db.close();}
});

test('Etapa 6: recebimento anterior ainda não contabilizado entra no estoque ao reabrir',()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'de-minas-stage6-'));
  const filename=path.join(directory,'import.sqlite');
  try{
    const first=openDatabase({filename});
    const {supplier,product}=seed(first.db);
    const {after}=createReceiveKg(first.db,supplier,product);
    assert.equal(after.status,'received');
    // Simula dados de recebimento pré-implantação da Etapa 6.
    first.db.prepare('DELETE FROM inventory_movements').run();
    first.db.prepare('DELETE FROM inventory_balances').run();
    first.db.close();
    const second=openDatabase({filename});
    try{
      const row=inventory.listInventory(second.db).find(x=>x.product_id===product.id&&x.unit==='kg');
      assert.equal(row.quantity,2000);
      assert.equal(row.total_cost_cents,9000);
      assert.equal(inventory.listMovements(second.db,{productId:product.id}).length,1);
      assert.equal(inventory.syncPreviousReceipts(second.db),0);
      assert.equal(databaseDiagnostics(second.db).foreignKeys,'ok');
    }finally{second.db.close();}
  }finally{fs.rmSync(directory,{recursive:true,force:true});}
});

test('Etapa 6: proíbe cancelar compra que teve recebimento físico',()=>{
  const {db}=openDatabase({filename:':memory:'});
  try{
    const {supplier,product}=seed(db);
    const {buy}=createReceiveKg(db,supplier,product);
    assert.throws(()=>purchases.updatePurchaseStatus(db,buy.id,'cancelled'),/recebimentos/);
  }finally{db.close();}
});

test('Etapa 6: pesagens individuais reais e por lote não duplicam o saldo em kg',()=>{
  const {db}=openDatabase({filename:':memory:'});
  try{
    const {supplier,product}=seed(db);
    const buy=purchases.createPurchaseOrder(db,{supplierId:supplier.id,ordered_at:'2026-11-19',status:'placed',items:[{productId:product.id,unit:'kg',weight_kg:'1.000'}]});
    purchases.createReceipt(db,buy.id,{received_at:'2026-11-20',weighing_method:'individual',items:[{purchaseItemId:buy.items[0].id,weight_kg:'1.000',piece_weights_kg:'0.480;0.520'}]});
    const weights=inventory.listWeights(db,{productId:product.id});
    assert.equal(weights.length,2);
    assert.equal(weights.reduce((sum,w)=>sum+w.weight_grams,0),1000);
    const kg=inventory.listInventory(db).find(row=>row.product_id===product.id&&row.unit==='kg');
    assert.equal(kg.quantity,1000);
    const pieces=inventory.listInventory(db).find(row=>row.product_id===product.id&&row.unit==='piece');
    assert.equal(pieces.quantity,0);
  }finally{db.close();}
});

test('Etapa 6: soma de pesagens individuais diferente do peso do recebimento é recusada',()=>{
  const {db}=openDatabase({filename:':memory:'});
  try{
    const {supplier,product}=seed(db);
    const buy=purchases.createPurchaseOrder(db,{supplierId:supplier.id,ordered_at:'2026-11-19',status:'placed',items:[{productId:product.id,unit:'kg',weight_kg:'1.000'}]});
    assert.throws(()=>purchases.createReceipt(db,buy.id,{received_at:'2026-11-20',weighing_method:'individual',items:[{purchaseItemId:buy.items[0].id,weight_kg:'1.000',piece_weights_kg:'0.400;0.500'}]}),/soma dos pesos/);
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM purchase_receipts').get().total,0);
  }finally{db.close();}
});

test('Etapa 6: migração 006 preserva clientes, pedidos e compras do banco da Etapa 5',()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'de-minas-upgrade6-'));
  const filename=path.join(directory,'upgrade.sqlite');
  try{
    const first=openDatabase({filename});
    const customer=catalog.createCustomer(first.db,{name:'Cliente real preservado'});
    const {supplier,product}=seed(first.db);
    const order=orders.createOrder(first.db,{customerId:customer.id,items:[{productId:product.id,unit:'kg',weight_kg:'1.000'}]});
    const buy=purchases.createPurchaseOrder(first.db,{supplierId:supplier.id,items:[{productId:product.id,unit:'kg',weight_kg:'2.000'}]});
    // Simula a estrutura de um banco anterior à instalação da migração 006.
    first.db.exec(`DROP TABLE inventory_piece_weights; DROP TABLE inventory_movements; DROP TABLE inventory_balances; DELETE FROM schema_migrations WHERE version='006';`);
    first.db.close();
    const second=openDatabase({filename});
    try{
      const diag=databaseDiagnostics(second.db);
      assert.equal(diag.migrationsApplied,12);
      assert.equal(diag.integrity,'ok');
      assert.equal(diag.foreignKeys,'ok');
      assert.equal(second.db.prepare('SELECT name FROM customers WHERE id=?').get(customer.id).name,'Cliente real preservado');
      assert.equal(orders.getOrder(second.db,order.id).items.length,1);
      assert.equal(purchases.getPurchaseOrder(second.db,buy.id).items.length,1);
    }finally{second.db.close();}
  }finally{fs.rmSync(directory,{recursive:true,force:true});}
});
