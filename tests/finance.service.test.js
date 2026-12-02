'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase, databaseDiagnostics } = require('../backend/database');
const catalog = require('../backend/services/catalog.service');
const purchases = require('../backend/services/purchases.service');
const orders = require('../backend/services/orders.service');
const deliveries = require('../backend/services/deliveries.service');
const finance = require('../backend/services/finance.service');

function fixture() {
  const { db } = openDatabase({ filename: ':memory:' });
  const customer = catalog.createCustomer(db, { name: 'Cliente Financeiro' });
  const supplier = catalog.createSupplier(db, { name: 'Fornecedor Financeiro' });
  const product = catalog.createProduct(db, { name: 'Queijo Financeiro', sale_mode: 'piece', sale_unit: 'piece', sale_price_piece: '50.00', cost_basis: 'piece' });
  catalog.addProductToSupplier(db, supplier.id, { productId: product.id, supplier_cost: '20.00', supplier_cost_unit: 'piece' });
  const purchase = purchases.createPurchaseOrder(db, { supplierId: supplier.id, ordered_at: '2026-11-01', payment_terms: '30 dias', items: [{ productId: product.id, unit: 'piece', quantity_pieces: 10 }] });
  purchases.createReceipt(db, purchase.id, { received_at: '2026-11-02', freight_actual: '20.00', items: [{ purchaseItemId: purchase.items[0].id, quantity_pieces: 10 }] });
  const order = orders.createOrder(db, { customerId: customer.id, ordered_at: '2026-11-03', items: [{ productId: product.id, unit: 'piece', quantity_pieces: 2 }] });
  orders.changeOrderStatus(db, order.id, 'confirmed');
  const draft = deliveries.createDelivery(db, { orderId: order.id, items: [{ orderItemId: order.items[0].id, quantity: 2, unit_price: '50.00' }] });
  const delivery = deliveries.confirmDelivery(db, draft.id, { delivered_at: '2026-11-04' });
  const method = finance.listPaymentMethods(db).find((row) => row.name === 'Pix');
  return { db, customer, supplier, product, purchase, order, delivery, method };
}

test('Etapa 8: recebimentos parciais atualizam saldo, status e fluxo de caixa sem sobrescrever pagamentos', () => {
  const f = fixture();
  try {
    const receivable = finance.listReceivables(f.db)[0];
    assert.equal(receivable.total_cents, 10000);
    finance.updateReceivableDueDate(f.db, receivable.id, { due_date: '2026-11-30' });
    const first = finance.registerCustomerPayment(f.db, { customer_id: f.customer.id, receivable_id: receivable.id, paid_at: '2026-11-10', amount: '30.00', payment_method_id: f.method.id });
    assert.equal(first.amount_cents, 3000);
    assert.equal(finance.listReceivables(f.db)[0].balance_cents, 7000);
    assert.equal(finance.listReceivables(f.db)[0].status, 'partial');
    const second = finance.registerCustomerPayment(f.db, { customer_id: f.customer.id, receivable_id: receivable.id, paid_at: '2026-11-15', amount: '70.00', payment_method_id: f.method.id });
    assert.equal(second.amount_cents, 7000);
    assert.equal(finance.listReceivables(f.db)[0].status, 'paid');
    assert.equal(finance.getReceivablePaymentHistory(f.db, receivable.id).length, 2);
    assert.throws(() => finance.registerCustomerPayment(f.db, { receivable_id: receivable.id, paid_at: '2026-11-16', amount: '1.00' }), /saldo|excede/i);
    const cash = finance.listCashTransactions(f.db, { type: 'inflow' });
    assert.equal(cash.reduce((sum, row) => sum + row.amount_cents, 0), 10000);
  } finally { f.db.close(); }
});

test('Etapa 8: contas a pagar permitem parcelas e pagamentos parciais por fornecedor', () => {
  const f = fixture();
  try {
    const payable = finance.createPayableFromPurchase(f.db, { purchase_order_id: f.purchase.id, first_due_date: '2026-12-01', installments: 2, interval_days: 30 });
    assert.equal(payable.total_cents, f.purchase.total_estimated_cents);
    assert.equal(payable.installments.length, 2);
    const installment = payable.installments[0];
    const payment = finance.registerSupplierPayment(f.db, { installment_id: installment.id, paid_at: '2026-11-20', amount_cents: 1000, payment_method_id: f.method.id });
    assert.equal(payment.amount_cents, 1000);
    const refreshed = finance.getPayable(f.db, payable.id);
    assert.equal(refreshed.installments[0].balance_cents, installment.amount_cents - 1000);
    assert.equal(refreshed.status, 'partial');
    assert.throws(() => finance.createPayableFromPurchase(f.db, { purchase_order_id: f.purchase.id, first_due_date: '2026-12-01' }), /já possui/i);
    const outflow = finance.listCashTransactions(f.db, { type: 'outflow' });
    assert.equal(outflow.reduce((sum, row) => sum + row.amount_cents, 0), 1000);
  } finally { f.db.close(); }
});

test('Etapa 8: despesas pendentes só afetam o caixa quando pagas e preservam competência', () => {
  const f = fixture();
  try {
    const category = finance.listExpenseCategories(f.db).find((row) => row.name === 'Combustível');
    const expense = finance.createExpense(f.db, { expense_category_id: category.id, description: 'Abastecimento', incurred_on: '2026-11-06', competence_date: '2026-11-06', due_date: '2026-11-10', amount: '120.00', status: 'pending' });
    assert.equal(finance.listCashTransactions(f.db, { type: 'outflow' }).length, 0);
    finance.payExpense(f.db, expense.id, { paid_at: '2026-11-09', payment_method_id: f.method.id });
    assert.equal(finance.listCashTransactions(f.db, { type: 'outflow' }).length, 1);
    assert.equal(finance.listExpenses(f.db)[0].status, 'paid');
    assert.throws(() => finance.payExpense(f.db, expense.id, { paid_at: '2026-11-10' }), /pendentes/i);
  } finally { f.db.close(); }
});

test('Etapa 8: viagens vinculam entregas, clientes e rateiam despesas sem duplicar valores', () => {
  const f = fixture();
  try {
    const trip = finance.createTrip(f.db, { destination: 'Natal/RN', started_at: '2026-11-04', delivery_ids: [f.delivery.id] });
    assert.equal(trip.customers.length, 1);
    assert.equal(trip.deliveries.length, 1);
    const category = finance.listExpenseCategories(f.db).find((row) => row.name === 'Combustível');
    const expense = finance.createExpense(f.db, { expense_category_id: category.id, description: 'Combustível da viagem', incurred_on: '2026-11-04', amount: '200.00', status: 'paid', paid_at: '2026-11-04', payment_method_id: f.method.id, trip_id: trip.id });
    const allocated = finance.allocateTripExpense(f.db, trip.id, expense.id, { method: 'equal' });
    assert.equal(allocated.allocations.length, 1);
    assert.equal(allocated.allocations[0].amount_cents, 20000);
    assert.throws(() => finance.allocateTripExpense(f.db, trip.id, expense.id, { method: 'equal' }), /já possui rateio/i);
    assert.equal(finance.listAvailableTripDeliveries(f.db).length, 0);
    const status = finance.updateTripStatus(f.db, trip.id, 'in_progress');
    assert.equal(status.status, 'in_progress');
  } finally { f.db.close(); }
});

test('Etapa 8: resultado econômico separa faturamento, custo da mercadoria, despesas e fluxo de caixa', () => {
  const f = fixture();
  try {
    const category = finance.listExpenseCategories(f.db).find((row) => row.name === 'Alimentação');
    finance.createExpense(f.db, { expense_category_id: category.id, description: 'Almoço', incurred_on: '2026-11-04', competence_date: '2026-11-04', amount: '40.00', status: 'paid', paid_at: '2026-11-04', payment_method_id: f.method.id });
    const summary = finance.getFinancialSummary(f.db, { from: '2026-11-01', to: '2026-11-30' });
    assert.equal(summary.revenue_cents, 10000);
    assert.equal(summary.cogs_cents, 4400); // custo de R$ 40,00 + R$ 4,00 de frete alocado
    assert.equal(summary.gross_profit_cents, 5600);
    assert.equal(summary.operating_expenses_cents, 4000);
    assert.equal(summary.net_result_cents, 1600);
    assert.equal(summary.cash_outflows_cents, 4000);
    const profitability = finance.getProfitabilityByCustomer(f.db, { from: '2026-11-01', to: '2026-11-30' });
    assert.equal(profitability[0].customer_id, f.customer.id);
    assert.equal(profitability[0].gross_profit_cents, 5600);
    assert.equal(databaseDiagnostics(f.db).integrity, 'ok');
    assert.equal(databaseDiagnostics(f.db).foreignKeys, 'ok');
  } finally { f.db.close(); }
});

test('Etapa 8: rateios por peso e valor de vendas usam a base real de cada cliente', () => {
  const f = fixture();
  try {
    f.db.prepare('UPDATE products SET default_weight_grams=500 WHERE id=?').run(f.product.id);
    const customer2 = catalog.createCustomer(f.db, { name: 'Segundo Cliente Financeiro' });
    const order2 = orders.createOrder(f.db, { customerId: customer2.id, ordered_at: '2026-11-03', items: [{ productId: f.product.id, unit: 'piece', quantity_pieces: 3 }] });
    orders.changeOrderStatus(f.db, order2.id, 'confirmed');
    const draft2 = deliveries.createDelivery(f.db, { orderId: order2.id, items: [{ orderItemId: order2.items[0].id, quantity: 3, unit_price: '50.00' }] });
    const delivery2 = deliveries.confirmDelivery(f.db, draft2.id, { delivered_at: '2026-11-05' });
    const trip = finance.createTrip(f.db, { destination: 'Campina Grande/PB', started_at: '2026-11-04', delivery_ids: [f.delivery.id, delivery2.id] });
    const category = finance.listExpenseCategories(f.db).find((row) => row.name === 'Combustível');
    const weightExpense = finance.createExpense(f.db, { expense_category_id: category.id, description: 'Combustível - rateio por peso', incurred_on: '2026-11-05', amount: '100.00', status: 'pending', trip_id: trip.id });
    const byWeight = finance.allocateTripExpense(f.db, trip.id, weightExpense.id, { method: 'by_weight' });
    const weightRows = byWeight.allocations.filter(row => row.expense_id === weightExpense.id).sort((a,b)=>a.customer_id-b.customer_id);
    assert.deepEqual(weightRows.map(row=>row.amount_cents), [4000,6000]);

    const valueExpense = finance.createExpense(f.db, { expense_category_id: category.id, description: 'Pedágio - rateio por vendas', incurred_on: '2026-11-05', amount: '250.00', status: 'pending', trip_id: trip.id });
    const bySales = finance.allocateTripExpense(f.db, trip.id, valueExpense.id, { method: 'by_sales_value' });
    const salesRows = bySales.allocations.filter(row => row.expense_id === valueExpense.id).sort((a,b)=>a.customer_id-b.customer_id);
    assert.deepEqual(salesRows.map(row=>row.amount_cents), [10000,15000]);
  } finally { f.db.close(); }
});

test('Etapa 8: vencimentos antigos aparecem como atrasados sem apagar pagamentos parciais', () => {
  const f = fixture();
  try {
    const receivable = finance.listReceivables(f.db)[0];
    finance.updateReceivableDueDate(f.db, receivable.id, { due_date: '2000-01-01' });
    assert.equal(finance.listReceivables(f.db)[0].status, 'overdue');
    const payable = finance.createPayableFromPurchase(f.db, { purchase_order_id: f.purchase.id, first_due_date: '2000-01-01' });
    assert.equal(finance.getPayable(f.db, payable.id).status, 'overdue');
  } finally { f.db.close(); }
});
