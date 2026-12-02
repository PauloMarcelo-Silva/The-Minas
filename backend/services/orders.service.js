const { AppError } = require('./catalog.service');

function requireId(value, label = 'Identificador') {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new AppError(`${label} inválido.`);
  return id;
}

function cleanText(value, label, max = 2000, required = false) {
  if (value === undefined || value === null || String(value).trim() === '') {
    if (required) throw new AppError(`Informe ${label}.`);
    return null;
  }
  const result = String(value).trim();
  if (result.length > max) throw new AppError(`${label} deve ter no máximo ${max} caracteres.`);
  return result;
}

function parseDate(value, label = 'data do pedido') {
  const raw = value ? String(value).slice(0, 10) : new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new AppError(`Informe ${label} no formato AAAA-MM-DD.`);
  const date = new Date(`${raw}T12:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw) throw new AppError(`${label} inválida.`);
  return raw;
}

function parseInteger(value, label, { min = 0, max = 1000000000, fallback = null } = {}) {
  if (value === undefined || value === null || value === '') {
    if (fallback !== null) return fallback;
    throw new AppError(`Informe ${label}.`);
  }
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < min || n > max) throw new AppError(`${label} deve ser um número inteiro válido.`);
  return n;
}

function parseMoneyCents(value, label = 'preço unitário') {
  if (value === undefined || value === null || value === '') return null;
  const raw0 = String(value).trim().replace(/^R\$\s*/i, '');
  const raw = raw0.includes(',') ? raw0.replace(/\./g, '').replace(',', '.') : raw0;
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) throw new AppError(`${label} inválido.`);
  const [whole, decimal = ''] = raw.split('.');
  return Number(whole) * 100 + Number((decimal + '00').slice(0, 2));
}

function parseKgToGrams(value, label = 'quantidade em kg', allowZero = false) {
  if (value === undefined || value === null || value === '') throw new AppError(`Informe ${label}.`);
  const raw0 = String(value).trim();
  const raw = raw0.includes(',') ? raw0.replace(',', '.') : raw0;
  if (!/^\d+(\.\d{1,3})?$/.test(raw)) throw new AppError(`${label} deve ter até três casas decimais.`);
  const [whole, decimal = ''] = raw.split('.');
  const grams = Number(whole) * 1000 + Number((decimal + '000').slice(0, 3));
  if (!Number.isSafeInteger(grams) || (allowZero ? grams < 0 : grams <= 0)) throw new AppError(`${label} deve ser ${allowZero ? 'zero ou maior' : 'maior que zero'}.`);
  return grams;
}

function searchLike(value) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  return `%${String(value).trim().replace(/[\\%_]/g, '\\$&')}%`;
}

function getCurrentPrice(db, product, unit) {
  const row = db.prepare(`SELECT price_cents FROM product_prices
    WHERE product_id=? AND unit=? AND valid_until IS NULL
    ORDER BY valid_from DESC, id DESC LIMIT 1`).get(product.id, unit);
  if (row) return Number(row.price_cents);
  if (product.sale_unit === unit && product.default_sale_price_cents !== null && product.default_sale_price_cents !== undefined) {
    return Number(product.default_sale_price_cents);
  }
  const grams = Number(product.default_weight_grams || 0);
  if (!grams) return null;
  const otherUnit = unit === 'piece' ? 'kg' : 'piece';
  const otherRow = db.prepare(`SELECT price_cents FROM product_prices
    WHERE product_id=? AND unit=? AND valid_until IS NULL
    ORDER BY valid_from DESC, id DESC LIMIT 1`).get(product.id, otherUnit);
  const other = otherRow ? Number(otherRow.price_cents) : Number(product.default_sale_price_cents || 0);
  if (!other || (product.sale_unit !== otherUnit && !otherRow)) return null;
  return unit === 'piece' ? Math.round(other * grams / 1000) : Math.round(other * 1000 / grams);
}

function normalizeItems(db, items) {
  if (!Array.isArray(items) || items.length === 0) throw new AppError('Adicione pelo menos um produto ao pedido.');
  if (items.length > 100) throw new AppError('Um pedido pode ter no máximo 100 itens.');

  return items.map((input, index) => {
    const productId = requireId(input.productId ?? input.product_id, `Produto do item ${index + 1}`);
    const product = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
    if (!product) throw new AppError(`Produto do item ${index + 1} não encontrado.`, 404, 'PRODUCT_NOT_FOUND');
    if (!product.is_active) throw new AppError(`O produto ${product.name} está inativo.`, 409, 'PRODUCT_INACTIVE');
    if (Number(product.tracks_inventory) === 0) throw new AppError(`O produto ${product.name} não controla estoque. Registre-o pela opção Venda avulsa/histórica.`, 409, 'STOCKLESS_PRODUCT_REQUIRES_MANUAL_SALE');

    const unit = String(input.unit || product.sale_unit || 'piece');
    if (!['piece', 'kg'].includes(unit)) throw new AppError(`Unidade inválida no item ${index + 1}.`);
    // A unidade escolhida no pedido é independente da modalidade padrão de venda do cadastro.
    // A conversão de preço sugerida usa o peso médio, quando disponível; a quantidade permanece na unidade solicitada.

    let quantityPieces = 0;
    let weightGrams = 0;
    if (unit === 'piece') {
      quantityPieces = parseInteger(input.quantity_pieces ?? input.quantity, `quantidade em peças do item ${index + 1}`, { min: 1 });
    } else {
      if (input.weight_grams !== undefined && input.weight_grams !== null && input.weight_grams !== '') {
        weightGrams = parseInteger(input.weight_grams, `peso do item ${index + 1}`, { min: 1 });
      } else {
        weightGrams = parseKgToGrams(input.weight_kg ?? input.quantity, `quantidade em kg do item ${index + 1}`);
      }
    }

    let unitPriceCents = parseMoneyCents(input.unit_price ?? input.quoted_unit_price, `preço do item ${index + 1}`);
    if (unitPriceCents === null) unitPriceCents = getCurrentPrice(db, product, unit);
    const notes = cleanText(input.notes, 'observação do item', 500);

    return {
      product_id: productId,
      product_name_snapshot: product.name,
      product_code_snapshot: product.code,
      quantity_pieces: quantityPieces,
      weight_grams: weightGrams,
      unit,
      quoted_unit_price_cents: unitPriceCents,
      notes
    };
  });
}

function generateOrderNumber(db, orderedAt) {
  const month = orderedAt.slice(0, 7).replace('-', '');
  const prefix = `PED-${month}-`;
  const latest = db.prepare(`SELECT order_number FROM customer_orders WHERE order_number LIKE ? ORDER BY id DESC LIMIT 1`).get(`${prefix}%`);
  const next = latest ? Number(latest.order_number.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(next).padStart(4, '0')}`;
}

function insertItems(db, orderId, items) {
  const insert = db.prepare(`INSERT INTO order_items
    (order_id, product_id, quantity_pieces, weight_grams, unit, quoted_unit_price_cents, notes, product_name_snapshot, product_code_snapshot)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const item of items) {
    insert.run(orderId, item.product_id, item.quantity_pieces, item.weight_grams, item.unit,
      item.quoted_unit_price_cents, item.notes, item.product_name_snapshot, item.product_code_snapshot);
  }
}

function lineEstimate(item) {
  if (item.quoted_unit_price_cents === null || item.quoted_unit_price_cents === undefined) return null;
  if (item.unit === 'piece') return item.quantity_pieces * item.quoted_unit_price_cents;
  return Math.round(item.weight_grams * item.quoted_unit_price_cents / 1000);
}

function getOrder(db, id) {
  const orderId = requireId(id, 'Pedido');
  const order = db.prepare(`SELECT o.*, c.name AS customer_name, c.is_active AS customer_is_active
    FROM customer_orders o JOIN customers c ON c.id=o.customer_id WHERE o.id=?`).get(orderId);
  if (!order) throw new AppError('Pedido não encontrado.', 404, 'ORDER_NOT_FOUND');
  const items = db.prepare(`SELECT oi.*, COALESCE(oi.product_name_snapshot,p.name) AS product_name,
      COALESCE(oi.product_code_snapshot,p.code) AS product_code, p.sale_mode
    FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE oi.order_id=? ORDER BY oi.id`).all(orderId)
    .map((item) => ({ ...item, estimated_total_cents: lineEstimate(item) }));
  const estimatedTotalCents = items.every((item) => item.estimated_total_cents !== null)
    ? items.reduce((sum, item) => sum + item.estimated_total_cents, 0)
    : null;
  const reservations = db.prepare(`SELECT r.* FROM order_reservations r
    JOIN order_items oi ON oi.id=r.order_item_id WHERE oi.order_id=? ORDER BY r.id`).all(orderId);
  const history = db.prepare('SELECT * FROM order_status_history WHERE order_id=? ORDER BY changed_at DESC, id DESC').all(orderId);
  return { ...order, items, estimated_total_cents: estimatedTotalCents, price_incomplete: estimatedTotalCents === null, reservations, status_history: history };
}

function listOrders(db, query = {}) {
  const status = query.status || 'all';
  const allowed = ['all', 'draft', 'confirmed', 'partially_delivered', 'delivered', 'cancelled'];
  if (!allowed.includes(status)) throw new AppError('Filtro de situação do pedido inválido.');
  const like = searchLike(query.q);
  const customerId = query.customerId || query.customer_id ? requireId(query.customerId || query.customer_id, 'Cliente') : null;
  const from = query.from ? parseDate(query.from, 'data inicial') : null;
  const to = query.to ? parseDate(query.to, 'data final') : null;
  if (from && to && from > to) throw new AppError('A data inicial não pode ser posterior à data final.');
  return db.prepare(`SELECT o.id, o.order_number, o.customer_id, c.name AS customer_name, o.ordered_at,
      COALESCE(o.expected_delivery_date,o.ordered_at) AS expected_delivery_date,
      o.status, o.created_at, COUNT(oi.id) AS item_count,
      CASE WHEN SUM(CASE WHEN oi.quoted_unit_price_cents IS NULL THEN 1 ELSE 0 END)>0 THEN NULL
        ELSE SUM(CASE WHEN oi.unit='piece' THEN oi.quantity_pieces*oi.quoted_unit_price_cents
          ELSE CAST((oi.weight_grams*oi.quoted_unit_price_cents+500)/1000 AS INTEGER) END) END AS estimated_total_cents
    FROM customer_orders o JOIN customers c ON c.id=o.customer_id
    LEFT JOIN order_items oi ON oi.order_id=o.id
    WHERE (?='all' OR o.status=?)
      AND o.origin='customer_order'
      AND NOT EXISTS (SELECT 1 FROM record_voids rv WHERE rv.entity_type='order' AND rv.entity_id=o.id)
      AND (? IS NULL OR o.order_number LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\')
      AND (? IS NULL OR date(COALESCE(o.expected_delivery_date,o.ordered_at))>=date(?))
      AND (? IS NULL OR date(COALESCE(o.expected_delivery_date,o.ordered_at))<=date(?))
      AND (? IS NULL OR o.customer_id=?)
    GROUP BY o.id ORDER BY COALESCE(o.expected_delivery_date,o.ordered_at) DESC, o.id DESC`).all(status, status, like, like, like, from, from, to, to, customerId, customerId);
}

function createOrder(db, input) {
  const customerId = requireId(input.customerId ?? input.customer_id, 'Cliente');
  const customer = db.prepare('SELECT * FROM customers WHERE id=?').get(customerId);
  if (!customer) throw new AppError('Cliente não encontrado.', 404, 'CUSTOMER_NOT_FOUND');
  if (!customer.is_active) throw new AppError('Não é possível criar pedido para cliente inativo.', 409, 'CUSTOMER_INACTIVE');
  const expectedDeliveryDate = parseDate(input.expected_delivery_date || input.expectedDeliveryDate || input.ordered_at || input.orderedAt, 'data prevista de entrega');
  // ordered_at é mantido como espelho legado para compatibilidade com integrações antigas.
  const orderedAt = expectedDeliveryDate;
  const notes = cleanText(input.notes, 'observações', 2000);
  const items = normalizeItems(db, input.items);

  const create = db.transaction(() => {
    const orderNumber = generateOrderNumber(db, expectedDeliveryDate);
    const result = db.prepare(`INSERT INTO customer_orders (order_number, customer_id, ordered_at, expected_delivery_date, status, notes)
      VALUES (?, ?, ?, ?, 'draft', ?)`).run(orderNumber, customerId, orderedAt, expectedDeliveryDate, notes);
    const orderId = Number(result.lastInsertRowid);
    insertItems(db, orderId, items);
    db.prepare(`INSERT INTO order_status_history (order_id, from_status, to_status, notes) VALUES (?, NULL, 'draft', 'Pedido criado')`).run(orderId);
    const after = getOrder(db, orderId);
    db.prepare(`INSERT INTO audit_logs (entity_type, entity_id, action, after_json, reason)
      VALUES ('customer_order', ?, 'create', ?, 'Criação de pedido')`).run(orderId, JSON.stringify(after));
    return after;
  });
  return create();
}

function updateOrder(db, id, input) {
  const orderId = requireId(id, 'Pedido');
  const before = getOrder(db, orderId);
  if (before.status !== 'draft') throw new AppError('Somente pedidos em rascunho podem ser editados.', 409, 'ORDER_NOT_EDITABLE');
  const customerId = input.customerId !== undefined || input.customer_id !== undefined
    ? requireId(input.customerId ?? input.customer_id, 'Cliente') : before.customer_id;
  const customer = db.prepare('SELECT * FROM customers WHERE id=?').get(customerId);
  if (!customer || !customer.is_active) throw new AppError('Selecione um cliente ativo.', 400, 'CUSTOMER_INVALID');
  const expectedDeliveryDate = input.expected_delivery_date || input.expectedDeliveryDate || input.ordered_at || input.orderedAt
    ? parseDate(input.expected_delivery_date || input.expectedDeliveryDate || input.ordered_at || input.orderedAt, 'data prevista de entrega')
    : (before.expected_delivery_date || before.ordered_at);
  const orderedAt = expectedDeliveryDate; // espelho legado; a data real do cadastro é created_at.
  const notes = input.notes === undefined ? before.notes : cleanText(input.notes, 'observações', 2000);
  const items = input.items === undefined ? before.items.map((item) => ({
    product_id: item.product_id, unit: item.unit,
    quantity_pieces: item.quantity_pieces, weight_grams: item.weight_grams,
    unit_price: item.quoted_unit_price_cents === null ? null : (item.quoted_unit_price_cents / 100).toFixed(2), notes: item.notes
  })) : input.items;
  const normalized = normalizeItems(db, items);

  const update = db.transaction(() => {
    db.prepare(`UPDATE customer_orders SET customer_id=?, ordered_at=?, expected_delivery_date=?, notes=?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`)
      .run(customerId, orderedAt, expectedDeliveryDate, notes, orderId);
    db.prepare('DELETE FROM order_items WHERE order_id=?').run(orderId);
    insertItems(db, orderId, normalized);
    const after = getOrder(db, orderId);
    db.prepare(`INSERT INTO audit_logs (entity_type, entity_id, action, before_json, after_json, reason)
      VALUES ('customer_order', ?, 'update', ?, ?, 'Edição de pedido em rascunho')`)
      .run(orderId, JSON.stringify(before), JSON.stringify(after));
    return after;
  });
  return update();
}

function changeOrderStatus(db, id, nextStatus, reason = null) {
  const orderId = requireId(id, 'Pedido');
  if (!['confirmed', 'cancelled'].includes(nextStatus)) throw new AppError('Situação de destino inválida.');
  const update = db.transaction(() => {
    const before = getOrder(db, orderId);
    if (nextStatus === 'confirmed') {
      if (before.status !== 'draft') throw new AppError('Somente pedidos em rascunho podem ser confirmados.', 409, 'ORDER_INVALID_TRANSITION');
      if (before.items.length === 0) throw new AppError('O pedido precisa ter pelo menos um item.');
      if (before.customer_is_active !== 1) throw new AppError('O cliente está inativo e não pode confirmar pedidos.', 409, 'CUSTOMER_INACTIVE');
      const reserve = db.prepare(`INSERT INTO order_reservations
        (order_item_id, stock_lot_id, stock_unit_id, quantity_pieces, weight_grams, status, allocation_status)
        VALUES (?, NULL, NULL, ?, ?, 'active', 'pending_stock')`);
      for (const item of before.items) reserve.run(item.id, item.quantity_pieces, item.weight_grams);
      db.prepare(`UPDATE customer_orders SET status='confirmed', confirmed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),
        updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).run(orderId);
    } else {
      if (!['draft', 'confirmed'].includes(before.status)) throw new AppError('Este pedido não pode ser cancelado nesta situação.', 409, 'ORDER_INVALID_TRANSITION');
      db.prepare(`UPDATE order_reservations SET status='released', released_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id=?) AND status='active'`).run(orderId);
      db.prepare(`UPDATE customer_orders SET status='cancelled', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).run(orderId);
    }
    db.prepare(`INSERT INTO order_status_history (order_id, from_status, to_status, notes) VALUES (?, ?, ?, ?)`)
      .run(orderId, before.status, nextStatus, cleanText(reason, 'motivo', 500) || (nextStatus === 'confirmed' ? 'Pedido confirmado; demanda reservada aguardando alocação física do estoque' : 'Pedido cancelado'));
    const after = getOrder(db, orderId);
    db.prepare(`INSERT INTO audit_logs (entity_type, entity_id, action, before_json, after_json, reason)
      VALUES ('customer_order', ?, ?, ?, ?, ?)`)
      .run(orderId, nextStatus === 'confirmed' ? 'confirm' : 'cancel', JSON.stringify(before), JSON.stringify(after), reason || null);
    return after;
  });
  return update();
}

function getReplenishmentSetting(db, productId, unit) {
  return db.prepare(`SELECT * FROM product_replenishment_settings WHERE product_id=? AND unit=? AND is_active=1`).get(productId, unit) || null;
}

function upsertReplenishmentSetting(db, productId, input) {
  const id = requireId(productId, 'Produto');
  const product = db.prepare('SELECT * FROM products WHERE id=?').get(id);
  if (!product) throw new AppError('Produto não encontrado.', 404, 'PRODUCT_NOT_FOUND');
  const unit = String(input.unit || '');
  if (!['piece', 'kg'].includes(unit)) throw new AppError('Unidade deve ser peça ou kg.');
  const method = String(input.method || 'fixed');
  if (!['fixed', 'percentage'].includes(method)) throw new AppError('Método de estoque adicional inválido.');
  let fixedQuantity = 0;
  let percentageBasisPoints = 0;
  if (method === 'fixed') {
    if (unit === 'piece') fixedQuantity = parseInteger(input.fixed_quantity, 'quantidade adicional em peças', { min: 0, fallback: 0 });
    else { const rawFixed = input.fixed_quantity_kg ?? input.fixed_quantity; fixedQuantity = rawFixed === undefined || rawFixed === null || rawFixed === '' ? 0 : parseKgToGrams(rawFixed, 'estoque adicional em kg', true); }
  } else {
    const raw = input.percentage ?? (Number(input.percentage_basis_points || 0) / 100);
    const normalized = String(raw).replace(',', '.');
    if (!/^\d+(\.\d{1,2})?$/.test(normalized)) throw new AppError('Percentual inválido. Use até duas casas decimais.');
    const [whole, decimal = ''] = normalized.split('.');
    percentageBasisPoints = Number(whole) * 100 + Number((decimal + '00').slice(0, 2));
    if (percentageBasisPoints < 0 || percentageBasisPoints > 100000) throw new AppError('Percentual deve ficar entre 0% e 1000%.');
  }
  const save = db.transaction(() => {
    const before = getReplenishmentSetting(db, id, unit);
    db.prepare(`INSERT INTO product_replenishment_settings (product_id, unit, method, fixed_quantity, percentage_basis_points, is_active)
      VALUES (?, ?, ?, ?, ?, 1)
      ON CONFLICT(product_id, unit) DO UPDATE SET method=excluded.method, fixed_quantity=excluded.fixed_quantity,
        percentage_basis_points=excluded.percentage_basis_points, is_active=1, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`)
      .run(id, unit, method, fixedQuantity, percentageBasisPoints);
    const after = getReplenishmentSetting(db, id, unit);
    db.prepare(`INSERT INTO audit_logs (entity_type, entity_id, action, before_json, after_json, reason)
      VALUES ('product_replenishment', ?, ?, ?, ?, 'Configuração de estoque adicional')`)
      .run(id, before ? 'update' : 'create', before ? JSON.stringify(before) : null, JSON.stringify(after));
    return after;
  });
  return save();
}

function getConsolidation(db, query = {}) {
  const from = query.from ? parseDate(query.from, 'data inicial') : null;
  const to = query.to ? parseDate(query.to, 'data final') : null;
  if (from && to && from > to) throw new AppError('A data inicial não pode ser posterior à data final.');
  const includeDrafts = query.includeDrafts === '1' || query.includeDrafts === 'true' || query.includeDrafts === true;
  const statuses = includeDrafts ? "('draft','confirmed')" : "('confirmed')";
  const rows = db.prepare(`SELECT oi.product_id, oi.unit, p.name AS product_name, p.code AS product_code,
      SUM(oi.quantity_pieces) AS demand_pieces, SUM(oi.weight_grams) AS demand_weight_grams,
      COUNT(DISTINCT o.id) AS order_count, COUNT(DISTINCT o.customer_id) AS customer_count,
      GROUP_CONCAT(DISTINCT c.name) AS customer_names
    FROM order_items oi JOIN customer_orders o ON o.id=oi.order_id
    JOIN products p ON p.id=oi.product_id JOIN customers c ON c.id=o.customer_id
    WHERE o.status IN ${statuses}
      AND o.origin='customer_order' AND p.tracks_inventory=1
      AND NOT EXISTS (SELECT 1 FROM record_voids rv WHERE rv.entity_type='order' AND rv.entity_id=o.id)
      AND (? IS NULL OR date(COALESCE(o.expected_delivery_date,o.ordered_at))>=date(?))
      AND (? IS NULL OR date(COALESCE(o.expected_delivery_date,o.ordered_at))<=date(?))
    GROUP BY oi.product_id, oi.unit ORDER BY p.name COLLATE NOCASE, oi.unit`).all(from, from, to, to);

  return rows.map((row) => {
    const unit = row.unit;
    const demand = unit === 'piece' ? row.demand_pieces : row.demand_weight_grams;
    // Fonte física única da Etapa 6: saldos por produto/unidade, sem misturar kg com peças.
    const stock = db.prepare(`SELECT COALESCE(SUM(CASE WHEN unit='piece' THEN quantity ELSE 0 END),0) AS pieces,
      COALESCE(SUM(CASE WHEN unit='kg' THEN quantity ELSE 0 END),0) AS grams
      FROM inventory_balances WHERE product_id=?`).get(row.product_id);
    const allocated = db.prepare(`SELECT COALESCE(SUM(r.quantity_pieces),0) AS pieces, COALESCE(SUM(r.weight_grams),0) AS grams
      FROM order_reservations r JOIN order_items oi ON oi.id=r.order_item_id
      WHERE oi.product_id=? AND r.status='active' AND r.stock_lot_id IS NOT NULL`).get(row.product_id);
    const pending = db.prepare(`SELECT COALESCE(SUM(MAX(pi.quantity_pieces-pi.received_pieces,0)),0) AS pieces,
        COALESCE(SUM(MAX(pi.weight_grams-pi.received_weight_grams,0)),0) AS grams
      FROM purchase_items pi JOIN purchase_orders po ON po.id=pi.purchase_order_id
      WHERE pi.product_id=? AND po.status IN ('planned','placed','in_transit','partially_received')`).get(row.product_id);
    const stockAvailable = unit === 'piece' ? Math.max(0, stock.pieces - allocated.pieces) : Math.max(0, stock.grams - allocated.grams);
    const pendingPurchase = unit === 'piece' ? pending.pieces : pending.grams;
    const setting = getReplenishmentSetting(db, row.product_id, unit);
    const additional = !setting ? 0 : setting.method === 'fixed'
      ? setting.fixed_quantity
      : Math.ceil(demand * setting.percentage_basis_points / 10000);
    const suggested = Math.max(0, demand + additional - stockAvailable - pendingPurchase);
    return {
      product_id: row.product_id, product_name: row.product_name, product_code: row.product_code,
      unit, demand, order_count: row.order_count, customer_count: row.customer_count,
      customer_names: row.customer_names,
      stock_available: stockAvailable, pending_purchase: pendingPurchase,
      additional_stock: additional, suggested_to_buy: suggested,
      replenishment_setting: setting
    };
  });
}

function parseMonthYear(query = {}) {
  const now = new Date();
  const month = Number(query.month || (now.getMonth() + 1));
  const year = Number(query.year || now.getFullYear());
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new AppError('Mês inválido.');
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new AppError('Ano deve estar entre 2000 e 2100.');
  const from = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const to = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { month, year, from, to };
}

function resolveProductSupplier(db, productId) {
  const links = db.prepare(`SELECT s.id AS supplier_id,s.name AS supplier_name,ps.is_preferred
    FROM product_suppliers ps JOIN suppliers s ON s.id=ps.supplier_id
    WHERE ps.product_id=? AND ps.is_active=1 AND s.is_active=1
    ORDER BY ps.is_preferred DESC,s.name COLLATE NOCASE`).all(productId);
  if (links.length === 1) return { supplier_id: links[0].supplier_id, supplier_name: links[0].supplier_name, supplier_candidates: links };
  const preferred = links.filter((row) => Number(row.is_preferred) === 1);
  if (preferred.length === 1) return { supplier_id: preferred[0].supplier_id, supplier_name: preferred[0].supplier_name, supplier_candidates: links };
  if (links.length === 0) return { supplier_id: null, supplier_name: 'Sem fornecedor vinculado', supplier_candidates: [] };
  return { supplier_id: null, supplier_name: 'Definir fornecedor preferencial', supplier_candidates: links };
}

function getMonthlyConsolidation(db, query = {}) {
  const period = parseMonthYear(query);
  const rows = db.prepare(`SELECT oi.product_id,oi.unit,p.name AS product_name,p.code AS product_code,
      p.default_weight_grams,
      SUM(oi.quantity_pieces) AS requested_pieces,
      SUM(oi.weight_grams) AS requested_weight_grams,
      SUM(CASE WHEN oi.unit='piece' THEN oi.quantity_pieces ELSE 0 END) AS unit_pieces,
      SUM(CASE WHEN oi.unit='kg' THEN oi.weight_grams ELSE 0 END) AS unit_grams,
      SUM(CASE WHEN oi.quoted_unit_price_cents IS NULL THEN 1 ELSE 0 END) AS unpriced_item_count,
      SUM(CASE WHEN oi.quoted_unit_price_cents IS NULL THEN 0
        WHEN oi.unit='piece' THEN oi.quantity_pieces*oi.quoted_unit_price_cents
        ELSE CAST((oi.weight_grams*oi.quoted_unit_price_cents+500)/1000 AS INTEGER) END) AS estimated_revenue_cents,
      COUNT(DISTINCT o.id) AS order_count,COUNT(DISTINCT o.customer_id) AS customer_count,
      GROUP_CONCAT(DISTINCT c.name) AS customer_names,
      COALESCE(SUM(CASE WHEN oi.unit='piece' THEN COALESCE(delivered.delivered_pieces,0) ELSE 0 END),0) AS delivered_pieces,
      COALESCE(SUM(CASE WHEN oi.unit='kg' THEN COALESCE(delivered.delivered_grams,0) ELSE 0 END),0) AS delivered_weight_grams
    FROM order_items oi
    JOIN customer_orders o ON o.id=oi.order_id
    JOIN products p ON p.id=oi.product_id
    JOIN customers c ON c.id=o.customer_id
    LEFT JOIN (
      SELECT di.order_item_id,
        SUM(CASE WHEN di.unit='piece' THEN di.quantity_pieces ELSE 0 END) AS delivered_pieces,
        SUM(CASE WHEN di.unit='kg' THEN di.weight_grams ELSE 0 END) AS delivered_grams
      FROM delivery_items di JOIN deliveries d ON d.id=di.delivery_id
      WHERE d.status='confirmed'
      GROUP BY di.order_item_id
    ) delivered ON delivered.order_item_id=oi.id
    WHERE o.status<>'cancelled' AND o.origin='customer_order' AND p.tracks_inventory=1
      AND NOT EXISTS (SELECT 1 FROM record_voids rv WHERE rv.entity_type='order' AND rv.entity_id=o.id)
      AND date(COALESCE(o.expected_delivery_date,o.ordered_at)) BETWEEN date(?) AND date(?)
    GROUP BY oi.product_id,oi.unit
    ORDER BY p.name COLLATE NOCASE,oi.unit`).all(period.from, period.to);

  const items = rows.map((row) => {
    const supplier = resolveProductSupplier(db, row.product_id);
    const unit = row.unit;
    const requested = unit === 'piece' ? Number(row.unit_pieces) : Number(row.unit_grams);
    const delivered = unit === 'piece' ? Number(row.delivered_pieces) : Number(row.delivered_weight_grams);
    const outstanding = Math.max(0, requested - delivered);
    const stock = db.prepare(`SELECT COALESCE(SUM(CASE WHEN unit='piece' THEN quantity ELSE 0 END),0) AS pieces,
      COALESCE(SUM(CASE WHEN unit='kg' THEN quantity ELSE 0 END),0) AS grams
      FROM inventory_balances WHERE product_id=?`).get(row.product_id);
    const allocated = db.prepare(`SELECT COALESCE(SUM(r.quantity_pieces),0) AS pieces,COALESCE(SUM(r.weight_grams),0) AS grams
      FROM order_reservations r JOIN order_items oi ON oi.id=r.order_item_id
      WHERE oi.product_id=? AND r.status='active' AND r.stock_lot_id IS NOT NULL`).get(row.product_id);
    const pending = db.prepare(`SELECT COALESCE(SUM(MAX(pi.quantity_pieces-pi.received_pieces,0)),0) AS pieces,
      COALESCE(SUM(MAX(pi.weight_grams-pi.received_weight_grams,0)),0) AS grams
      FROM purchase_items pi JOIN purchase_orders po ON po.id=pi.purchase_order_id
      WHERE pi.product_id=? AND po.status IN ('planned','placed','in_transit','partially_received')`).get(row.product_id);
    const stockAvailable = unit === 'piece'
      ? Math.max(0, Number(stock.pieces) - Number(allocated.pieces))
      : Math.max(0, Number(stock.grams) - Number(allocated.grams));
    const pendingPurchase = unit === 'piece' ? Number(pending.pieces) : Number(pending.grams);
    const setting = getReplenishmentSetting(db, row.product_id, unit);
    const additional = !setting ? 0 : setting.method === 'fixed'
      ? Number(setting.fixed_quantity)
      : Math.ceil(requested * Number(setting.percentage_basis_points) / 10000);
    const suggested = Math.max(0, outstanding + additional - stockAvailable - pendingPurchase);
    const defaultWeight = Number(row.default_weight_grams || 0);
    return {
      product_id: Number(row.product_id), product_name: row.product_name, product_code: row.product_code,
      unit, requested_quantity: requested, delivered_quantity: delivered, outstanding_quantity: outstanding,
      requested_pieces: Number(row.requested_pieces || 0), requested_weight_grams: Number(row.requested_weight_grams || 0),
      delivered_pieces: Number(row.delivered_pieces || 0), delivered_weight_grams: Number(row.delivered_weight_grams || 0),
      estimated_weight_from_pieces_grams: unit === 'piece' && defaultWeight ? Number(row.unit_pieces) * defaultWeight : 0,
      estimated_pieces_from_weight: unit === 'kg' && defaultWeight ? Math.round(Number(row.unit_grams) / defaultWeight) : null,
      default_weight_grams: defaultWeight || null,
      order_count: Number(row.order_count), customer_count: Number(row.customer_count), customer_names: row.customer_names,
      estimated_revenue_cents: Number(row.estimated_revenue_cents || 0), unpriced_item_count: Number(row.unpriced_item_count || 0),
      stock_available: stockAvailable, pending_purchase: pendingPurchase, additional_stock: additional,
      suggested_to_buy: suggested, replenishment_setting: setting,
      supplier_id: supplier.supplier_id, supplier_name: supplier.supplier_name,
      supplier_candidates: supplier.supplier_candidates
    };
  });

  const supplierMap = new Map();
  for (const item of items) {
    const key = item.supplier_id === null ? 'unassigned' : String(item.supplier_id);
    if (!supplierMap.has(key)) supplierMap.set(key, {
      supplier_id: item.supplier_id, supplier_name: item.supplier_name,
      supplier_candidates: item.supplier_candidates, items: [],
      estimated_revenue_cents: 0, requested_pieces: 0, requested_weight_grams: 0,
      suggested_pieces: 0, suggested_weight_grams: 0, unpriced_item_count: 0
    });
    const group = supplierMap.get(key);
    group.items.push(item);
    group.estimated_revenue_cents += item.estimated_revenue_cents;
    group.requested_pieces += item.requested_pieces;
    group.requested_weight_grams += item.requested_weight_grams;
    if (item.unit === 'piece') group.suggested_pieces += item.suggested_to_buy;
    else group.suggested_weight_grams += item.suggested_to_buy;
    group.unpriced_item_count += item.unpriced_item_count;
  }
  const suppliers = [...supplierMap.values()].sort((a,b) => {
    if (a.supplier_id === null) return 1;
    if (b.supplier_id === null) return -1;
    return a.supplier_name.localeCompare(b.supplier_name,'pt-BR');
  });
  const summary = items.reduce((acc,item) => {
    acc.order_count = Math.max(acc.order_count,item.order_count);
    acc.estimated_revenue_cents += item.estimated_revenue_cents;
    acc.unpriced_item_count += item.unpriced_item_count;
    acc.requested_pieces += item.requested_pieces;
    acc.requested_weight_grams += item.requested_weight_grams;
    acc.estimated_weight_from_pieces_grams += item.estimated_weight_from_pieces_grams;
    if (item.estimated_pieces_from_weight !== null) acc.estimated_pieces_from_weight += item.estimated_pieces_from_weight;
    return acc;
  }, { order_count: 0, estimated_revenue_cents: 0, unpriced_item_count: 0, requested_pieces: 0, requested_weight_grams: 0, estimated_weight_from_pieces_grams: 0, estimated_pieces_from_weight: 0 });
  const customerCount = Number(db.prepare(`SELECT COUNT(DISTINCT customer_id) AS total FROM customer_orders o
    WHERE o.status<>'cancelled' AND o.origin='customer_order' AND NOT EXISTS (SELECT 1 FROM record_voids rv WHERE rv.entity_type='order' AND rv.entity_id=o.id)
      AND date(COALESCE(o.expected_delivery_date,o.ordered_at)) BETWEEN date(?) AND date(?)`).get(period.from,period.to).total);
  const orderCount = Number(db.prepare(`SELECT COUNT(*) AS total FROM customer_orders o
    WHERE o.status<>'cancelled' AND o.origin='customer_order' AND NOT EXISTS (SELECT 1 FROM record_voids rv WHERE rv.entity_type='order' AND rv.entity_id=o.id)
      AND date(COALESCE(o.expected_delivery_date,o.ordered_at)) BETWEEN date(?) AND date(?)`).get(period.from,period.to).total);
  summary.order_count = orderCount;
  summary.customer_count = customerCount;
  summary.product_unit_lines = items.length;
  return { ...period, summary, items, suppliers };
}

function buildMonthlySupplierDocument(db, supplierId, query = {}) {
  const id = requireId(supplierId, 'Fornecedor');
  const consolidation = getMonthlyConsolidation(db, query);
  const group = consolidation.suppliers.find((row) => row.supplier_id === id);
  if (!group) throw new AppError('Não há produtos deste fornecedor na consolidação do mês.', 404, 'SUPPLIER_MONTHLY_ORDER_NOT_FOUND');
  const monthLabel = `${String(consolidation.month).padStart(2,'0')}/${consolidation.year}`;
  const toBuy = group.items.filter(item => item.suggested_to_buy > 0);
  const totalPieces = toBuy.filter(item=>item.unit==='piece').reduce((sum,item)=>sum+item.suggested_to_buy,0);
  const totalWeightGrams = toBuy.filter(item=>item.unit==='kg').reduce((sum,item)=>sum+item.suggested_to_buy,0);
  const lines = [
    'DE MINAS - PEDIDO CONSOLIDADO AO FORNECEDOR',
    `Fornecedor: ${group.supplier_name}`,
    `Mês de referência: ${monthLabel}`,
    `Período previsto: ${consolidation.from} a ${consolidation.to}`,
    '', 'PRODUTOS PARA SOLICITAR'
  ];
  if (!toBuy.length) {
    lines.push('Nenhum item necessita compra adicional neste mês considerando o estoque livre e as compras pendentes.');
  } else {
    for (const item of toBuy) {
      const quantityText = item.unit === 'piece'
        ? `${item.suggested_to_buy} peça(s)`
        : `${(item.suggested_to_buy/1000).toLocaleString('pt-BR',{minimumFractionDigits:3,maximumFractionDigits:3})} kg`;
      lines.push(`${item.product_name}${item.product_code ? ` [${item.product_code}]` : ''}`);
      lines.push(`  Quantidade a solicitar: ${quantityText}`);
      if (item.default_weight_grams && item.unit === 'piece') {
        lines.push(`  Peso estimado: ${(item.suggested_to_buy*item.default_weight_grams/1000).toLocaleString('pt-BR',{minimumFractionDigits:3,maximumFractionDigits:3})} kg`);
      }
      if (item.default_weight_grams && item.unit === 'kg') {
        lines.push(`  Peças estimadas: ${Math.round(item.suggested_to_buy/item.default_weight_grams)}`);
      }
      lines.push('');
    }
  }
  lines.push(`Total para solicitar: ${totalPieces} peça(s) · ${(totalWeightGrams/1000).toLocaleString('pt-BR',{minimumFractionDigits:3,maximumFractionDigits:3})} kg`);
  lines.push('');
  lines.push('Documento de planejamento gerado a partir dos pedidos dos clientes, estoque livre e compras pendentes. Confirmar disponibilidade e condições comerciais com o fornecedor.');
  const slug = String(group.supplier_name).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9 -]/g,'').trim().replace(/\s+/g,'-').slice(0,60) || 'Fornecedor';
  return { supplier_id: id, supplier_name: group.supplier_name, month: consolidation.month, year: consolidation.year,
    filename_base: `${consolidation.year}-${String(consolidation.month).padStart(2,'0')}_${slug}_pedido`,
    text: lines.join('\n'), estimated_revenue_cents: group.estimated_revenue_cents, item_count: toBuy.length };
}

module.exports = {
  createOrder, listOrders, getOrder, updateOrder, changeOrderStatus,
  getConsolidation, upsertReplenishmentSetting, getMonthlyConsolidation, buildMonthlySupplierDocument
};
