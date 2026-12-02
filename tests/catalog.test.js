const test = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase } = require('../backend/database');
const { createApp } = require('../backend/app');

async function withServer(t) {
  const { db } = openDatabase({ filename: ':memory:' });
  const app = createApp({ db });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    db.close();
  });
  return { baseUrl, db };
}

async function request(baseUrl, path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  const body = await response.json();
  return { status: response.status, body };
}

test('Etapa 3: cria, edita, desativa e reativa clientes sem apagar histórico', async (t) => {
  const { baseUrl } = await withServer(t);
  const created = await request(baseUrl, '/api/customers', {
    method: 'POST', body: JSON.stringify({ name: 'Empório Teste', phone: '83999990000', city: 'João Pessoa', state: 'pb' })
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.name, 'Empório Teste');
  assert.equal(created.body.data.state, 'PB');
  const id = created.body.data.id;

  const updated = await request(baseUrl, `/api/customers/${id}`, {
    method: 'PUT', body: JSON.stringify({ name: 'Empório Atualizado', phone: '83988887777', city: 'Cabedelo', state: 'PB' })
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.name, 'Empório Atualizado');

  const deactivated = await request(baseUrl, `/api/customers/${id}/status`, { method: 'PATCH', body: JSON.stringify({ active: false }) });
  assert.equal(deactivated.body.data.is_active, 0);
  const activeList = await request(baseUrl, '/api/customers?status=active');
  assert.equal(activeList.body.data.some((row) => row.id === id), false);
  const inactiveList = await request(baseUrl, '/api/customers?status=inactive');
  assert.equal(inactiveList.body.data.some((row) => row.id === id), true);

  const reactivated = await request(baseUrl, `/api/customers/${id}/status`, { method: 'PATCH', body: JSON.stringify({ active: true }) });
  assert.equal(reactivated.body.data.is_active, 1);
  const history = await request(baseUrl, `/api/audit/customer/${id}`);
  assert.equal(history.status, 200);
  assert.deepEqual(history.body.data.map((row) => row.action), ['reactivate', 'deactivate', 'update', 'create']);
});

test('Etapa 3: catálogo de produtos por fornecedor preserva produto global ao remover vínculo', async (t) => {
  const { baseUrl } = await withServer(t);
  const suppliers = await request(baseUrl, '/api/suppliers?status=active');
  assert.equal(suppliers.status, 200);
  assert.deepEqual(suppliers.body.data.map((row) => row.name).sort(), ['Buba', 'Vereda da Serra', 'Vila']);
  const supplierId = suppliers.body.data.find((row) => row.name === 'Buba').id;

  const product = await request(baseUrl, '/api/products', {
    method: 'POST',
    body: JSON.stringify({
      code: 'QUEIJO-001', name: 'Queijo Canastra Teste', purchase_unit: 'piece', stock_unit: 'kg',
      sale_unit: 'piece', sale_mode: 'both', cost_basis: 'kg', default_weight_kg: '1.250',
      standard_cost: '28.50', sale_price_piece: '45.00', sale_price_kg: '62.20', minimum_stock_pieces: '2', minimum_stock_kg: '1.500'
    })
  });
  assert.equal(product.status, 201);
  const productId = product.body.data.id;

  const details = await request(baseUrl, `/api/products/${productId}`);
  assert.equal(details.body.data.current_prices.piece, 4500);
  assert.equal(details.body.data.current_prices.kg, 6220);
  assert.equal(details.body.data.default_weight_grams, 1250);
  assert.equal(details.body.data.minimum_stock_grams, 1500);

  const linked = await request(baseUrl, `/api/suppliers/${supplierId}/products`, {
    method: 'POST', body: JSON.stringify({ productId, supplier_product_code: 'B-123', is_preferred: true })
  });
  assert.equal(linked.status, 201);
  const duplicate = await request(baseUrl, `/api/suppliers/${supplierId}/products`, {
    method: 'POST', body: JSON.stringify({ productId })
  });
  assert.equal(duplicate.status, 409);

  const removed = await request(baseUrl, `/api/suppliers/${supplierId}/products/${productId}/status`, {
    method: 'PATCH', body: JSON.stringify({ active: false })
  });
  assert.equal(removed.body.data.is_active, 0);
  const supplierProducts = await request(baseUrl, `/api/suppliers/${supplierId}/products?status=active`);
  assert.equal(supplierProducts.body.data.length, 0);
  const globalProduct = await request(baseUrl, `/api/products/${productId}`);
  assert.equal(globalProduct.body.data.is_active, 1);

  const reactivated = await request(baseUrl, `/api/suppliers/${supplierId}/products/${productId}/status`, {
    method: 'PATCH', body: JSON.stringify({ active: true })
  });
  assert.equal(reactivated.body.data.is_active, 1);

  const updated = await request(baseUrl, `/api/products/${productId}`, {
    method: 'PUT', body: JSON.stringify({
      code: 'QUEIJO-001', name: 'Queijo Canastra Teste', purchase_unit: 'piece', stock_unit: 'kg',
      sale_unit: 'piece', sale_mode: 'both', cost_basis: 'kg', default_weight_kg: '1.250',
      standard_cost: '29.00', sale_price_piece: '47.00', sale_price_kg: '64.00', minimum_stock_pieces: '2', minimum_stock_kg: '1.500'
    })
  });
  assert.equal(updated.status, 200);
  const newDetails = await request(baseUrl, `/api/products/${productId}`);
  assert.equal(newDetails.body.data.current_prices.piece, 4700);
  assert.equal(newDetails.body.data.current_prices.kg, 6400);
  assert.equal(newDetails.body.data.price_history.length, 4);
  assert.equal(newDetails.body.data.price_change_history.length, 3);
});

test('Etapa 3: novo produto pode ser criado e vinculado ao fornecedor na mesma transação', async (t) => {
  const { baseUrl } = await withServer(t);
  const suppliers = await request(baseUrl, '/api/suppliers?status=active');
  const supplierId = suppliers.body.data.find((row) => row.name === 'Vila').id;
  const response = await request(baseUrl, `/api/suppliers/${supplierId}/products`, {
    method: 'POST', body: JSON.stringify({ newProduct: { name: 'Doce de Leite Teste', sale_mode: 'piece', sale_unit: 'piece', sale_price_piece: '18.90' } })
  });
  assert.equal(response.status, 201);
  assert.equal(response.body.data.name, 'Doce de Leite Teste');
  assert.equal(response.body.data.supplier_link.is_active, 1);
  const list = await request(baseUrl, '/api/products?status=active&q=Doce%20de%20Leite');
  assert.equal(list.body.data.length, 1);
  assert.equal(list.body.data[0].supplier_names, 'Vila');
});

test('Etapa 3: valida campos obrigatórios e impede código duplicado', async (t) => {
  const { baseUrl } = await withServer(t);
  const invalid = await request(baseUrl, '/api/customers', { method: 'POST', body: JSON.stringify({ name: '  ' }) });
  assert.equal(invalid.status, 400);
  const first = await request(baseUrl, '/api/products', { method: 'POST', body: JSON.stringify({ code: 'DUP-01', name: 'Produto 1' }) });
  assert.equal(first.status, 201);
  const second = await request(baseUrl, '/api/products', { method: 'POST', body: JSON.stringify({ code: 'DUP-01', name: 'Produto 2' }) });
  assert.equal(second.status, 409);
});
