const test = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase } = require('../backend/database');
const { createApp } = require('../backend/app');

test('API de saúde e resumo do dashboard respondem com o estado real do SQLite', async (t) => {
  const { db } = openDatabase({ filename: ':memory:' });
  const app = createApp({ db });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    db.close();
  });

  const healthResponse = await fetch(`${baseUrl}/api/health`);
  const health = await healthResponse.json();
  assert.equal(healthResponse.status, 200);
  assert.equal(health.status, 'online');
  assert.equal(health.stage, 9);
  assert.equal(health.database, 'connected');
  assert.equal(health.diagnostics.integrity, 'ok');

  const summaryResponse = await fetch(`${baseUrl}/api/dashboard/summary`);
  const summaryEnvelope = await summaryResponse.json();
  assert.equal(summaryResponse.status, 200);
  assert.equal(summaryEnvelope.data.database.status, 'connected');
  assert.equal(summaryEnvelope.data.indicators.revenueCents, 0);

  const reportResponse = await fetch(`${baseUrl}/api/reports/overview?from=2026-11-01&to=2026-11-30`);
  const reportEnvelope = await reportResponse.json();
  assert.equal(reportResponse.status, 200);
  assert.equal(reportEnvelope.success, true);
  assert.equal(reportEnvelope.data.summary.revenue_cents, 0);

  const exportResponse = await fetch(`${baseUrl}/api/reports/export/sales.csv?from=2026-11-01&to=2026-11-30`);
  assert.equal(exportResponse.status, 200);
  assert.match(exportResponse.headers.get('content-type'), /text\/csv/);
  assert.match(await exportResponse.text(), /Venda/);

  const missingResponse = await fetch(`${baseUrl}/api/rota-inexistente`);
  assert.equal(missingResponse.status, 404);
});

test('API Etapa 4: pedidos, confirmação, histórico por cliente e consolidação', async (t) => {
  const { db } = openDatabase({ filename: ':memory:' });
  const catalog = require('../backend/services/catalog.service');
  const customer = catalog.createCustomer(db, { name: 'Cliente API Etapa 4' });
  const product = catalog.createProduct(db, { name: 'Produto API Etapa 4', sale_mode: 'kg', sale_unit: 'kg', cost_basis: 'kg', sale_price_kg: '60.00' });
  const app = createApp({ db });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    db.close();
  });

  const createdResponse = await fetch(`${baseUrl}/api/orders`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ customerId: customer.id, ordered_at: '2026-11-19', items: [{ productId: product.id, unit: 'kg', weight_kg: '2.500' }] })
  });
  const created = await createdResponse.json();
  assert.equal(createdResponse.status, 201);
  assert.equal(created.data.status, 'draft');

  const customerOrders = await fetch(`${baseUrl}/api/customers/${customer.id}/orders`).then((r) => r.json());
  assert.equal(customerOrders.data.length, 1);

  const confirmedResponse = await fetch(`${baseUrl}/api/orders/${created.data.id}/status`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'confirmed' })
  });
  const confirmed = await confirmedResponse.json();
  assert.equal(confirmed.data.status, 'confirmed');
  assert.equal(confirmed.data.reservations.length, 1);

  const consolidation = await fetch(`${baseUrl}/api/consolidation`).then((r) => r.json());
  assert.equal(consolidation.data.length, 1);
  assert.equal(consolidation.data[0].demand, 2500);
});


test('API Etapa 5: compras, texto do pedido e recebimento parcial', async (t) => {
  const { db } = openDatabase({ filename: ':memory:' });
  const catalog = require('../backend/services/catalog.service');
  const supplier = catalog.createSupplier(db, { name: 'Fornecedor API Etapa 5' });
  const product = catalog.createProduct(db, { name: 'Produto API Etapa 5', sale_mode: 'both', sale_unit: 'kg', cost_basis: 'kg', default_weight_kg: '0.500' });
  catalog.addProductToSupplier(db, supplier.id, { productId: product.id, supplier_product_code: 'API-01', supplier_cost: '40.00', supplier_cost_unit: 'kg' });
  const app = createApp({ db });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    db.close();
  });

  const createdResponse = await fetch(`${baseUrl}/api/purchases`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ supplierId: supplier.id, ordered_at: '2026-11-19', items: [{ productId: product.id, unit: 'kg', weight_kg: '2.000' }] })
  });
  const created = await createdResponse.json();
  assert.equal(createdResponse.status, 201);
  assert.equal(created.data.items.length, 1);

  const shareText = await fetch(`${baseUrl}/api/purchases/${created.data.id}/share-text`).then((r) => r.json());
  assert.match(shareText.data.text, /Produto API Etapa 5/);

  const receiptResponse = await fetch(`${baseUrl}/api/purchases/${created.data.id}/receipts`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ received_at: '2026-11-20', items: [{ purchaseItemId: created.data.items[0].id, weight_kg: '1.000' }] })
  });
  const receipt = await receiptResponse.json();
  assert.equal(receiptResponse.status, 201);
  assert.equal(receipt.data.status, 'partially_received');
});

test('API Etapa 6: estoque, ajustes, documentos e PDF do pedido', async (t) => {
  const { db } = openDatabase({filename:':memory:'});
  const catalog=require('../backend/services/catalog.service');
  const customer=catalog.createCustomer(db,{name:'Cliente API PDF'});
  const product=catalog.createProduct(db,{name:'Queijo API Estoque',sale_mode:'both',sale_unit:'piece',cost_basis:'piece',sale_price_piece:'20.00',default_weight_kg:'0.500'});
  const app=createApp({db});
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  t.after(async()=>{await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));db.close();});
  const orderResponse=await fetch(`${base}/api/orders`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({customerId:customer.id,items:[{productId:product.id,unit:'piece',quantity_pieces:2}]})});
  const order=(await orderResponse.json()).data;
  assert.equal(orderResponse.status,201);
  const text=await fetch(`${base}/api/orders/${order.id}/share-text`).then(r=>r.json());
  assert.match(text.data.text,/Cliente API PDF/);
  const pdf=await fetch(`${base}/api/orders/${order.id}/document.pdf`);
  assert.equal(pdf.status,200);
  assert.match(pdf.headers.get('content-type'),/application\/pdf/);
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,8).toString('ascii'),'%PDF-1.4');
  const adjustment=await fetch(`${base}/api/inventory/adjustments`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({productId:product.id,unit:'piece',kind:'opening',quantity:5,unit_cost:'12.00',reason:'Saldo inicial teste'})});
  assert.equal(adjustment.status,201);
  const inv=(await fetch(`${base}/api/inventory`).then(r=>r.json())).data;
  assert.equal(inv.find(x=>x.product_id===product.id&&x.unit==='piece').quantity,5);
});

test('API Etapa 7: entrega parcial gera venda, baixa física e conta a receber apenas na confirmação', async (t) => {
  const { db } = openDatabase({ filename: ':memory:' });
  const catalog = require('../backend/services/catalog.service');
  const purchases = require('../backend/services/purchases.service');
  const orders = require('../backend/services/orders.service');
  const supplier=catalog.createSupplier(db,{name:'Fornecedor API Entregas'});
  const customer=catalog.createCustomer(db,{name:'Cliente API Entregas'});
  const product=catalog.createProduct(db,{name:'Queijo entrega API',sale_mode:'piece',sale_unit:'piece',sale_price_piece:'45.00'});
  catalog.addProductToSupplier(db,supplier.id,{productId:product.id,supplier_cost:'20.00',supplier_cost_unit:'piece'});
  const buy=purchases.createPurchaseOrder(db,{supplierId:supplier.id,items:[{productId:product.id,unit:'piece',quantity_pieces:5}]});
  purchases.createReceipt(db,buy.id,{items:[{purchaseItemId:buy.items[0].id,quantity_pieces:5}]});
  const order=orders.createOrder(db,{customerId:customer.id,items:[{productId:product.id,unit:'piece',quantity_pieces:3}]});
  orders.changeOrderStatus(db,order.id,'confirmed');
  const app=createApp({db});
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  t.after(async()=>{await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()));db.close();});
  const createdResponse=await fetch(`${base}/api/deliveries`,{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({orderId:order.id,items:[{orderItemId:order.items[0].id,quantity:2,unit_price:'46.00'}]})
  });
  assert.equal(createdResponse.status,201);
  const created=(await createdResponse.json()).data;
  assert.equal(created.status,'draft');
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM sales').get().c,0);
  const response=await fetch(`${base}/api/deliveries/${created.id}/confirm`,{
    method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({delivered_at:'2026-11-22'})
  });
  assert.equal(response.status,200);
  const confirmed=(await response.json()).data;
  assert.equal(confirmed.sale.total_cents,9200);
  assert.equal(db.prepare('SELECT quantity FROM inventory_balances WHERE product_id=? AND unit=?').get(product.id,'piece').quantity,3);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM receivables').get().c,1);
  const repeat=await fetch(`${base}/api/deliveries/${created.id}/confirm`,{
    method:'PATCH',headers:{'Content-Type':'application/json'},body:'{}'
  });
  assert.equal(repeat.status,409);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM sales').get().c,1);
});
