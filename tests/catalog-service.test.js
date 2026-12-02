const test = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase, databaseDiagnostics } = require('../backend/database');
const catalog = require('../backend/services/catalog.service');

test('cadastros: clientes, fornecedores e produtos são persistidos com auditoria', () => {
  const { db } = openDatabase({ filename: ':memory:' });
  try {
    const customer = catalog.createCustomer(db, { name: 'Cliente de teste', city: 'João Pessoa', state: 'pb' });
    assert.equal(customer.name, 'Cliente de teste');
    assert.equal(customer.state, 'PB');
    const editedCustomer = catalog.updateCustomer(db, customer.id, { name: 'Cliente atualizado', city: 'Cabedelo', state: 'PB' });
    assert.equal(editedCustomer.name, 'Cliente atualizado');
    catalog.setCustomerStatus(db, customer.id, false);
    assert.equal(catalog.listCustomers(db, { status: 'active' }).some((row) => row.id === customer.id), false);
    catalog.setCustomerStatus(db, customer.id, true);
    assert.equal(catalog.getAuditHistory(db, 'customer', customer.id).length, 4);

    const supplier = catalog.createSupplier(db, { name: 'Fornecedor adicional', email: 'contato@example.com' });
    assert.equal(supplier.name, 'Fornecedor adicional');
    assert.throws(() => catalog.createSupplier(db, { name: 'fornecedor adicional' }), /Já existe um fornecedor/);

    const product = catalog.createProduct(db, {
      code: 'TEST-001', name: 'Queijo de teste', sale_mode: 'both', sale_unit: 'piece', cost_basis: 'kg',
      default_weight_kg: '1.250', standard_cost: '28.50', sale_price_piece: '45.00', sale_price_kg: '62.20',
      minimum_stock_pieces: '2', minimum_stock_kg: '1.500'
    });
    assert.equal(product.default_weight_grams, 1250);
    const details = catalog.getProduct(db, product.id);
    assert.equal(details.current_prices.piece, 4500);
    assert.equal(details.current_prices.kg, 6220);

    catalog.addProductToSupplier(db, supplier.id, { productId: product.id, is_preferred: true });
    assert.equal(catalog.listSupplierProducts(db, supplier.id).length, 1);
    catalog.setSupplierProductStatus(db, supplier.id, product.id, false);
    assert.equal(catalog.listSupplierProducts(db, supplier.id).length, 0);
    assert.equal(catalog.getProduct(db, product.id).is_active, 1);
    catalog.setSupplierProductStatus(db, supplier.id, product.id, true);

    catalog.updateProduct(db, product.id, {
      code: 'TEST-001', name: 'Queijo de teste', sale_mode: 'both', sale_unit: 'piece', cost_basis: 'kg',
      default_weight_kg: '1.250', standard_cost: '29.00', sale_price_piece: '47.00', sale_price_kg: '64.00',
      minimum_stock_pieces: '2', minimum_stock_kg: '1.500'
    });
    const updated = catalog.getProduct(db, product.id);
    assert.equal(updated.current_prices.piece, 4700);
    assert.equal(updated.current_prices.kg, 6400);
    assert.equal(updated.price_history.length, 4);
    assert.equal(updated.price_change_history.length, 3);
    assert.equal(databaseDiagnostics(db).integrity, 'ok');
  } finally {
    db.close();
  }
});

test('catálogo: cria produto e vínculo com fornecedor atomicamente', () => {
  const { db } = openDatabase({ filename: ':memory:' });
  try {
    const supplier = catalog.listSuppliers(db)[0];
    const result = catalog.addProductToSupplier(db, supplier.id, {
      newProduct: { name: 'Produto novo', sale_mode: 'piece', sale_unit: 'piece', sale_price_piece: '15.00' }
    });
    assert.equal(result.name, 'Produto novo');
    assert.equal(result.supplier_link.is_active, 1);
    assert.equal(catalog.listSupplierProducts(db, supplier.id).length, 1);
  } finally {
    db.close();
  }
});


test('Etapa 4: custos e códigos são específicos por fornecedor e mantêm histórico do vínculo', () => {
  const { db } = openDatabase({ filename: ':memory:' });
  try {
    const supplierA = catalog.listSuppliers(db)[0];
    const supplierB = catalog.listSuppliers(db)[1];
    const product = catalog.createProduct(db, { name: 'Queijo compartilhado', sale_mode: 'kg', sale_unit: 'kg', cost_basis: 'kg' });
    catalog.addProductToSupplier(db, supplierA.id, {
      productId: product.id, supplier_product_code: 'B-001', supplier_cost: '52.40', supplier_cost_unit: 'kg'
    });
    catalog.addProductToSupplier(db, supplierB.id, {
      productId: product.id, supplier_product_code: 'V-009', supplier_cost: '54.10', supplier_cost_unit: 'kg'
    });
    const listA = catalog.listSupplierProducts(db, supplierA.id);
    const listB = catalog.listSupplierProducts(db, supplierB.id);
    assert.equal(listA[0].supplier_cost_cents, 5240);
    assert.equal(listB[0].supplier_cost_cents, 5410);
    assert.equal(listA[0].supplier_product_code, 'B-001');
    assert.equal(listB[0].supplier_product_code, 'V-009');

    catalog.updateSupplierProduct(db, supplierA.id, product.id, {
      supplier_product_code: 'B-002', supplier_cost: '53.00', supplier_cost_unit: 'kg'
    });
    const history = catalog.getSupplierProductHistory(db, supplierA.id, product.id);
    assert.equal(history.audit.length, 2);
    assert.equal(history.costs.length, 3);
    assert.equal(history.costs[0].new_value, '5300');
    assert.equal(catalog.getProduct(db, product.id).is_active, 1);
  } finally { db.close(); }
});

test('Etapa 4: estoques mínimos em branco significam limite não configurado', () => {
  const { db } = openDatabase({ filename: ':memory:' });
  try {
    const product = catalog.createProduct(db, {
      name: 'Produto sem alerta mínimo', minimum_stock_pieces: '', minimum_stock_kg: ''
    });
    assert.equal(product.minimum_stock_pieces, 0);
    assert.equal(product.minimum_stock_grams, 0);
  } finally { db.close(); }
});
