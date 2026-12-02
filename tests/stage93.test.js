'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {openDatabase,databaseDiagnostics}=require('../backend/database');
const catalog=require('../backend/services/catalog.service');
const manualSales=require('../backend/services/manual-sales.service');
const deliveries=require('../backend/services/deliveries.service');
const orders=require('../backend/services/orders.service');
const purchases=require('../backend/services/purchases.service');
const inventory=require('../backend/services/inventory.service');
const finance=require('../backend/services/finance.service');
const records=require('../backend/services/record-management.service');

function setup(){
  const {db}=openDatabase({filename:':memory:'});
  const customer=catalog.createCustomer(db,{name:'Cliente histórico'});
  const generic=db.prepare("SELECT * FROM products WHERE code='DIVERSOS-AVULSO'").get();
  return {db,customer,generic};
}

test('Etapa 9.3: migração cria Diversos sem controle de estoque com preço padrão editável de R$ 62,20/kg',()=>{
  const f=setup();
  try{
    assert.ok(f.generic);
    assert.equal(f.generic.name,'Diversos');
    assert.equal(f.generic.tracks_inventory,0);
    assert.equal(f.generic.default_sale_price_cents,6220);
    assert.equal(databaseDiagnostics(f.db).migrationsApplied,12);
    assert.equal(databaseDiagnostics(f.db).integrity,'ok');
    assert.equal(databaseDiagnostics(f.db).foreignKeys,'ok');
  }finally{f.db.close();}
});

test('Etapa 9.3: venda histórica em outubro gera faturamento e conta a receber sem compra ou movimentação de estoque',()=>{
  const f=setup();
  try{
    const sale=manualSales.createManualSale(f.db,{
      customer_id:f.customer.id,sold_at:'2026-10-18',
      items:[{product_id:f.generic.id,unit:'kg',quantity:'2.500',unit_price:'62.20',unit_cost:'44.00',description:'Queijos variados Vereda da Serra'}]
    });
    assert.equal(sale.sold_at,'2026-10-18');
    assert.equal(sale.total_cents,15550);
    const detail=deliveries.getSale(f.db,sale.id);
    assert.equal(detail.origin,'manual_sale');
    assert.equal(detail.items[0].cost_snapshot_cents,11000);
    assert.equal(detail.items[0].cost_is_known,1);
    assert.equal(detail.cost_cents,11000);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS total FROM purchase_orders').get().total,0);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS total FROM inventory_movements').get().total,0);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS total FROM inventory_delivery_outflows').get().total,0);
    assert.equal(finance.getFinancialSummary(f.db,{from:'2026-10-01',to:'2026-10-31'}).revenue_cents,15550);
    assert.equal(finance.getFinancialSummary(f.db,{from:'2026-10-01',to:'2026-10-31'}).gross_profit_cents,4550);
    assert.equal(orders.listOrders(f.db,{status:'all'}).length,0,'venda avulsa não aparece como pedido operacional');
    assert.equal(deliveries.listDeliveries(f.db,{status:'all'}).length,0,'venda avulsa não aparece como entrega operacional');
    assert.equal(deliveries.listSales(f.db).length,1);
    assert.equal(inventory.listInventory(f.db).some(row=>row.product_id===f.generic.id),false);
  }finally{f.db.close();}
});

test('Etapa 9.3: venda sem custo informado mantém faturamento, mas bloqueia lucro até o custo ser preenchido',()=>{
  const f=setup();
  try{
    const sale=manualSales.createManualSale(f.db,{customer_id:f.customer.id,sold_at:'2026-10-20',items:[{product_id:f.generic.id,unit:'kg',quantity:'1.000',unit_price:'62.20'}]});
    let summary=finance.getFinancialSummary(f.db,{from:'2026-10-01',to:'2026-10-31'});
    assert.equal(summary.revenue_cents,6220);
    assert.equal(summary.costs_complete,false);
    assert.equal(summary.costs_incomplete_items,1);
    assert.equal(summary.gross_profit_cents,null);
    const item=deliveries.getSale(f.db,sale.id).items[0];
    manualSales.updateManualSaleItemCost(f.db,sale.id,item.id,{unit_cost:'44.00'});
    summary=finance.getFinancialSummary(f.db,{from:'2026-10-01',to:'2026-10-31'});
    assert.equal(summary.costs_complete,true);
    assert.equal(summary.cogs_cents,4400);
    assert.equal(summary.gross_profit_cents,1820);
  }finally{f.db.close();}
});

test('Etapa 9.3: venda avulsa pode ser estornada sem exigir retorno físico ao estoque',()=>{
  const f=setup();
  try{
    const sale=manualSales.createManualSale(f.db,{customer_id:f.customer.id,sold_at:'2026-10-21',items:[{product_id:f.generic.id,unit:'kg',quantity:'1.000',unit_price:'62.20',unit_cost:'44.00'}]});
    const row=records.listRecords(f.db,{type:'delivery'}).find(item=>item.id===sale.delivery_id);
    assert.equal(row.can_void,true);
    assert.equal(row.requires_stock_return,false);
    records.voidRecord(f.db,'delivery',sale.delivery_id,{reason:'Venda histórica de teste registrada incorretamente'});
    assert.equal(deliveries.listSales(f.db).length,0);
    assert.equal(records.listRecords(f.db,{type:'delivery'}).length,0);
    assert.equal(f.db.prepare("SELECT status FROM sales WHERE id=?").get(sale.id).status,'reversed');
    assert.equal(f.db.prepare('SELECT COUNT(*) AS total FROM inventory_movements').get().total,0);
    assert.equal(databaseDiagnostics(f.db).foreignKeys,'ok');
  }finally{f.db.close();}
});

test('Etapa 9.3: compra cancelada pode ser removida logicamente do histórico',()=>{
  const f=setup();
  try{
    const supplier=catalog.createSupplier(f.db,{name:'Fornecedor de teste'});
    const tracked=catalog.createProduct(f.db,{name:'Produto com estoque',sale_mode:'piece',sale_unit:'piece',sale_price_piece:'10.00'});
    catalog.addProductToSupplier(f.db,supplier.id,{productId:tracked.id,supplier_cost:'5.00',supplier_cost_unit:'piece'});
    const purchase=purchases.createPurchaseOrder(f.db,{supplierId:supplier.id,ordered_at:'2026-10-01',items:[{productId:tracked.id,unit:'piece',quantity_pieces:2,unit_cost:'5.00'}]});
    purchases.updatePurchaseStatus(f.db,purchase.id,'cancelled','Compra de teste');
    const row=records.listRecords(f.db,{type:'purchase'}).find(item=>item.id===purchase.id);
    assert.equal(row.is_cancelled,true);
    assert.equal(row.can_void,true);
    records.voidRecord(f.db,'purchase',purchase.id,{reason:'Compra de teste que não será utilizada'});
    assert.equal(records.listRecords(f.db,{type:'purchase'}).some(item=>item.id===purchase.id),false);
    assert.equal(f.db.prepare("SELECT status FROM purchase_orders WHERE id=?").get(purchase.id).status,'cancelled');
  }finally{f.db.close();}
});

test('Etapa 9.3: entrega cancelada pode ser removida logicamente do histórico',()=>{
  const f=setup();
  try{
    const product=catalog.createProduct(f.db,{name:'Produto entrega teste',sale_mode:'piece',sale_unit:'piece',sale_price_piece:'10.00'});
    const order=orders.createOrder(f.db,{customerId:f.customer.id,expected_delivery_date:'2026-10-10',items:[{productId:product.id,unit:'piece',quantity_pieces:1}]});
    orders.changeOrderStatus(f.db,order.id,'confirmed');
    const delivery=deliveries.createDelivery(f.db,{orderId:order.id,scheduled_at:'2026-10-10',items:[{orderItemId:order.items[0].id,quantity:1,unit_price:'10.00'}]});
    deliveries.cancelDelivery(f.db,delivery.id);
    const row=records.listRecords(f.db,{type:'delivery'}).find(item=>item.id===delivery.id);
    assert.equal(row.is_cancelled,true);
    assert.equal(row.can_void,true);
    records.voidRecord(f.db,'delivery',delivery.id,{reason:'Entrega de teste cancelada'});
    assert.equal(records.listRecords(f.db,{type:'delivery'}).some(item=>item.id===delivery.id),false);
  }finally{f.db.close();}
});

test('Etapa 9.3: Diversos não pode ser vinculado a fornecedor, comprado ou incluído em pedido operacional',()=>{
  const f=setup();
  try{
    const supplier=catalog.createSupplier(f.db,{name:'Fornecedor sem estoque'});
    assert.throws(()=>catalog.addProductToSupplier(f.db,supplier.id,{productId:f.generic.id}),/não podem ser vinculados/);
    assert.throws(()=>purchases.createPurchaseOrder(f.db,{supplierId:supplier.id,ordered_at:'2026-10-01',items:[{productId:f.generic.id,unit:'kg',weight_grams:1000,unit_cost:'10.00'}]}),/não controla estoque/);
    assert.throws(()=>orders.createOrder(f.db,{customerId:f.customer.id,expected_delivery_date:'2026-10-01',items:[{productId:f.generic.id,unit:'kg',weight_grams:1000}]}),/Venda avulsa/);
  }finally{f.db.close();}
});

test('Etapa 9.3: impede transformar produto com vínculo/histórico em produto sem controle de estoque',()=>{
  const f=setup();
  try{
    const supplier=catalog.createSupplier(f.db,{name:'Fornecedor de produto controlado'});
    const product=catalog.createProduct(f.db,{name:'Produto que controla estoque',sale_mode:'piece',sale_unit:'piece',sale_price_piece:'10.00'});
    catalog.addProductToSupplier(f.db,supplier.id,{productId:product.id,supplier_cost:'5.00',supplier_cost_unit:'piece'});
    assert.throws(()=>catalog.updateProduct(f.db,product.id,{name:'Produto que controla estoque',sale_mode:'piece',sale_unit:'piece',sale_price_piece:'10.00',tracks_inventory:0}),/Não é possível desativar o controle de estoque/);
  }finally{f.db.close();}
});
