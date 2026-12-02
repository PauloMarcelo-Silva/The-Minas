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

function parseDate(value, label = 'data') {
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

function parseMoneyCents(value, label = 'valor') {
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

function generatePurchaseNumber(db, orderedAt) {
  const month = orderedAt.slice(0, 7).replace('-', '');
  const prefix = `CMP-${month}-`;
  const latest = db.prepare(`SELECT purchase_number FROM purchase_orders WHERE purchase_number LIKE ? ORDER BY id DESC LIMIT 1`).get(`${prefix}%`);
  const next = latest ? Number(latest.purchase_number.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(next).padStart(4, '0')}`;
}

function generateReceiptNumber(db, receivedAt) {
  const month = receivedAt.slice(0, 7).replace('-', '');
  const prefix = `REC-${month}-`;
  const latest = db.prepare(`SELECT receipt_number FROM purchase_receipts WHERE receipt_number LIKE ? ORDER BY id DESC LIMIT 1`).get(`${prefix}%`);
  const next = latest ? Number(latest.receipt_number.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(next).padStart(4, '0')}`;
}

function getSupplier(db, id) {
  const supplierId = requireId(id, 'Fornecedor');
  const supplier = db.prepare('SELECT * FROM suppliers WHERE id=?').get(supplierId);
  if (!supplier) throw new AppError('Fornecedor não encontrado.', 404, 'SUPPLIER_NOT_FOUND');
  return supplier;
}

function getProduct(db, id) {
  const productId = requireId(id, 'Produto');
  const product = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
  if (!product) throw new AppError('Produto não encontrado.', 404, 'PRODUCT_NOT_FOUND');
  return product;
}

function getSupplierLink(db, supplierId, productId, allowInactive = false) {
  const row = db.prepare(`SELECT ps.*, p.name AS product_name, p.code AS product_code, p.sale_mode, p.sale_unit,
      p.default_weight_grams, p.standard_cost_cents, p.cost_basis, p.purchase_unit, p.default_sale_price_cents
    FROM product_suppliers ps
    JOIN products p ON p.id=ps.product_id
    WHERE ps.supplier_id=? AND ps.product_id=?`).get(supplierId, productId);
  if (!row) throw new AppError('O produto selecionado não está vinculado a este fornecedor.', 409, 'SUPPLIER_PRODUCT_NOT_LINKED');
  if (!allowInactive && (!row.is_active || !db.prepare('SELECT is_active FROM products WHERE id=?').get(productId).is_active)) {
    throw new AppError('O vínculo do produto com este fornecedor está inativo.', 409, 'SUPPLIER_PRODUCT_INACTIVE');
  }
  return row;
}

// Preço de compra em unidade diferente da unidade de venda; nunca confundir
// custo/kg com custo/peça. A conversão usa o peso médio cadastrado.
function convertUnitCost(priceCents, from, to, grams) {
  if (priceCents === null || priceCents === undefined) return null;
  if (from === to) return priceCents;
  if (!grams) return null;
  if (from === 'kg' && to === 'piece') return Math.round(priceCents * grams / 1000);
  if (from === 'piece' && to === 'kg') return Math.round(priceCents * 1000 / grams);
  return null;
}
function unitCostDefault(link, unit) {
  if (link.supplier_cost_cents !== null && link.supplier_cost_cents !== undefined) {
    return convertUnitCost(link.supplier_cost_cents, link.supplier_cost_unit || link.cost_basis || unit, unit, link.default_weight_grams);
  }
  if (link.standard_cost_cents !== null && link.standard_cost_cents !== undefined)
    return convertUnitCost(link.standard_cost_cents, link.cost_basis || unit, unit, link.default_weight_grams);
  return 0;
}

function computeItemSubtotal(item) {
  if (item.unit === 'piece') return item.quantity_pieces * item.unit_cost_cents;
  return Math.round(item.weight_grams * item.unit_cost_cents / 1000);
}

function normalizePurchaseItems(db, supplierId, items) {
  if (!Array.isArray(items) || items.length === 0) throw new AppError('Adicione pelo menos um produto à compra.');
  if (items.length > 100) throw new AppError('Uma compra pode ter no máximo 100 itens.');

  return items.map((input, index) => {
    const productId = requireId(input.productId ?? input.product_id, `Produto do item ${index + 1}`);
    const product = getProduct(db, productId);
    if (Number(product.tracks_inventory) === 0) throw new AppError(`O produto ${product.name} não controla estoque e não pode entrar em uma compra.`, 409, 'STOCKLESS_PRODUCT_PURCHASE_BLOCKED');
    const link = getSupplierLink(db, supplierId, productId);
    const unit = String(input.unit || product.purchase_unit || product.sale_unit || 'piece');
    if (!['piece', 'kg'].includes(unit)) throw new AppError(`Unidade inválida no item ${index + 1}.`);

    let quantityPieces = 0;
    let weightGrams = 0;
    if (unit === 'piece') {
      quantityPieces = parseInteger(input.quantity_pieces ?? input.quantity, `quantidade em peças do item ${index + 1}`, { min: 1 });
      if ((product.sale_mode === 'kg' || product.sale_unit === 'kg') && !product.default_weight_grams) {
        // permitido: compra por peça sem peso padrão, sem peso total no pedido.
      }
    } else {
      weightGrams = input.weight_grams !== undefined && input.weight_grams !== null && input.weight_grams !== ''
        ? parseInteger(input.weight_grams, `peso do item ${index + 1}`, { min: 1 })
        : parseKgToGrams(input.weight_kg ?? input.quantity, `quantidade em kg do item ${index + 1}`);
    }

    let unitCostCents = parseMoneyCents(input.unit_cost ?? input.unit_cost_cents, `custo do item ${index + 1}`);
    if (unitCostCents === null) unitCostCents = unitCostDefault(link, unit);
    if (unitCostCents === null) throw new AppError(`Informe o custo por ${unit === 'piece' ? 'peça' : 'kg'} do item ${index + 1}: sem peso padrão não é possível converter o custo cadastrado na outra unidade.`);
    const notes = cleanText(input.notes, 'observação do item', 500);

    return {
      product_id: productId,
      product_name: product.name,
      product_code: product.code,
      supplier_product_code: link.supplier_product_code,
      quantity_pieces: quantityPieces,
      weight_grams: weightGrams,
      unit,
      unit_cost_cents: unitCostCents,
      subtotal_cents: unit === 'piece' ? quantityPieces * unitCostCents : Math.round(weightGrams * unitCostCents / 1000),
      notes,
      estimated_piece_count: unit === 'kg' && product.default_weight_grams ? Math.max(1, Math.round(weightGrams / product.default_weight_grams)) : null
    };
  });
}

function normalizeReceiptItems(db, purchaseId, items) {
  if (!Array.isArray(items) || items.length === 0) throw new AppError('Informe pelo menos um item recebido.');
  const purchaseItems = db.prepare(`SELECT pi.*, p.name AS product_name
    FROM purchase_items pi JOIN products p ON p.id=pi.product_id
    WHERE pi.purchase_order_id=? ORDER BY pi.id`).all(purchaseId);
  const map = new Map(purchaseItems.map((item) => [item.id, item]));
  return items.map((input, index) => {
    const purchaseItemId = requireId(input.purchase_item_id ?? input.purchaseItemId, `Item do recebimento ${index + 1}`);
    const source = map.get(purchaseItemId);
    if (!source) throw new AppError(`O item ${index + 1} não pertence a esta compra.`);

    let quantityPieces = 0;
    let weightGrams = 0;
    if (source.unit === 'piece') {
      quantityPieces = parseInteger(input.quantity_pieces ?? input.quantity, `quantidade recebida do item ${index + 1}`, { min: 1 });
      const remaining = source.quantity_pieces - source.received_pieces;
      if (quantityPieces > remaining) throw new AppError(`A quantidade recebida do item ${index + 1} excede o saldo pendente.`);
    } else {
      weightGrams = input.weight_grams !== undefined && input.weight_grams !== null && input.weight_grams !== ''
        ? parseInteger(input.weight_grams, `peso recebido do item ${index + 1}`, { min: 1 })
        : parseKgToGrams(input.weight_kg ?? input.quantity, `peso recebido do item ${index + 1}`);
      const remaining = source.weight_grams - source.received_weight_grams;
      if (weightGrams > remaining) throw new AppError(`O peso recebido do item ${index + 1} excede o saldo pendente.`);
    }

    const rawWeights = input.piece_weights_kg ?? input.individual_weights_kg ?? [];
    const pieceWeightsInput = Array.isArray(rawWeights) ? rawWeights : String(rawWeights).split(/[;\n]/).map(x=>x.trim()).filter(Boolean);
    if (pieceWeightsInput.length > 1000) throw new AppError('Máximo de 1.000 pesagens por recebimento.');
    const pieceWeightsGrams = pieceWeightsInput.map((v,i)=>parseKgToGrams(v, `peso individual ${i+1} do item ${index+1}`));
    const measuredTotal = pieceWeightsGrams.reduce((a,b)=>a+b,0);
    if (source.unit === 'kg' && measuredTotal > weightGrams) throw new AppError('O somatório dos pesos individuais excede o peso recebido do item.');
    if (source.unit === 'kg' && input.weighing_method === 'individual' && measuredTotal !== weightGrams) throw new AppError('Na pesagem individual, a soma dos pesos deve corresponder ao peso recebido em kg.');
    if (source.unit === 'piece' && pieceWeightsGrams.length > quantityPieces) throw new AppError('Há mais pesos individuais que peças recebidas.');

    return {
      source,
      piece_weights_grams: pieceWeightsGrams,
      purchase_item_id: source.id,
      product_id: source.product_id,
      quantity_pieces: quantityPieces,
      weight_grams: weightGrams,
      weighing_method: cleanWeighingMethod(input.weighing_method, source.unit),
      weight_is_estimated: input.weight_is_estimated === true || input.weight_is_estimated === 1 || input.weight_is_estimated === '1' ? 1 : 0,
      unit_cost_cents: source.unit_cost_cents,
      discrepancy_notes: cleanText(input.discrepancy_notes, 'observação de divergência', 500)
    };
  });
}

function cleanWeighingMethod(value, unit = null) {
  if (!value && unit === 'piece') return 'individual';
  const method = String(value || 'batch');
  if (!['individual', 'batch', 'both'].includes(method)) throw new AppError('Método de pesagem inválido.');
  return method;
}

function getPurchaseOrder(db, id) {
  const purchaseId = requireId(id, 'Compra');
  const order = db.prepare(`SELECT po.*, s.name AS supplier_name
    FROM purchase_orders po JOIN suppliers s ON s.id=po.supplier_id WHERE po.id=?`).get(purchaseId);
  if (!order) throw new AppError('Compra não encontrada.', 404, 'PURCHASE_NOT_FOUND');
  const items = db.prepare(`SELECT pi.*, p.name AS product_name, p.code AS product_code, p.default_weight_grams,
      ps.supplier_product_code, ps.supplier_product_name
    FROM purchase_items pi
    JOIN products p ON p.id=pi.product_id
    LEFT JOIN product_suppliers ps ON ps.product_id=pi.product_id AND ps.supplier_id=?
    WHERE pi.purchase_order_id=? ORDER BY pi.id`).all(order.supplier_id, purchaseId).map((item) => ({
      ...item,
      remaining_pieces: Math.max(0, item.quantity_pieces - item.received_pieces),
      remaining_weight_grams: Math.max(0, item.weight_grams - item.received_weight_grams),
      estimated_piece_count: item.unit === 'kg' && item.default_weight_grams ? Math.max(1, Math.round(item.weight_grams / item.default_weight_grams)) : null
    }));
  const receipts = db.prepare(`SELECT * FROM purchase_receipts WHERE purchase_order_id=? ORDER BY received_at DESC, id DESC`).all(purchaseId);
  const allReceived = items.length > 0 && items.every((item) => (item.unit === 'piece' ? item.received_pieces >= item.quantity_pieces : item.received_weight_grams >= item.weight_grams));
  const anyReceived = items.some((item) => item.received_pieces > 0 || item.received_weight_grams > 0);
  return {
    ...order,
    items,
    receipts,
    fully_received: allReceived,
    partially_received: anyReceived && !allReceived,
    share_text: buildShareText({ ...order, items })
  };
}

function listPurchaseOrders(db, query = {}) {
  const status = query.status || 'all';
  const allowed = ['all', 'planned', 'placed', 'in_transit', 'partially_received', 'received', 'cancelled'];
  if (!allowed.includes(status)) throw new AppError('Filtro de situação da compra inválido.');
  const like = searchLike(query.q);
  const supplierId = query.supplierId || query.supplier_id ? requireId(query.supplierId || query.supplier_id, 'Fornecedor') : null;
  const from = query.from ? parseDate(query.from, 'data inicial') : null;
  const to = query.to ? parseDate(query.to, 'data final') : null;
  if (from && to && from > to) throw new AppError('A data inicial não pode ser posterior à data final.');

  return db.prepare(`SELECT po.id, po.purchase_number, po.supplier_id, s.name AS supplier_name, po.ordered_at,
      po.expected_receipt_date, po.status, po.created_at, po.total_estimated_cents,
      COUNT(pi.id) AS item_count,
      SUM(CASE WHEN pi.unit='piece' THEN MAX(pi.quantity_pieces-pi.received_pieces,0) ELSE 0 END) AS pending_pieces,
      SUM(CASE WHEN pi.unit='kg' THEN MAX(pi.weight_grams-pi.received_weight_grams,0) ELSE 0 END) AS pending_weight_grams
    FROM purchase_orders po
    JOIN suppliers s ON s.id=po.supplier_id
    LEFT JOIN purchase_items pi ON pi.purchase_order_id=po.id
    WHERE (?='all' OR po.status=?)
      AND (? IS NULL OR po.purchase_number LIKE ? ESCAPE '\\' OR s.name LIKE ? ESCAPE '\\')
      AND (? IS NULL OR date(po.ordered_at)>=date(?))
      AND (? IS NULL OR date(po.ordered_at)<=date(?))
      AND (? IS NULL OR po.supplier_id=?)
    GROUP BY po.id
    ORDER BY po.ordered_at DESC, po.id DESC`).all(status, status, like, like, like, from, from, to, to, supplierId, supplierId);
}

function createPurchaseOrder(db, input) {
  const supplier = getSupplier(db, input.supplierId ?? input.supplier_id);
  if (!supplier.is_active) throw new AppError('O fornecedor está inativo.', 409, 'SUPPLIER_INACTIVE');
  const orderedAt = parseDate(input.ordered_at, 'data do pedido de compra');
  const expected = input.expected_receipt_date ? parseDate(input.expected_receipt_date, 'previsão de recebimento') : null;
  const status = String(input.status || 'planned');
  if (!['planned','placed'].includes(status)) throw new AppError('Uma compra nova deve iniciar como planejada ou realizada.');
  const paymentTerms = cleanText(input.payment_terms, 'condição de pagamento', 200);
  const notes = cleanText(input.notes, 'observações', 2000);
  const supplierOrderReference = cleanText(input.supplier_order_reference, 'número externo', 100);
  const items = normalizePurchaseItems(db, supplier.id, input.items || []);
  const freightEstimated = parseMoneyCents(input.freight_estimated ?? input.freight_estimated_cents, 'frete estimado') || 0;
  const subtotal = items.reduce((sum, item) => sum + item.subtotal_cents, 0);
  const total = subtotal + freightEstimated;

  return db.transaction(() => {
    const purchaseNumber = generatePurchaseNumber(db, orderedAt);
    const result = db.prepare(`INSERT INTO purchase_orders
      (purchase_number, supplier_id, supplier_order_reference, ordered_at, expected_receipt_date, status,
       payment_terms, subtotal_cents, freight_estimated_cents, total_estimated_cents, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(purchaseNumber, supplier.id, supplierOrderReference, orderedAt, expected, status,
        paymentTerms, subtotal, freightEstimated, total, notes);
    const purchaseId = Number(result.lastInsertRowid);
    const insertItem = db.prepare(`INSERT INTO purchase_items
      (purchase_order_id, product_id, quantity_pieces, weight_grams, received_pieces, received_weight_grams,
       unit, unit_cost_cents, subtotal_cents, notes)
      VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?, ?)`);
    for (const item of items) {
      insertItem.run(purchaseId, item.product_id, item.quantity_pieces, item.weight_grams, item.unit, item.unit_cost_cents, item.subtotal_cents, item.notes);
    }
    const created = getPurchaseOrder(db, purchaseId);
    db.prepare(`INSERT INTO audit_logs (entity_type, entity_id, action, after_json, reason)
      VALUES ('purchase_order', ?, 'create', ?, 'Cadastro da compra')`).run(purchaseId, JSON.stringify(created));
    return created;
  })();
}

function updatePurchaseStatus(db, id, nextStatus, reason = null) {
  const purchase = getPurchaseOrder(db, id);
  const status = String(nextStatus || '').trim();
  if (!['planned', 'placed', 'in_transit', 'partially_received', 'received', 'cancelled'].includes(status)) {
    throw new AppError('Situação da compra inválida.');
  }
  // Não permitir apagar a obrigação de recebimento nem cancelamento após entrada física.
  if (purchase.receipts.length && status === 'cancelled') {
    throw new AppError('Uma compra que já possui recebimentos não pode ser cancelada. Registre uma devolução/ajuste no módulo de estoque.',409);
  }
  if (['received','partially_received'].includes(status)) {
    throw new AppError('A situação de recebimento é atualizada automaticamente pelos lançamentos de mercadoria.',409);
  }
  if (['received','partially_received','cancelled'].includes(purchase.status)) {
    throw new AppError('Esta compra não permite alteração manual de situação.',409);
  }
  if (status === purchase.status) return purchase;
  const transitions={planned:['placed','cancelled'],placed:['in_transit','cancelled'],in_transit:['cancelled']};
  if (!(transitions[purchase.status]||[]).includes(status)) {
    throw new AppError('Transição de situação não permitida.',409);
  }
  const before = purchase;
  return db.transaction(() => {
    db.prepare(`UPDATE purchase_orders SET status=?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).run(status, purchase.id);
    const after = getPurchaseOrder(db, purchase.id);
    db.prepare(`INSERT INTO audit_logs (entity_type, entity_id, action, before_json, after_json, reason)
      VALUES ('purchase_order', ?, ?, ?, ?, ?)`).run(purchase.id, status==='cancelled'?'cancel':'update', JSON.stringify(before), JSON.stringify(after), cleanText(reason, 'motivo', 500));
    return after;
  })();
}

function recalcPurchaseStatus(db, purchaseId) {
  const items = db.prepare(`SELECT quantity_pieces, weight_grams, received_pieces, received_weight_grams, unit FROM purchase_items WHERE purchase_order_id=?`).all(purchaseId);
  const anyReceived = items.some((item) => item.received_pieces > 0 || item.received_weight_grams > 0);
  const allReceived = items.length > 0 && items.every((item) => item.unit === 'piece'
    ? item.received_pieces >= item.quantity_pieces
    : item.received_weight_grams >= item.weight_grams);
  const next = allReceived ? 'received' : anyReceived ? 'partially_received' : null;
  if (next) db.prepare(`UPDATE purchase_orders SET status=?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).run(next, purchaseId);
}

function createReceipt(db, purchaseId, input) {
  const purchase = getPurchaseOrder(db, purchaseId);
  if (purchase.status === 'cancelled') throw new AppError('Não é possível registrar recebimentos para uma compra cancelada.', 409);
  const receivedAt = parseDate(input.received_at, 'data do recebimento');
  const weighingMethod = cleanWeighingMethod(input.weighing_method || 'batch');
  const freightRate = parseMoneyCents(input.freight_rate_per_kg ?? input.freight_rate_cents_per_kg, 'frete por kg');
  const freightActual = parseMoneyCents(input.freight_actual ?? input.freight_actual_cents, 'frete efetivo');
  const otherDirect = parseMoneyCents(input.other_direct_costs ?? input.other_direct_costs_cents, 'outros custos diretos') || 0;
  const notes = cleanText(input.notes, 'observações', 2000);
  const items = normalizeReceiptItems(db, purchase.id, (input.items || []).map(item=>({ ...item, weighing_method: item.weighing_method || weighingMethod }))); 
  const totalWeight = items.reduce((sum, item) => sum + item.weight_grams, 0);
  const freightCalculated = freightRate === null ? 0 : Math.round(totalWeight * freightRate / 1000);

  return db.transaction(() => {
    const receiptNumber = generateReceiptNumber(db, receivedAt);
    const result = db.prepare(`INSERT INTO purchase_receipts
      (receipt_number, purchase_order_id, received_at, weighing_method, freight_rate_cents_per_kg,
       freight_calculated_cents, freight_actual_cents, other_direct_costs_cents, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(receiptNumber, purchase.id, receivedAt, weighingMethod, freightRate, freightCalculated, freightActual, otherDirect, notes);
    const receiptId = Number(result.lastInsertRowid);
    const insertReceiptItem = db.prepare(`INSERT INTO receipt_items
      (purchase_receipt_id, purchase_item_id, product_id, quantity_pieces, weight_grams, weighing_method,
       weight_is_estimated, unit_cost_cents, discrepancy_notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const updatePurchaseItem = db.prepare(`UPDATE purchase_items
      SET received_pieces = received_pieces + ?, received_weight_grams = received_weight_grams + ?
      WHERE id=?`);
    const insertWeight = db.prepare(`INSERT INTO inventory_piece_weights
      (receipt_item_id, product_id, piece_sequence, weight_grams) VALUES (?, ?, ?, ?)`);
    for (const item of items) {
      const receiptItem = insertReceiptItem.run(receiptId, item.purchase_item_id, item.product_id, item.quantity_pieces, item.weight_grams, item.weighing_method === 'both' ? 'batch' : item.weighing_method, item.weight_is_estimated, item.unit_cost_cents, item.discrepancy_notes);
      for (let i=0;i<item.piece_weights_grams.length;i++) {
        insertWeight.run(Number(receiptItem.lastInsertRowid), item.product_id, i+1, item.piece_weights_grams[i]);
      }
      updatePurchaseItem.run(item.quantity_pieces, item.weight_grams, item.purchase_item_id);
    }
    recalcPurchaseStatus(db, purchase.id);
    // Etapa 6: entrada automática e atômica no estoque após registrar recebimento.
    require('./inventory.service').postReceipt(db, receiptId);
    const after = getPurchaseOrder(db, purchase.id);
    db.prepare(`INSERT INTO audit_logs (entity_type, entity_id, action, after_json, reason)
      VALUES ('purchase_receipt', ?, 'create', ?, 'Registro de recebimento de compra')`).run(receiptId, JSON.stringify(after));
    return after;
  })();
}

function buildShareText(purchase) {
  const items = purchase.items || [];
  const totalPieces = items.reduce((sum, item) => sum + (item.quantity_pieces || 0), 0);
  const totalGrams = items.reduce((sum, item) => sum + (item.weight_grams || 0), 0);
  const lines = [
    `Pedido ${purchase.purchase_number} · ${purchase.supplier_name}`,
    `Data: ${purchase.ordered_at}`,
    ''
  ];
  items.forEach((item, index) => {
    const qty = item.unit === 'kg'
      ? `${(item.weight_grams / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg`
      : `${item.quantity_pieces} ${item.quantity_pieces === 1 ? 'peça' : 'peças'}`;
    const code = item.supplier_product_code || item.product_code || '';
    const extra = item.unit === 'kg' && item.estimated_piece_count ? ` (~${item.estimated_piece_count} peça${item.estimated_piece_count > 1 ? 's' : ''})` : '';
    lines.push(`${index + 1}. ${item.product_name}${code ? ` [${code}]` : ''} - ${qty}${extra}`);
  });
  lines.push('');
  if (totalPieces > 0) lines.push(`Total de peças: ${totalPieces}`);
  if (totalGrams > 0) lines.push(`Peso total: ${(totalGrams / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg`);
  if (purchase.notes) {
    lines.push('');
    lines.push(`Observações: ${purchase.notes}`);
  }
  return lines.join('\n').trim();
}

module.exports = {
  listPurchaseOrders,
  getPurchaseOrder,
  createPurchaseOrder,
  updatePurchaseStatus,
  createReceipt,
  buildShareText
};
