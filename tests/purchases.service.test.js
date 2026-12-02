const test = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase } = require('../backend/database');
const catalog = require('../backend/services/catalog.service');
const purchases = require('../backend/services/purchases.service');

function seed(db) {
  const supplier = catalog.createSupplier(db, { name: 'Fornecedor Compras' });
  const product = catalog.createProduct(db, {
    code: 'QUE-101', name: 'Queijo meia cura', sale_mode: 'both', sale_unit: 'kg', cost_basis: 'kg',
    default_weight_kg: '0.500', sale_price_piece: '38.00', sale_price_kg: '64.00', standard_cost: '41.50'
  });
  catalog.addProductToSupplier(db, supplier.id, { productId: product.id, supplier_product_code: 'MC-01', supplier_cost: '39.90', supplier_cost_unit: 'kg' });
  return { supplier, product };
}

test('Etapa 5: cria compra com custo por fornecedor e texto de pedido', () => {
  const { db } = openDatabase({ filename: ':memory:' });
  try {
    const { supplier, product } = seed(db);
    const purchase = purchases.createPurchaseOrder(db, {
      supplierId: supplier.id,
      ordered_at: '2026-11-19',
      status: 'placed',
      freight_estimated: '15.00',
      items: [{ productId: product.id, unit: 'kg', weight_kg: '5.000' }]
    });
    assert.match(purchase.purchase_number, /^CMP-202611-\d{4}$/);
    assert.equal(purchase.items.length, 1);
    assert.equal(purchase.items[0].unit_cost_cents, 3990);
    assert.equal(purchase.total_estimated_cents, 21450);
    assert.match(purchase.share_text, /Queijo meia cura/);
    assert.match(purchase.share_text, /~10 peça/);
  } finally { db.close(); }
});

test('Etapa 5: registra recebimento parcial e atualiza situação automaticamente', () => {
  const { db } = openDatabase({ filename: ':memory:' });
  try {
    const { supplier, product } = seed(db);
    const purchase = purchases.createPurchaseOrder(db, {
      supplierId: supplier.id,
      ordered_at: '2026-11-19',
      status: 'placed',
      items: [{ productId: product.id, unit: 'piece', quantity_pieces: 8, unit_cost: '19.00' }]
    });
    const receipt1 = purchases.createReceipt(db, purchase.id, {
      received_at: '2026-11-20',
      items: [{ purchaseItemId: purchase.items[0].id, quantity_pieces: 3 }]
    });
    assert.equal(receipt1.status, 'partially_received');
    assert.equal(receipt1.items[0].received_pieces, 3);
    const receipt2 = purchases.createReceipt(db, purchase.id, {
      received_at: '2026-11-21',
      items: [{ purchaseItemId: purchase.items[0].id, quantity_pieces: 5 }]
    });
    assert.equal(receipt2.status, 'received');
    assert.equal(receipt2.items[0].received_pieces, 8);
    assert.throws(() => purchases.createReceipt(db, purchase.id, {
      received_at: '2026-11-22', items: [{ purchaseItemId: purchase.items[0].id, quantity_pieces: 1 }]
    }), /Todos os itens desta compra já foram recebidos|saldo pendente/);
  } finally { db.close(); }
});
