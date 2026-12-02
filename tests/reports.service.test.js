'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase, databaseDiagnostics } = require('../backend/database');
const catalog = require('../backend/services/catalog.service');
const purchases = require('../backend/services/purchases.service');
const orders = require('../backend/services/orders.service');
const deliveries = require('../backend/services/deliveries.service');
const finance = require('../backend/services/finance.service');
const reports = require('../backend/services/reports.service');

function fixture() {
  const { db } = openDatabase({ filename: ':memory:' });
  const customer = catalog.createCustomer(db, { name: 'Cliente Relatórios' });
  const supplier = catalog.createSupplier(db, { name: 'Fornecedor Relatórios' });
  const product = catalog.createProduct(db, { name: 'Queijo Relatórios', code: 'REL-01', sale_mode: 'piece', sale_unit: 'piece', sale_price_piece: '50.00', cost_basis: 'piece' });
  catalog.addProductToSupplier(db, supplier.id, { productId: product.id, supplier_cost: '20.00', supplier_cost_unit: 'piece' });
  const purchase = purchases.createPurchaseOrder(db, { supplierId: supplier.id, ordered_at: '2026-11-01', items: [{ productId: product.id, unit: 'piece', quantity_pieces: 10 }] });
  purchases.createReceipt(db, purchase.id, { received_at: '2026-11-02', freight_actual: '20.00', items: [{ purchaseItemId: purchase.items[0].id, quantity_pieces: 10 }] });
  const order = orders.createOrder(db, { customerId: customer.id, ordered_at: '2026-11-03', items: [{ productId: product.id, unit: 'piece', quantity_pieces: 2 }] });
  orders.changeOrderStatus(db, order.id, 'confirmed');
  const draft = deliveries.createDelivery(db, { orderId: order.id, items: [{ orderItemId: order.items[0].id, quantity: 2, unit_price: '50.00' }] });
  const delivery = deliveries.confirmDelivery(db, draft.id, { delivered_at: '2026-11-04' });
  const method = finance.listPaymentMethods(db).find(row => row.name === 'Pix');
  const receivable = finance.listReceivables(db)[0];
  finance.registerCustomerPayment(db, { customer_id: customer.id, receivable_id: receivable.id, paid_at: '2026-11-05', amount: '30.00', payment_method_id: method.id });
  const category = finance.listExpenseCategories(db).find(row => row.name === 'Combustível');
  finance.createExpense(db, { expense_category_id: category.id, description: 'Combustível relatório', incurred_on: '2026-11-06', competence_date: '2026-11-06', amount: '10.00', status: 'pending' });
  return { db, customer, supplier, product, purchase, order, delivery };
}

test('Etapa 9: overview reúne indicadores, tendências e análises sem inventar registros', () => {
  const f = fixture();
  try {
    const data = reports.getReportsOverview(f.db, { from: '2026-11-01', to: '2026-11-30' });
    assert.equal(data.summary.revenue_cents, 10000);
    assert.equal(data.summary.operating_expenses_cents, 1000);
    assert.equal(data.top_products[0].product_name, 'Queijo Relatórios');
    assert.equal(data.top_products[0].pieces_sold, 2);
    assert.equal(data.customers[0].customer_name, 'Cliente Relatórios');
    assert.equal(data.suppliers[0].supplier_name, 'Fornecedor Relatórios');
    assert.equal(data.suppliers[0].purchase_count, 1);
    assert.equal(data.expenses_by_category[0].category_name, 'Combustível');
    assert.equal(data.sales.length, 1);
    assert.equal(data.stock.summary.products_with_stock, 1);
    assert.equal(data.trends.length, 30);
    assert.equal(data.trends.find(row => row.period === '2026-11-04').revenue_cents, 10000);
    assert.equal(data.period.granularity, 'day');
    assert.equal(databaseDiagnostics(f.db).integrity, 'ok');
  } finally { f.db.close(); }
});

test('Etapa 9: períodos mensais preenchem meses sem movimento e comparam intervalo anterior', () => {
  const f = fixture();
  try {
    const data = reports.getReportsOverview(f.db, { from: '2026-09-01', to: '2026-11-30' });
    assert.deepEqual(data.trends.map(row => row.period), ['2026-09','2026-10','2026-11']);
    assert.equal(data.trends[0].revenue_cents, 0);
    assert.equal(data.trends[2].revenue_cents, 10000);
    assert.equal(data.period.granularity, 'month');
    assert.equal(data.comparison.previous_to, '2026-08-31');
    assert.equal(data.comparison.previous_from, '2026-06-02');
  } finally { f.db.close(); }
});

test('Etapa 9: valida intervalo e limita exportação a tipos permitidos', () => {
  const f = fixture();
  try {
    assert.throws(() => reports.getReportsOverview(f.db, { from: '2026-12-01', to: '2026-11-01' }), /data inicial/i);
    assert.throws(() => reports.createCsvExport(f.db, 'unknown', { from: '2026-11-01', to: '2026-11-30' }), /tipo de relatório/i);
    const csv = reports.createCsvExport(f.db, 'sales', { from: '2026-11-01', to: '2026-11-30' });
    assert.ok(csv.startsWith('\uFEFF'));
    assert.match(csv, /Venda/);
    assert.match(csv, /Cliente Relatórios/);
    assert.match(csv, /R/); // CSV contém campos do relatório e não HTML.
  } finally { f.db.close(); }
});

test('Etapa 9: evolução do estoque reconstrói o valor por mês usando movimentações', () => {
  const f = fixture();
  try {
    const evolution = reports.getStockEvolution(f.db, '2026-11-01', '2026-11-30');
    assert.equal(evolution.length, 1);
    assert.equal(evolution[0].stock_value_cents, 17600); // custo de entrada com frete, menos custo das 2 peças vendidas
  } finally { f.db.close(); }
});
