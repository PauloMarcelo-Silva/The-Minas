const test = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase, databaseDiagnostics } = require('../backend/database');
const catalog = require('../backend/services/catalog.service');
const orders = require('../backend/services/orders.service');

function seed(db) {
  const customer = catalog.createCustomer(db, { name: 'Cliente de pedidos' });
  const product = catalog.createProduct(db, {
    code: 'PED-001', name: 'Queijo de pedidos', sale_mode: 'both', sale_unit: 'kg', cost_basis: 'kg',
    sale_price_piece: '45.00', sale_price_kg: '62.20'
  });
  return { customer, product };
}

test('Etapa 4: cria pedido com snapshot de produto, preço e histórico inicial', () => {
  const { db } = openDatabase({ filename: ':memory:' });
  try {
    const { customer, product } = seed(db);
    const order = orders.createOrder(db, {
      customerId: customer.id, ordered_at: '2026-11-19', notes: 'Entrega combinar',
      items: [
        { productId: product.id, unit: 'kg', weight_kg: '1.500' },
        { productId: product.id, unit: 'piece', quantity_pieces: 2, unit_price: '45.00' }
      ]
    });
    assert.match(order.order_number, /^PED-202611-\d{4}$/);
    assert.equal(order.status, 'draft');
    assert.equal(order.items.length, 2);
    assert.equal(order.items[0].weight_grams, 1500);
    assert.equal(order.items[0].quoted_unit_price_cents, 6220);
    assert.equal(order.items[1].product_name, 'Queijo de pedidos');
    assert.equal(order.estimated_total_cents, 18330);
    assert.equal(order.status_history.length, 1);
  } finally { db.close(); }
});

test('Etapa 4: edita somente rascunho e confirma com reserva pendente de alocação física', () => {
  const { db } = openDatabase({ filename: ':memory:' });
  try {
    const { customer, product } = seed(db);
    const order = orders.createOrder(db, { customerId: customer.id, items: [{ productId: product.id, unit: 'kg', weight_kg: '2.000' }] });
    const edited = orders.updateOrder(db, order.id, { notes: 'Alterado', items: [{ productId: product.id, unit: 'kg', weight_kg: '2.500' }] });
    assert.equal(edited.items[0].weight_grams, 2500);
    const confirmed = orders.changeOrderStatus(db, order.id, 'confirmed');
    assert.equal(confirmed.status, 'confirmed');
    assert.equal(confirmed.reservations.length, 1);
    assert.equal(confirmed.reservations[0].allocation_status, 'pending_stock');
    assert.equal(confirmed.reservations[0].weight_grams, 2500);
    assert.throws(() => orders.updateOrder(db, order.id, { notes: 'não pode' }), /Somente pedidos em rascunho/);
  } finally { db.close(); }
});

test('Etapa 4: cancelamento libera reservas e preserva histórico', () => {
  const { db } = openDatabase({ filename: ':memory:' });
  try {
    const { customer, product } = seed(db);
    const order = orders.createOrder(db, { customerId: customer.id, items: [{ productId: product.id, unit: 'piece', quantity_pieces: 3 }] });
    orders.changeOrderStatus(db, order.id, 'confirmed');
    const cancelled = orders.changeOrderStatus(db, order.id, 'cancelled', 'Cliente desistiu');
    assert.equal(cancelled.status, 'cancelled');
    assert.equal(cancelled.reservations[0].status, 'released');
    assert.equal(cancelled.status_history.length, 3);
  } finally { db.close(); }
});

test('Etapa 4: consolidação calcula demanda, adicional percentual e compras pendentes', () => {
  const { db } = openDatabase({ filename: ':memory:' });
  try {
    const { customer, product } = seed(db);
    const order = orders.createOrder(db, { customerId: customer.id, items: [{ productId: product.id, unit: 'kg', weight_kg: '10.000' }] });
    orders.changeOrderStatus(db, order.id, 'confirmed');
    orders.upsertReplenishmentSetting(db, product.id, { unit: 'kg', method: 'percentage', percentage: '20' });

    const supplier = catalog.listSuppliers(db)[0];
    const purchase = db.prepare(`INSERT INTO purchase_orders (purchase_number, supplier_id, ordered_at, status)
      VALUES ('COMP-TEST-001', ?, '2026-11-19', 'placed')`).run(supplier.id);
    db.prepare(`INSERT INTO purchase_items (purchase_order_id, product_id, quantity_pieces, weight_grams, unit, unit_cost_cents, subtotal_cents)
      VALUES (?, ?, 0, 2000, 'kg', 5000, 10000)`).run(Number(purchase.lastInsertRowid), product.id);

    const rows = orders.getConsolidation(db);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].demand, 10000);
    assert.equal(rows[0].pending_purchase, 2000);
    assert.equal(rows[0].additional_stock, 2000);
    assert.equal(rows[0].suggested_to_buy, 10000);
    assert.equal(databaseDiagnostics(db).integrity, 'ok');
  } finally { db.close(); }
});

test('Etapa 4: valida unidades e impede pedido para cliente inativo', () => {
  const { db } = openDatabase({ filename: ':memory:' });
  try {
    const { customer, product } = seed(db);
    assert.throws(() => orders.createOrder(db, { customerId: customer.id, items: [{ productId: product.id, unit: 'kg', weight_kg: '0' }] }), /maior que zero/);
    catalog.setCustomerStatus(db, customer.id, false);
    assert.throws(() => orders.createOrder(db, { customerId: customer.id, items: [{ productId: product.id, unit: 'kg', weight_kg: '1.000' }] }), /cliente inativo/);
  } finally { db.close(); }
});

test('Etapa 4: estoque adicional fixo é calculado na mesma unidade da demanda', () => {
  const { db } = openDatabase({ filename: ':memory:' });
  try {
    const customer = catalog.createCustomer(db, { name: 'Cliente estoque fixo' });
    const product = catalog.createProduct(db, { name: 'Produto por peça', sale_mode: 'piece', sale_unit: 'piece' });
    const order = orders.createOrder(db, { customerId: customer.id, items: [{ productId: product.id, unit: 'piece', quantity_pieces: 5 }] });
    orders.changeOrderStatus(db, order.id, 'confirmed');
    orders.upsertReplenishmentSetting(db, product.id, { unit: 'piece', method: 'fixed', fixed_quantity: 3 });
    const [row] = orders.getConsolidation(db);
    assert.equal(row.demand, 5);
    assert.equal(row.additional_stock, 3);
    assert.equal(row.suggested_to_buy, 8);
  } finally { db.close(); }
});
