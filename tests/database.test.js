const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDatabase, databaseDiagnostics } = require('../backend/database');
const { runMigrations } = require('../backend/database/migrate');
const { getDashboardSummary } = require('../backend/services/dashboard.service');

test('SQLite inicializa todas as migrações e mantém integridade', () => {
  const { db, migrations } = openDatabase({ filename: ':memory:' });
  try {
    assert.equal(migrations.appliedCount, 12);
    assert.equal(runMigrations(db).appliedNow.length, 0, 'migrações aplicadas não devem ser repetidas');
    assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
    assert.equal(databaseDiagnostics(db).integrity, 'ok');
    assert.equal(databaseDiagnostics(db).foreignKeys, 'ok');

    const tableCount = db.prepare("SELECT COUNT(*) AS total FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").get().total;
    assert.equal(tableCount, 56);
  } finally {
    db.close();
  }
});

test('catálogo por fornecedor impede vínculo duplicado e permite desativação lógica', () => {
  const { db } = openDatabase({ filename: ':memory:' });
  try {
    const supplier = db.prepare('INSERT INTO suppliers(name) VALUES (?)').run('Fornecedor de teste');
    const product = db.prepare('INSERT INTO products(name) VALUES (?)').run('Produto de teste');
    const relation = db.prepare('INSERT INTO product_suppliers(product_id, supplier_id) VALUES (?, ?)').run(product.lastInsertRowid, supplier.lastInsertRowid);

    assert.throws(() => {
      db.prepare('INSERT INTO product_suppliers(product_id, supplier_id) VALUES (?, ?)').run(product.lastInsertRowid, supplier.lastInsertRowid);
    }, /UNIQUE constraint failed/);

    db.prepare('UPDATE product_suppliers SET is_active = 0 WHERE id = ?').run(relation.lastInsertRowid);
    const storedRelation = db.prepare('SELECT is_active FROM product_suppliers WHERE id = ?').get(relation.lastInsertRowid);
    const storedProduct = db.prepare('SELECT is_active FROM products WHERE id = ?').get(product.lastInsertRowid);
    assert.equal(storedRelation.is_active, 0);
    assert.equal(storedProduct.is_active, 1);
  } finally {
    db.close();
  }
});

test('dashboard informa ausência de dados comerciais sem inventar indicadores', () => {
  const { db } = openDatabase({ filename: ':memory:' });
  try {
    const summary = getDashboardSummary(db, new Date('2026-11-11T12:00:00.000Z'));
    assert.equal(summary.dataState, 'sales_available');
    assert.equal(summary.registryCounts.activeCustomers, 0);
    assert.equal(summary.registryCounts.activeSuppliers, 3);
    assert.equal(summary.registryCounts.activeProducts, 1);
    assert.equal(db.prepare("SELECT name FROM products WHERE code='DIVERSOS-AVULSO'").get().name, 'Diversos');
    assert.equal(summary.indicators.revenueCents, 0);
    assert.equal(summary.indicators.inventoryValueCents, 0);
    assert.equal(summary.database.status, 'connected');
  } finally {
    db.close();
  }
});


test('transações fazem rollback quando uma operação falha', () => {
  const { db } = openDatabase({ filename: ':memory:' });
  try {
    db.exec('CREATE TABLE transaction_probe (id INTEGER PRIMARY KEY, label TEXT NOT NULL)');
    const failingOperation = db.transaction(() => {
      db.prepare('INSERT INTO transaction_probe(label) VALUES (?)').run('não deve permanecer');
      throw new Error('falha simulada');
    });

    assert.throws(() => failingOperation(), /falha simulada/);
    const count = db.prepare('SELECT COUNT(*) AS total FROM transaction_probe').get().total;
    assert.equal(count, 0);
    assert.equal(db.isTransaction, false);
  } finally {
    db.close();
  }
});

test('SQLite mantém os dados em arquivo após fechar e reabrir a conexão', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'de-minas-sqlite-'));
  const filename = path.join(directory, 'persistencia.sqlite');

  try {
    const first = openDatabase({ filename });
    first.db.prepare('INSERT INTO customers(name) VALUES (?)').run('Cliente persistente de teste');
    first.db.close();

    const second = openDatabase({ filename });
    try {
      const customer = second.db.prepare('SELECT name FROM customers WHERE name = ?').get('Cliente persistente de teste');
      assert.equal(customer.name, 'Cliente persistente de teste');
      assert.equal(databaseDiagnostics(second.db).integrity, 'ok');
    } finally {
      second.db.close();
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
