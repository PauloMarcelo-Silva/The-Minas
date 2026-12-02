const TEXT_LIMITS = {
  name: 160, code: 60, phone: 30, whatsapp: 30, email: 160,
  address: 240, city: 120, notes: 2000, contact_name: 160,
  supplier_product_code: 80, supplier_product_name: 160
};
const UNIT_VALUES = ['piece', 'kg', 'g', 'unit', 'box'];
const PRICE_UNIT_VALUES = ['piece', 'kg'];
const SALE_MODE_VALUES = ['piece', 'kg', 'both'];
const COST_BASIS_VALUES = ['piece', 'kg'];

class AppError extends Error {
  constructor(message, status = 400, code = 'VALIDATION_ERROR') {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}

function text(value, field, { required = false, max = TEXT_LIMITS[field] || 255 } = {}) {
  if (value === undefined || value === null) {
    if (required) throw new AppError(`Informe ${field.replaceAll('_', ' ')}.`);
    return null;
  }
  const normalized = String(value).trim();
  if (!normalized) {
    if (required) throw new AppError(`Informe ${field.replaceAll('_', ' ')}.`);
    return null;
  }
  if (normalized.length > max) throw new AppError(`${field.replaceAll('_', ' ')} deve ter no máximo ${max} caracteres.`);
  return normalized;
}

function integer(value, field, { min = 0, max = Number.MAX_SAFE_INTEGER, optional = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (optional) return null;
    return min === 0 ? 0 : min;
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new AppError(`${field.replaceAll('_', ' ')} deve ser um número inteiro entre ${min} e ${max}.`);
  }
  return parsed;
}

function moneyCents(value, centsValue, field) {
  if (centsValue !== undefined && centsValue !== null && centsValue !== '') {
    return integer(centsValue, `${field}_cents`, { min: 0, optional: true });
  }
  if (value === undefined || value === null || value === '') return null;
  let raw = String(value).trim().replace(/^R\$\s*/i, '');
  if (raw.includes(',')) raw = raw.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) throw new AppError(`${field.replaceAll('_', ' ')} deve ser um valor monetário válido.`);
  const [whole, fraction = ''] = raw.split('.');
  return Number(whole) * 100 + Number((fraction + '00').slice(0, 2));
}

function enumValue(value, field, allowed, fallback) {
  const normalized = value === undefined || value === null || value === '' ? fallback : String(value);
  if (!allowed.includes(normalized)) throw new AppError(`Valor inválido para ${field.replaceAll('_', ' ')}.`);
  return normalized;
}

function stateCode(value) {
  const result = text(value, 'state', { max: 2 });
  if (result && !/^[a-z]{2}$/i.test(result)) throw new AppError('Estado deve ser informado com a sigla de duas letras.');
  return result ? result.toUpperCase() : null;
}

function parseStatus(value) {
  const status = value || 'active';
  if (!['active', 'inactive', 'all'].includes(status)) throw new AppError('Filtro de situação inválido.');
  return status;
}

function statusSql(status, column = 'is_active') {
  if (status === 'active') return `${column} = 1`;
  if (status === 'inactive') return `${column} = 0`;
  return '1 = 1';
}

function searchLike(value) {
  const q = text(value, 'busca', { max: 100 });
  return q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : null;
}

function requireId(value, field = 'identificador') {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new AppError(`${field} inválido.`);
  return id;
}

function audit(db, { entityType, entityId, action, before = null, after = null, reason = null }) {
  db.prepare(`INSERT INTO audit_logs (entity_type, entity_id, action, before_json, after_json, reason)
    VALUES (?, ?, ?, ?, ?, ?)`)
    .run(entityType, entityId, action, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, reason);
}

function ensureExists(db, table, id, label) {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  if (!row) throw new AppError(`${label} não encontrado.`, 404, 'NOT_FOUND');
  return row;
}

function customerPayload(input) {
  return {
    name: text(input.name, 'name', { required: true }),
    phone: text(input.phone, 'phone'),
    whatsapp: text(input.whatsapp, 'whatsapp'),
    address: text(input.address, 'address'),
    city: text(input.city, 'city'),
    state: stateCode(input.state),
    notes: text(input.notes, 'notes')
  };
}

function supplierPayload(input) {
  const email = text(input.email, 'email');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError('Informe um e-mail válido.');
  return {
    name: text(input.name, 'name', { required: true }),
    contact_name: text(input.contact_name, 'contact_name'),
    phone: text(input.phone, 'phone'),
    whatsapp: text(input.whatsapp, 'whatsapp'),
    email,
    address: text(input.address, 'address'),
    city: text(input.city, 'city'),
    state: stateCode(input.state),
    notes: text(input.notes, 'notes')
  };
}

function productPayload(input) {
  const defaultWeight = input.default_weight_grams !== undefined
    ? integer(input.default_weight_grams, 'default_weight_grams', { min: 1, optional: true })
    : (input.default_weight_kg !== undefined && input.default_weight_kg !== ''
      ? Math.round(Number(input.default_weight_kg) * 1000)
      : null);
  if (defaultWeight !== null && (!Number.isSafeInteger(defaultWeight) || defaultWeight <= 0)) {
    throw new AppError('Peso padrão deve ser maior que zero.');
  }
  const minWeight = input.minimum_stock_grams !== undefined
    ? integer(input.minimum_stock_grams, 'minimum_stock_grams')
    : Math.round(Number(input.minimum_stock_kg || 0) * 1000);
  if (!Number.isSafeInteger(minWeight) || minWeight < 0) throw new AppError('Estoque mínimo em kg inválido.');

  const saleUnit = enumValue(input.sale_unit, 'sale_unit', PRICE_UNIT_VALUES, 'piece');
  const saleMode = enumValue(input.sale_mode, 'sale_mode', SALE_MODE_VALUES, 'piece');
  let pricePiece;
  let priceKg;
  const hasUnitPrices = Object.hasOwn(input, 'sale_price_piece') || Object.hasOwn(input, 'sale_price_piece_cents') ||
    Object.hasOwn(input, 'sale_price_kg') || Object.hasOwn(input, 'sale_price_kg_cents');
  if (hasUnitPrices) {
    pricePiece = moneyCents(input.sale_price_piece, input.sale_price_piece_cents, 'sale_price_piece');
    priceKg = moneyCents(input.sale_price_kg, input.sale_price_kg_cents, 'sale_price_kg');
  } else {
    const legacyPrice = moneyCents(input.default_sale_price, input.default_sale_price_cents, 'default_sale_price');
    pricePiece = saleUnit === 'piece' ? legacyPrice : null;
    priceKg = saleUnit === 'kg' ? legacyPrice : null;
  }

  if (saleMode === 'piece' && priceKg !== null) throw new AppError('Produto vendido somente por peça não pode ter preço padrão por kg.');
  if (saleMode === 'kg' && pricePiece !== null) throw new AppError('Produto vendido somente por kg não pode ter preço padrão por peça.');

  const payload = {
    code: text(input.code, 'code', { max: 60 }),
    name: text(input.name, 'name', { required: true }),
    category_id: input.category_id ? requireId(input.category_id, 'Categoria') : null,
    purchase_unit: enumValue(input.purchase_unit, 'purchase_unit', UNIT_VALUES, 'piece'),
    stock_unit: enumValue(input.stock_unit, 'stock_unit', UNIT_VALUES, 'piece'),
    sale_unit: saleUnit,
    sale_mode: saleMode,
    cost_basis: enumValue(input.cost_basis, 'cost_basis', COST_BASIS_VALUES, 'piece'),
    default_weight_grams: defaultWeight,
    standard_cost_cents: moneyCents(input.standard_cost, input.standard_cost_cents, 'standard_cost'),
    default_sale_price_cents: saleUnit === 'piece' ? pricePiece : priceKg,
    minimum_stock_pieces: integer(input.minimum_stock_pieces, 'minimum_stock_pieces'),
    minimum_stock_grams: minWeight,
    tracks_inventory: (input.tracks_inventory === false || input.tracks_inventory === 0 || input.tracks_inventory === '0' || input.tracks_inventory === 'false') ? 0 : 1,
    notes: text(input.notes, 'notes')
  };
  if (saleMode === 'kg' && saleUnit !== 'kg') throw new AppError('Para venda somente por kg, a unidade padrão de venda deve ser kg.');
  if (saleMode === 'piece' && saleUnit !== 'piece') throw new AppError('Para venda somente por peça, a unidade padrão de venda deve ser peça.');
  return { fields: payload, prices: { piece: pricePiece, kg: priceKg } };
}

function supplierCostPayload(input, product, before = null) {
  const hasCost = Object.hasOwn(input, 'supplier_cost') || Object.hasOwn(input, 'supplier_cost_cents');
  const hasUnit = Object.hasOwn(input, 'supplier_cost_unit');
  const cost = hasCost
    ? moneyCents(input.supplier_cost, input.supplier_cost_cents, 'supplier_cost')
    : (before ? before.supplier_cost_cents : null);
  let unit = hasUnit
    ? (input.supplier_cost_unit ? enumValue(input.supplier_cost_unit, 'supplier_cost_unit', PRICE_UNIT_VALUES, product.cost_basis || 'piece') : null)
    : (before ? before.supplier_cost_unit : (cost !== null ? product.cost_basis : null));
  if (cost === null) unit = null;
  if (cost !== null && !unit) unit = product.cost_basis || 'piece';
  return { supplier_cost_cents: cost, supplier_cost_unit: unit };
}

function recordSupplierCostHistory(db, linkId, before, after) {
  const oldCost = before ? before.supplier_cost_cents : null;
  const newCost = after.supplier_cost_cents;
  const oldUnit = before ? before.supplier_cost_unit : null;
  const newUnit = after.supplier_cost_unit;
  if (oldCost !== newCost) {
    db.prepare(`INSERT INTO price_history (entity_type, entity_id, field_name, old_value, new_value, reason)
      VALUES ('product_supplier', ?, 'supplier_cost_cents', ?, ?, 'Alteração do custo específico do fornecedor')`)
      .run(linkId, oldCost === null ? null : String(oldCost), newCost === null ? null : String(newCost));
  }
  if (oldUnit !== newUnit) {
    db.prepare(`INSERT INTO price_history (entity_type, entity_id, field_name, old_value, new_value, reason)
      VALUES ('product_supplier', ?, 'supplier_cost_unit', ?, ?, 'Alteração da unidade do custo do fornecedor')`)
      .run(linkId, oldUnit, newUnit);
  }
}

function clearPreferredSupplierLinks(db, productId, exceptLinkId = null) {
  const rows = db.prepare(`SELECT * FROM product_suppliers WHERE product_id=? AND is_preferred=1
    AND (? IS NULL OR id<>?)`).all(productId, exceptLinkId, exceptLinkId);
  for (const before of rows) {
    db.prepare(`UPDATE product_suppliers SET is_preferred=0, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).run(before.id);
    const after = db.prepare('SELECT * FROM product_suppliers WHERE id=?').get(before.id);
    audit(db, { entityType: 'product_supplier', entityId: before.id, action: 'update', before, after, reason: 'Outro fornecedor foi definido como preferencial para este produto.' });
  }
}

function writeProductPrice(db, productId, unit, priceCents, validFrom) {
  const current = db.prepare(`SELECT id, price_cents, valid_from FROM product_prices
    WHERE product_id = ? AND unit = ? AND valid_until IS NULL ORDER BY valid_from DESC, id DESC LIMIT 1`).get(productId, unit);
  if (priceCents === null) {
    if (current) db.prepare('UPDATE product_prices SET valid_until = ? WHERE id = ?').run(validFrom, current.id);
    return;
  }
  if (current && current.price_cents === priceCents) return;

  if (current && current.valid_from === validFrom) {
    // Preserve every price revision, even when multiple changes happen on
    // the same calendar day. The newest row remains the only open version;
    // price_history stores the exact old/new values and change timestamp.
    db.prepare('UPDATE product_prices SET valid_until = ? WHERE id = ?').run(validFrom, current.id);
  } else if (current) {
    const yesterday = new Date(`${validFrom}T12:00:00Z`);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const endDate = yesterday.toISOString().slice(0, 10);
    if (current.valid_from <= endDate) db.prepare('UPDATE product_prices SET valid_until = ? WHERE id = ?').run(endDate, current.id);
    else db.prepare('UPDATE product_prices SET valid_until = ? WHERE id = ?').run(current.valid_from, current.id);
  }
  db.prepare('INSERT INTO product_prices (product_id, unit, price_cents, valid_from) VALUES (?, ?, ?, ?)')
    .run(productId, unit, priceCents, validFrom);
}

function createProductInTransaction(db, payload, prices = {}) {
  const columns = Object.keys(payload);
  const placeholders = columns.map(() => '?').join(', ');
  let result;
  try {
    result = db.prepare(`INSERT INTO products (${columns.join(', ')}) VALUES (${placeholders})`)
      .run(...columns.map((key) => payload[key]));
  } catch (error) {
    if (/UNIQUE constraint failed: products\.code/i.test(error.message)) throw new AppError('Já existe um produto com esse código.', 409, 'DUPLICATE_CODE');
    throw error;
  }
  const id = Number(result.lastInsertRowid);
  const today = new Date().toISOString().slice(0, 10);
  for (const unit of PRICE_UNIT_VALUES) {
    if (prices[unit] !== null && prices[unit] !== undefined) writeProductPrice(db, id, unit, prices[unit], today);
  }
  const after = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  audit(db, { entityType: 'product', entityId: id, action: 'create', after });
  return after;
}

function listCustomers(db, query = {}) {
  const status = parseStatus(query.status);
  const like = searchLike(query.q);
  return db.prepare(`SELECT * FROM customers WHERE ${statusSql(status)}
    AND (? IS NULL OR name LIKE ? ESCAPE '\\' OR COALESCE(phone,'') LIKE ? ESCAPE '\\' OR COALESCE(whatsapp,'') LIKE ? ESCAPE '\\' OR COALESCE(city,'') LIKE ? ESCAPE '\\')
    ORDER BY name COLLATE NOCASE, id`).all(like, like, like, like, like);
}

function getCustomer(db, id) { return ensureExists(db, 'customers', requireId(id, 'Cliente'), 'Cliente'); }

function createCustomer(db, input) {
  const payload = customerPayload(input);
  const create = db.transaction(() => {
    const result = db.prepare(`INSERT INTO customers (name, phone, whatsapp, address, city, state, notes)
      VALUES (@name, @phone, @whatsapp, @address, @city, @state, @notes)`).run(payload);
    const row = getCustomer(db, Number(result.lastInsertRowid));
    audit(db, { entityType: 'customer', entityId: row.id, action: 'create', after: row });
    return row;
  });
  return create();
}

function updateCustomer(db, id, input) {
  const customerId = requireId(id, 'Cliente');
  const payload = customerPayload(input);
  const update = db.transaction(() => {
    const before = getCustomer(db, customerId);
    db.prepare(`UPDATE customers SET name=@name, phone=@phone, whatsapp=@whatsapp, address=@address,
      city=@city, state=@state, notes=@notes, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=@id`)
      .run({ ...payload, id: customerId });
    const after = getCustomer(db, customerId);
    audit(db, { entityType: 'customer', entityId: customerId, action: 'update', before, after });
    return after;
  });
  return update();
}

function setCustomerStatus(db, id, active) {
  const customerId = requireId(id, 'Cliente');
  const next = Boolean(active);
  const update = db.transaction(() => {
    const before = getCustomer(db, customerId);
    if (before.is_active === Number(next)) return before;
    db.prepare(`UPDATE customers SET is_active=?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).run(Number(next), customerId);
    const after = getCustomer(db, customerId);
    audit(db, { entityType: 'customer', entityId: customerId, action: next ? 'reactivate' : 'deactivate', before, after });
    return after;
  });
  return update();
}

function listSuppliers(db, query = {}) {
  const status = parseStatus(query.status);
  const like = searchLike(query.q);
  return db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM product_suppliers ps WHERE ps.supplier_id=s.id AND ps.is_active=1) AS active_product_count
    FROM suppliers s WHERE ${statusSql(status, 's.is_active')}
    AND (? IS NULL OR s.name LIKE ? ESCAPE '\\' OR COALESCE(s.contact_name,'') LIKE ? ESCAPE '\\' OR COALESCE(s.city,'') LIKE ? ESCAPE '\\')
    ORDER BY s.name COLLATE NOCASE, s.id`).all(like, like, like, like);
}

function getSupplier(db, id) { return ensureExists(db, 'suppliers', requireId(id, 'Fornecedor'), 'Fornecedor'); }

function createSupplier(db, input) {
  const payload = supplierPayload(input);
  const create = db.transaction(() => {
    const duplicate = db.prepare('SELECT id FROM suppliers WHERE name = ? COLLATE NOCASE').get(payload.name);
    if (duplicate) throw new AppError('Já existe um fornecedor com esse nome.', 409, 'DUPLICATE_SUPPLIER');
    const result = db.prepare(`INSERT INTO suppliers (name, contact_name, phone, whatsapp, email, address, city, state, notes)
      VALUES (@name, @contact_name, @phone, @whatsapp, @email, @address, @city, @state, @notes)`).run(payload);
    const row = getSupplier(db, Number(result.lastInsertRowid));
    audit(db, { entityType: 'supplier', entityId: row.id, action: 'create', after: row });
    return row;
  });
  return create();
}

function updateSupplier(db, id, input) {
  const supplierId = requireId(id, 'Fornecedor');
  const payload = supplierPayload(input);
  const update = db.transaction(() => {
    const before = getSupplier(db, supplierId);
    const duplicate = db.prepare('SELECT id FROM suppliers WHERE name = ? COLLATE NOCASE AND id <> ?').get(payload.name, supplierId);
    if (duplicate) throw new AppError('Já existe outro fornecedor com esse nome.', 409, 'DUPLICATE_SUPPLIER');
    db.prepare(`UPDATE suppliers SET name=@name, contact_name=@contact_name, phone=@phone, whatsapp=@whatsapp,
      email=@email, address=@address, city=@city, state=@state, notes=@notes,
      updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=@id`).run({ ...payload, id: supplierId });
    const after = getSupplier(db, supplierId);
    audit(db, { entityType: 'supplier', entityId: supplierId, action: 'update', before, after });
    return after;
  });
  return update();
}

function setSupplierStatus(db, id, active) {
  const supplierId = requireId(id, 'Fornecedor');
  const next = Boolean(active);
  const update = db.transaction(() => {
    const before = getSupplier(db, supplierId);
    if (before.is_active === Number(next)) return before;
    db.prepare(`UPDATE suppliers SET is_active=?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).run(Number(next), supplierId);
    const after = getSupplier(db, supplierId);
    audit(db, { entityType: 'supplier', entityId: supplierId, action: next ? 'reactivate' : 'deactivate', before, after });
    return after;
  });
  return update();
}

function listProducts(db, query = {}) {
  const status = parseStatus(query.status);
  const like = searchLike(query.q);
  const supplierId = query.supplierId ? requireId(query.supplierId, 'Fornecedor') : null;
  return db.prepare(`SELECT p.*,
      COALESCE((SELECT pp.price_cents FROM product_prices pp WHERE pp.product_id=p.id AND pp.unit='piece' AND pp.valid_until IS NULL ORDER BY pp.valid_from DESC, pp.id DESC LIMIT 1), CASE WHEN p.sale_unit='piece' THEN p.default_sale_price_cents END) AS sale_price_piece_cents,
      COALESCE((SELECT pp.price_cents FROM product_prices pp WHERE pp.product_id=p.id AND pp.unit='kg' AND pp.valid_until IS NULL ORDER BY pp.valid_from DESC, pp.id DESC LIMIT 1), CASE WHEN p.sale_unit='kg' THEN p.default_sale_price_cents END) AS sale_price_kg_cents,
      COUNT(DISTINCT CASE WHEN ps.is_active=1 AND s.is_active=1 THEN ps.supplier_id END) AS supplier_count,
      GROUP_CONCAT(DISTINCT CASE WHEN ps.is_active=1 AND s.is_active=1 THEN s.name END) AS supplier_names
    FROM products p
    LEFT JOIN product_suppliers ps ON ps.product_id=p.id
    LEFT JOIN suppliers s ON s.id=ps.supplier_id
    WHERE ${statusSql(status, 'p.is_active')}
      AND (? IS NULL OR p.name LIKE ? ESCAPE '\\' OR COALESCE(p.code,'') LIKE ? ESCAPE '\\')
      AND (? IS NULL OR EXISTS (SELECT 1 FROM product_suppliers ps2 WHERE ps2.product_id=p.id AND ps2.supplier_id=? AND ps2.is_active=1))
    GROUP BY p.id ORDER BY p.name COLLATE NOCASE, p.id`).all(like, like, like, supplierId, supplierId);
}

function getProduct(db, id) {
  const productId = requireId(id, 'Produto');
  const product = ensureExists(db, 'products', productId, 'Produto');
  const suppliers = db.prepare(`SELECT ps.*, s.name AS supplier_name, s.is_active AS supplier_is_active
    FROM product_suppliers ps JOIN suppliers s ON s.id=ps.supplier_id
    WHERE ps.product_id=? ORDER BY s.name COLLATE NOCASE`).all(productId);
  const prices = db.prepare('SELECT * FROM product_prices WHERE product_id=? ORDER BY valid_from DESC, id DESC').all(productId);
  const priceChanges = db.prepare(`SELECT id, field_name, old_value, new_value, reason, changed_at, actor
    FROM price_history WHERE entity_type='product' AND entity_id=? ORDER BY changed_at DESC, id DESC`).all(productId);
  const currentPrice = (unit) => {
    const row = db.prepare(`SELECT price_cents FROM product_prices WHERE product_id=? AND unit=? AND valid_until IS NULL ORDER BY valid_from DESC, id DESC LIMIT 1`).get(productId, unit);
    if (row) return row.price_cents;
    return product.sale_unit === unit ? product.default_sale_price_cents : null;
  };
  return { ...product, suppliers, price_history: prices, price_change_history: priceChanges, current_prices: { piece: currentPrice('piece'), kg: currentPrice('kg') } };
}

function validateProductReferences(db, payload) {
  if (payload.category_id) {
    const category = db.prepare('SELECT id, is_active FROM categories WHERE id=?').get(payload.category_id);
    if (!category) throw new AppError('Categoria não encontrada.', 404, 'CATEGORY_NOT_FOUND');
    if (!category.is_active) throw new AppError('Não é possível vincular uma categoria desativada.', 409, 'CATEGORY_INACTIVE');
  }
}

function createProduct(db, input) {
  const parsed = productPayload(input);
  const create = db.transaction(() => { validateProductReferences(db, parsed.fields); return createProductInTransaction(db, parsed.fields, parsed.prices); });
  return create();
}

function updateProduct(db, id, input) {
  const productId = requireId(id, 'Produto');
  const parsed = productPayload(input);
  const payload = parsed.fields;
  const update = db.transaction(() => {
    const before = ensureExists(db, 'products', productId, 'Produto');
    validateProductReferences(db, payload);
    if (Number(before.tracks_inventory) === 1 && Number(payload.tracks_inventory) === 0) {
      const used = db.prepare(`SELECT
        EXISTS(SELECT 1 FROM inventory_balances WHERE product_id=? AND (quantity<>0 OR total_cost_cents<>0)) OR
        EXISTS(SELECT 1 FROM inventory_movements WHERE product_id=?) OR
        EXISTS(SELECT 1 FROM purchase_items WHERE product_id=?) OR
        EXISTS(SELECT 1 FROM order_items WHERE product_id=?) OR
        EXISTS(SELECT 1 FROM sale_items WHERE product_id=?) OR
        EXISTS(SELECT 1 FROM product_suppliers WHERE product_id=? AND is_active=1) AS used`).get(productId,productId,productId,productId,productId,productId).used;
      if (used) throw new AppError('Não é possível desativar o controle de estoque de um produto com saldo, movimentações, compras, pedidos, vendas ou vínculo ativo com fornecedor. Crie um produto genérico separado para vendas avulsas.', 409, 'PRODUCT_INVENTORY_HISTORY_EXISTS');
    }
    try {
      const columns = Object.keys(payload).map((key) => `${key}=@${key}`).join(', ');
      db.prepare(`UPDATE products SET ${columns}, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=@id`)
        .run({ ...payload, id: productId });
    } catch (error) {
      if (/UNIQUE constraint failed: products\.code/i.test(error.message)) throw new AppError('Já existe um produto com esse código.', 409, 'DUPLICATE_CODE');
      throw error;
    }
    const after = ensureExists(db, 'products', productId, 'Produto');
    const today = new Date().toISOString().slice(0, 10);
    for (const unit of PRICE_UNIT_VALUES) {
      const current = db.prepare(`SELECT price_cents FROM product_prices WHERE product_id=? AND unit=? AND valid_until IS NULL ORDER BY valid_from DESC, id DESC LIMIT 1`).get(productId, unit);
      const oldPrice = current ? current.price_cents : (before.sale_unit === unit ? before.default_sale_price_cents : null);
      const newPrice = parsed.prices[unit];
      if (oldPrice !== newPrice) {
        writeProductPrice(db, productId, unit, newPrice, today);
        db.prepare(`INSERT INTO price_history (entity_type, entity_id, field_name, old_value, new_value, reason)
          VALUES ('product', ?, ?, ?, ?, 'Alteração no preço padrão do produto')`)
          .run(productId, `sale_price_${unit}_cents`, oldPrice === null ? null : String(oldPrice), newPrice === null ? null : String(newPrice));
      }
    }
    if (before.standard_cost_cents !== after.standard_cost_cents) {
      db.prepare(`INSERT INTO price_history (entity_type, entity_id, field_name, old_value, new_value, reason)
        VALUES ('product', ?, 'standard_cost_cents', ?, ?, 'Alteração no custo cadastrado')`)
        .run(productId, before.standard_cost_cents === null ? null : String(before.standard_cost_cents), after.standard_cost_cents === null ? null : String(after.standard_cost_cents));
    }
    audit(db, { entityType: 'product', entityId: productId, action: 'update', before, after });
    return after;
  });
  return update();
}

function setProductStatus(db, id, active) {
  const productId = requireId(id, 'Produto');
  const next = Boolean(active);
  const update = db.transaction(() => {
    const before = ensureExists(db, 'products', productId, 'Produto');
    if (before.is_active === Number(next)) return before;
    db.prepare(`UPDATE products SET is_active=?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).run(Number(next), productId);
    const after = ensureExists(db, 'products', productId, 'Produto');
    audit(db, { entityType: 'product', entityId: productId, action: next ? 'reactivate' : 'deactivate', before, after });
    return after;
  });
  return update();
}

function listSupplierProducts(db, supplierId, query = {}) {
  const id = requireId(supplierId, 'Fornecedor');
  getSupplier(db, id);
  const status = parseStatus(query.status);
  const like = searchLike(query.q);
  return db.prepare(`SELECT p.*, p.is_active AS product_is_active,
      COALESCE((SELECT pp.price_cents FROM product_prices pp WHERE pp.product_id=p.id AND pp.unit='piece' AND pp.valid_until IS NULL ORDER BY pp.valid_from DESC, pp.id DESC LIMIT 1), CASE WHEN p.sale_unit='piece' THEN p.default_sale_price_cents END) AS sale_price_piece_cents,
      COALESCE((SELECT pp.price_cents FROM product_prices pp WHERE pp.product_id=p.id AND pp.unit='kg' AND pp.valid_until IS NULL ORDER BY pp.valid_from DESC, pp.id DESC LIMIT 1), CASE WHEN p.sale_unit='kg' THEN p.default_sale_price_cents END) AS sale_price_kg_cents,
      ps.id AS supplier_link_id, ps.supplier_product_code,
      ps.supplier_product_name, ps.supplier_cost_cents, ps.supplier_cost_unit, ps.is_preferred, ps.is_active AS supplier_link_active,
      ps.created_at AS linked_at
    FROM product_suppliers ps JOIN products p ON p.id=ps.product_id
    WHERE ps.supplier_id=? AND ${statusSql(status, 'ps.is_active')}
      AND (? IS NULL OR p.name LIKE ? ESCAPE '\\' OR COALESCE(p.code,'') LIKE ? ESCAPE '\\')
    ORDER BY p.name COLLATE NOCASE, p.id`).all(id, like, like, like);
}

function addProductToSupplier(db, supplierId, input) {
  const id = requireId(supplierId, 'Fornecedor');
  const supplier = getSupplier(db, id);
  if (!supplier.is_active) throw new AppError('Reative o fornecedor antes de vincular produtos.', 409, 'SUPPLIER_INACTIVE');
  const add = db.transaction(() => {
    let product;
    if (input.newProduct && typeof input.newProduct === 'object') {
      const parsed = productPayload(input.newProduct);
      validateProductReferences(db, parsed.fields);
      product = createProductInTransaction(db, parsed.fields, parsed.prices);
    } else {
      const productId = requireId(input.productId, 'Produto');
      product = ensureExists(db, 'products', productId, 'Produto');
      if (!product.is_active) throw new AppError('Não é possível vincular um produto desativado. Reative-o primeiro.', 409, 'PRODUCT_INACTIVE');
    }
    if (Number(product.tracks_inventory) === 0) throw new AppError('Produtos sem controle de estoque, como Diversos, não podem ser vinculados a compras de fornecedores.', 409, 'STOCKLESS_PRODUCT_SUPPLIER_BLOCKED');
    const existing = db.prepare('SELECT * FROM product_suppliers WHERE supplier_id=? AND product_id=?').get(id, product.id);
    if (existing && existing.is_active === 1) throw new AppError('Este produto já está vinculado a este fornecedor.', 409, 'LINK_EXISTS');
    const supplierFields = supplierCostPayload(input, product, existing);
    const supplierCode = Object.hasOwn(input, 'supplier_product_code')
      ? text(input.supplier_product_code, 'supplier_product_code') : (existing?.supplier_product_code || null);
    const supplierName = Object.hasOwn(input, 'supplier_product_name')
      ? text(input.supplier_product_name, 'supplier_product_name') : (existing?.supplier_product_name || null);
    const preferred = input.is_preferred === undefined ? (existing?.is_preferred || 0) : (input.is_preferred ? 1 : 0);
    if (preferred) clearPreferredSupplierLinks(db, product.id, existing?.id || null);
    let linkId;
    if (existing) {
      db.prepare(`UPDATE product_suppliers SET is_active=1, supplier_product_code=?, supplier_product_name=?,
        supplier_cost_cents=?, supplier_cost_unit=?, is_preferred=?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`)
        .run(supplierCode, supplierName, supplierFields.supplier_cost_cents, supplierFields.supplier_cost_unit, preferred, existing.id);
      linkId = existing.id;
    } else {
      const result = db.prepare(`INSERT INTO product_suppliers (product_id, supplier_id, supplier_product_code,
        supplier_product_name, supplier_cost_cents, supplier_cost_unit, is_preferred)
        VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(product.id, id, supplierCode, supplierName, supplierFields.supplier_cost_cents, supplierFields.supplier_cost_unit, preferred);
      linkId = Number(result.lastInsertRowid);
    }
    const link = db.prepare('SELECT * FROM product_suppliers WHERE id=?').get(linkId);
    recordSupplierCostHistory(db, linkId, existing || null, link);
    audit(db, { entityType: 'product_supplier', entityId: linkId, action: existing ? 'reactivate' : 'create', before: existing || null, after: link });
    return { ...product, supplier_link: link };
  });
  return add();
}

function updateSupplierProduct(db, supplierId, productId, input) {
  const sid = requireId(supplierId, 'Fornecedor');
  const pid = requireId(productId, 'Produto');
  const update = db.transaction(() => {
    const before = db.prepare('SELECT * FROM product_suppliers WHERE supplier_id=? AND product_id=?').get(sid, pid);
    if (!before) throw new AppError('Vínculo entre produto e fornecedor não encontrado.', 404, 'LINK_NOT_FOUND');
    const product = ensureExists(db, 'products', pid, 'Produto');
    const code = input.supplier_product_code === undefined ? before.supplier_product_code : text(input.supplier_product_code, 'supplier_product_code');
    const name = input.supplier_product_name === undefined ? before.supplier_product_name : text(input.supplier_product_name, 'supplier_product_name');
    const preferred = input.is_preferred === undefined ? before.is_preferred : (input.is_preferred ? 1 : 0);
    const supplierFields = supplierCostPayload(input, product, before);
    if (preferred) clearPreferredSupplierLinks(db, pid, before.id);
    db.prepare(`UPDATE product_suppliers SET supplier_product_code=?, supplier_product_name=?,
      supplier_cost_cents=?, supplier_cost_unit=?, is_preferred=?,
      updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`)
      .run(code, name, supplierFields.supplier_cost_cents, supplierFields.supplier_cost_unit, preferred, before.id);
    const after = db.prepare('SELECT * FROM product_suppliers WHERE id=?').get(before.id);
    recordSupplierCostHistory(db, before.id, before, after);
    audit(db, { entityType: 'product_supplier', entityId: before.id, action: 'update', before, after });
    return after;
  });
  return update();
}

function setSupplierProductStatus(db, supplierId, productId, active) {
  const sid = requireId(supplierId, 'Fornecedor');
  const pid = requireId(productId, 'Produto');
  const next = Boolean(active);
  const update = db.transaction(() => {
    const before = db.prepare('SELECT * FROM product_suppliers WHERE supplier_id=? AND product_id=?').get(sid, pid);
    if (!before) throw new AppError('Vínculo entre produto e fornecedor não encontrado.', 404, 'LINK_NOT_FOUND');
    if (before.is_active === Number(next)) return before;
    db.prepare(`UPDATE product_suppliers SET is_active=?, is_preferred=CASE WHEN ?=0 THEN 0 ELSE is_preferred END,
      updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).run(Number(next), Number(next), before.id);
    const after = db.prepare('SELECT * FROM product_suppliers WHERE id=?').get(before.id);
    audit(db, { entityType: 'product_supplier', entityId: before.id, action: next ? 'reactivate' : 'deactivate', before, after });
    return after;
  });
  return update();
}

function getAuditHistory(db, entityType, entityId) {
  const allowed = ['customer', 'supplier', 'product', 'product_supplier'];
  if (!allowed.includes(entityType)) throw new AppError('Tipo de histórico inválido.');
  const id = requireId(entityId, 'Identificador');
  return db.prepare(`SELECT id, entity_type, entity_id, action, before_json, after_json, reason, actor, created_at
    FROM audit_logs WHERE entity_type=? AND entity_id=? ORDER BY created_at DESC, id DESC LIMIT 100`).all(entityType, id)
    .map((row) => ({ ...row, before: row.before_json ? JSON.parse(row.before_json) : null, after: row.after_json ? JSON.parse(row.after_json) : null }));
}

function getSupplierProductHistory(db, supplierId, productId) {
  const sid = requireId(supplierId, 'Fornecedor');
  const pid = requireId(productId, 'Produto');
  const link = db.prepare('SELECT * FROM product_suppliers WHERE supplier_id=? AND product_id=?').get(sid, pid);
  if (!link) throw new AppError('Vínculo entre produto e fornecedor não encontrado.', 404, 'LINK_NOT_FOUND');
  const auditHistory = getAuditHistory(db, 'product_supplier', link.id);
  const costHistory = db.prepare(`SELECT id, field_name, old_value, new_value, reason, changed_at, actor
    FROM price_history WHERE entity_type='product_supplier' AND entity_id=? ORDER BY changed_at DESC, id DESC`).all(link.id);
  return { link, audit: auditHistory, costs: costHistory };
}

module.exports = {
  AppError,
  listCustomers, getCustomer, createCustomer, updateCustomer, setCustomerStatus,
  listSuppliers, getSupplier, createSupplier, updateSupplier, setSupplierStatus,
  listProducts, getProduct, createProduct, updateProduct, setProductStatus,
  listSupplierProducts, addProductToSupplier, updateSupplierProduct, setSupplierProductStatus,
  getAuditHistory, getSupplierProductHistory
};
