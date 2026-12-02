'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { openDatabase, createDatabaseAdapter, databaseDiagnostics } = require('../backend/database');
const { runMigrations } = require('../backend/database/migrate');
const catalog = require('../backend/services/catalog.service');
const orders = require('../backend/services/orders.service');
const records = require('../backend/services/record-management.service');

test('Etapa 9.2: pedidos preservam previsão de entrega e registram data de cadastro automaticamente', () => {
  const { db } = openDatabase({ filename: ':memory:' });
  try {
    const customer = catalog.createCustomer(db, { name: 'Cliente data 9.2' });
    const product = catalog.createProduct(db, { name: 'Queijo data 9.2', sale_mode: 'both', sale_unit: 'piece', sale_price_piece: '30.00' });
    const order = orders.createOrder(db, {
      customerId: customer.id,
      expected_delivery_date: '2026-12-09',
      items: [{ productId: product.id, unit: 'piece', quantity_pieces: 2 }]
    });
    assert.equal(order.expected_delivery_date, '2026-12-09');
    assert.equal(order.ordered_at, '2026-12-09', 'ordered_at permanece como espelho legado da previsão');
    assert.ok(order.created_at, 'created_at deve ser preenchido automaticamente');
    const listed = orders.listOrders(db, { status: 'all' })[0];
    assert.equal(listed.expected_delivery_date, '2026-12-09');
    assert.ok(listed.created_at);
  } finally { db.close(); }
});

test('Etapa 9.2: migração preserva ordered_at dos pedidos antigos como previsão de entrega', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'de-minas-stage92-migration-'));
  const migrationDirectory = path.join(directory, 'migrations');
  const filename = path.join(directory, 'legacy.sqlite');
  fs.mkdirSync(migrationDirectory, { recursive: true });
  const sourceMigrations = path.resolve(__dirname, '../backend/database/migrations');
  for (const file of fs.readdirSync(sourceMigrations).filter(name => /^00[1-9]_.*\.sql$|^010_.*\.sql$/.test(name))) {
    fs.copyFileSync(path.join(sourceMigrations, file), path.join(migrationDirectory, file));
  }
  const native = new DatabaseSync(filename);
  const db = createDatabaseAdapter(native);
  try {
    db.pragma('foreign_keys = ON');
    runMigrations(db, migrationDirectory);
    const customer = db.prepare('INSERT INTO customers(name) VALUES (?)').run('Cliente legado');
    db.prepare(`INSERT INTO customer_orders(order_number,customer_id,ordered_at,status)
      VALUES('PED-202612-0001',?,'2026-12-09','draft')`).run(Number(customer.lastInsertRowid));
  } finally { db.close(); }
  const migrated = openDatabase({ filename });
  try {
    const row = migrated.db.prepare('SELECT ordered_at,expected_delivery_date FROM customer_orders WHERE order_number=?').get('PED-202612-0001');
    assert.equal(row.ordered_at, '2026-12-09');
    assert.equal(row.expected_delivery_date, '2026-12-09');
    assert.equal(databaseDiagnostics(migrated.db).integrity, 'ok');
    assert.equal(databaseDiagnostics(migrated.db).migrationsApplied, 12);
  } finally {
    migrated.db.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('Etapa 9.2: pedido pode usar peças mesmo quando produto tem venda padrão somente por kg', () => {
  const { db } = openDatabase({ filename: ':memory:' });
  try {
    const customer = catalog.createCustomer(db, { name: 'Cliente unidade livre' });
    const product = catalog.createProduct(db, {
      name: 'Queijo padrão kg', sale_mode: 'kg', sale_unit: 'kg', default_weight_kg: '0.500', sale_price_kg: '60.00'
    });
    const order = orders.createOrder(db, {
      customerId: customer.id,
      expected_delivery_date: '2026-12-09',
      items: [{ productId: product.id, unit: 'piece', quantity_pieces: 3 }]
    });
    assert.equal(order.items[0].unit, 'piece');
    assert.equal(order.items[0].quantity_pieces, 3);
    assert.equal(order.items[0].quoted_unit_price_cents, 3000, 'R$ 60/kg × 0,500 kg deve sugerir R$ 30/peça');
    assert.equal(order.estimated_total_cents, 9000);
  } finally { db.close(); }
});

test('Etapa 9.2: consolidação mensal usa previsão de entrega, separa peças e kg e soma faturamento por preço congelado', () => {
  const { db } = openDatabase({ filename: ':memory:' });
  try {
    const customerA = catalog.createCustomer(db, { name: 'Cliente A' });
    const customerB = catalog.createCustomer(db, { name: 'Cliente B' });
    const customerC = catalog.createCustomer(db, { name: 'Cliente C' });
    const supplier = catalog.createSupplier(db, { name: 'Fornecedor Mensal' });
    const product = catalog.createProduct(db, {
      name: 'Queijo mensal', code: 'MENS-01', sale_mode: 'kg', sale_unit: 'kg', default_weight_kg: '0.500', sale_price_kg: '60.00'
    });
    catalog.addProductToSupplier(db, supplier.id, { productId: product.id, supplier_cost: '30.00', supplier_cost_unit: 'kg', is_preferred: true });

    const pieceOrder = orders.createOrder(db, { customerId: customerA.id, expected_delivery_date: '2026-12-09', items: [{ productId: product.id, unit: 'piece', quantity_pieces: 3 }] });
    const kgOrder = orders.createOrder(db, { customerId: customerB.id, expected_delivery_date: '2026-12-15', items: [{ productId: product.id, unit: 'kg', weight_kg: '2.000' }] });
    orders.createOrder(db, { customerId: customerC.id, expected_delivery_date: '2027-01-05', items: [{ productId: product.id, unit: 'piece', quantity_pieces: 9 }] });
    const cancelled = orders.createOrder(db, { customerId: customerC.id, expected_delivery_date: '2026-12-20', items: [{ productId: product.id, unit: 'piece', quantity_pieces: 4 }] });
    orders.changeOrderStatus(db, cancelled.id, 'cancelled');

    const report = orders.getMonthlyConsolidation(db, { month: '12', year: '2026' });
    assert.equal(report.summary.order_count, 2);
    assert.equal(report.summary.customer_count, 2);
    assert.equal(report.summary.requested_pieces, 3);
    assert.equal(report.summary.requested_weight_grams, 2000);
    assert.equal(report.summary.estimated_weight_from_pieces_grams, 1500);
    assert.equal(report.summary.estimated_pieces_from_weight, 4);
    assert.equal(report.summary.estimated_revenue_cents, 21000);
    assert.equal(report.suppliers.length, 1);
    assert.equal(report.suppliers[0].supplier_id, supplier.id);
    assert.equal(report.suppliers[0].items.length, 2);
    assert.equal(report.suppliers[0].estimated_revenue_cents, 21000);

    const document = orders.buildMonthlySupplierDocument(db, supplier.id, { month: '12', year: '2026' });
    assert.match(document.text, /Fornecedor Mensal/);
    assert.match(document.text, /Quantidade a solicitar/);
    assert.match(document.filename_base, /^2026-12_Fornecedor-Mensal_/);
    assert.equal(databaseDiagnostics(db).foreignKeys, 'ok');
    assert.ok(pieceOrder.id < kgOrder.id);
  } finally { db.close(); }
});

test('Etapa 9.2: pedido cancelado pode ser excluído logicamente e some da listagem operacional', () => {
  const { db } = openDatabase({ filename: ':memory:' });
  try {
    const customer = catalog.createCustomer(db, { name: 'Cliente cancelado' });
    const product = catalog.createProduct(db, { name: 'Produto cancelado', sale_mode: 'piece', sale_unit: 'piece', sale_price_piece: '10.00' });
    const order = orders.createOrder(db, { customerId: customer.id, expected_delivery_date: '2026-12-09', items: [{ productId: product.id, unit: 'piece', quantity_pieces: 1 }] });
    orders.changeOrderStatus(db, order.id, 'cancelled');
    const visible = records.listRecords(db, { type: 'order' });
    assert.ok(visible.some(row => row.id === order.id && row.can_void));
    records.voidRecord(db, 'order', order.id, { reason: 'Pedido cancelado em duplicidade' });
    assert.equal(orders.listOrders(db, { status: 'all' }).some(row => row.id === order.id), false);
    assert.equal(records.listRecords(db, { type: 'order' }).some(row => row.id === order.id), false);
    assert.equal(orders.getOrder(db, order.id).status, 'cancelled', 'registro histórico permanece no banco');
    assert.equal(db.prepare("SELECT COUNT(*) AS total FROM record_voids WHERE entity_type='order' AND entity_id=?").get(order.id).total, 1);
  } finally { db.close(); }
});
