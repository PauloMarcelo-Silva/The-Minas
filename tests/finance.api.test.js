'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase, databaseDiagnostics } = require('../backend/database');
const { createApp } = require('../backend/app');
const catalog = require('../backend/services/catalog.service');
const purchases = require('../backend/services/purchases.service');
const orders = require('../backend/services/orders.service');
const deliveries = require('../backend/services/deliveries.service');

test('Etapa 8 API: registra recebimento parcial e mostra caixa, contas e despesas', async (t) => {
  const { db } = openDatabase({ filename: ':memory:' });
  const customer = catalog.createCustomer(db, { name: 'Cliente API Financeiro' });
  const supplier = catalog.createSupplier(db, { name: 'Fornecedor API Financeiro' });
  const product = catalog.createProduct(db, { name: 'Queijo API Financeiro', sale_mode: 'piece', sale_unit: 'piece', sale_price_piece: '30.00' });
  catalog.addProductToSupplier(db, supplier.id, { productId: product.id, supplier_cost: '12.00', supplier_cost_unit: 'piece' });
  const purchase = purchases.createPurchaseOrder(db, { supplierId: supplier.id, ordered_at: '2026-11-01', items: [{ productId: product.id, unit: 'piece', quantity_pieces: 4 }] });
  purchases.createReceipt(db, purchase.id, { received_at: '2026-11-02', items: [{ purchaseItemId: purchase.items[0].id, quantity_pieces: 4 }] });
  const order = orders.createOrder(db, { customerId: customer.id, ordered_at: '2026-11-03', items: [{ productId: product.id, unit: 'piece', quantity_pieces: 2 }] });
  orders.changeOrderStatus(db, order.id, 'confirmed');
  const draft = deliveries.createDelivery(db, { orderId: order.id, items: [{ orderItemId: order.items[0].id, quantity: 2, unit_price: '30.00' }] });
  deliveries.confirmDelivery(db, draft.id, { delivered_at: '2026-11-04' });

  const app = createApp({ db });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve())); db.close(); });

  const health = await fetch(`${base}/api/health`).then(response=>response.json());
  assert.equal(health.stage, 9);
  assert.equal(health.diagnostics.migrationsApplied, 12);

  const receivables = await fetch(`${base}/api/finance/receivables`).then(response=>response.json());
  assert.equal(receivables.success, true);
  assert.equal(receivables.data.length, 1);
  const receivableId = receivables.data[0].id;
  const methods = await fetch(`${base}/api/finance/payment-methods`).then(response=>response.json());
  const pix = methods.data.find(row=>row.name==='Pix');
  const paymentResponse = await fetch(`${base}/api/finance/customer-payments`, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({ customer_id:customer.id, receivable_id:receivableId, paid_at:'2026-11-10', amount:'20.00', payment_method_id:pix.id })
  });
  assert.equal(paymentResponse.status, 201);
  const cash = await fetch(`${base}/api/finance/cashflow?type=inflow`).then(response=>response.json());
  assert.equal(cash.data.length, 1);
  assert.equal(cash.data[0].amount_cents, 2000);

  const category = await fetch(`${base}/api/expense-categories`).then(response=>response.json());
  assert.ok(category.data.some(row=>row.name==='Combustível'));
  const summary = await fetch(`${base}/api/finance/summary?from=2026-11-01&to=2026-11-30`).then(response=>response.json());
  assert.equal(summary.success, true);
  assert.equal(summary.data.revenue_cents, 6000);
  assert.equal(databaseDiagnostics(db).integrity, 'ok');
});
