'use strict';

const { AppError } = require('./catalog.service');
const { getFinancialSummary, getProfitabilityByCustomer } = require('./finance.service');

function todayLocal() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function validDate(value, label) {
  const raw = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new AppError(`${label} inválida. Use AAAA-MM-DD.`);
  const parsed = new Date(`${raw}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== raw) throw new AppError(`${label} inválida.`);
  return raw;
}

function resolveRange(query = {}) {
  const today = todayLocal();
  const from = query.from ? validDate(query.from, 'Data inicial') : `${today.slice(0, 7)}-01`;
  const to = query.to ? validDate(query.to, 'Data final') : today;
  if (from > to) throw new AppError('A data inicial não pode ser posterior à data final.');
  const start = new Date(`${from}T12:00:00Z`);
  const end = new Date(`${to}T12:00:00Z`);
  const days = Math.round((end - start) / 86400000) + 1;
  if (days > 3660) throw new AppError('O período máximo permitido é de 10 anos.');
  return { from, to, days };
}

function addDays(value, days) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function buildBuckets(from, to, daily) {
  const buckets = [];
  if (daily) {
    for (let day = from; day <= to; day = addDays(day, 1)) buckets.push(day);
  } else {
    const start = new Date(`${from.slice(0, 7)}-01T12:00:00Z`);
    const end = new Date(`${to.slice(0, 7)}-01T12:00:00Z`);
    for (const cursor = new Date(start); cursor <= end; cursor.setUTCMonth(cursor.getUTCMonth() + 1)) {
      buckets.push(`${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`);
    }
  }
  return buckets;
}

function periodKeySql(daily, column) {
  return daily ? `date(${column})` : `strftime('%Y-%m', ${column})`;
}

function getTrend(db, from, to, daily) {
  const keySql = periodKeySql(daily, 's.sold_at');
  const sales = db.prepare(`SELECT ${keySql} AS period,
      COALESCE(SUM(s.total_cents),0) AS revenue_cents,
      COALESCE(SUM((SELECT COALESCE(SUM(CASE WHEN si.cost_is_known=1 THEN si.cost_snapshot_cents ELSE 0 END),0) FROM sale_items si WHERE si.sale_id=s.id)),0) AS known_cogs_cents,
      COALESCE(SUM((SELECT COALESCE(SUM(CASE WHEN si.cost_is_known=0 THEN 1 ELSE 0 END),0) FROM sale_items si WHERE si.sale_id=s.id)),0) AS cost_incomplete_items
    FROM sales s WHERE s.status='active' AND date(s.sold_at) BETWEEN date(?) AND date(?)
    GROUP BY period ORDER BY period`).all(from, to);
  const expenseKey = periodKeySql(daily, 'COALESCE(e.competence_date,e.incurred_on)');
  const expenses = db.prepare(`SELECT ${expenseKey} AS period,COALESCE(SUM(e.amount_cents),0) AS expenses_cents
    FROM expenses e WHERE e.status<>'cancelled' AND date(COALESCE(e.competence_date,e.incurred_on)) BETWEEN date(?) AND date(?)
    GROUP BY period ORDER BY period`).all(from, to);
  const cashKey = periodKeySql(daily, 'ct.transaction_date');
  const cash = db.prepare(`SELECT ${cashKey} AS period,
      COALESCE(SUM(CASE WHEN ct.transaction_type='inflow' THEN ct.amount_cents ELSE 0 END),0) AS cash_in_cents,
      COALESCE(SUM(CASE WHEN ct.transaction_type='outflow' THEN ct.amount_cents ELSE 0 END),0) AS cash_out_cents
    FROM cash_transactions ct WHERE ct.voided_at IS NULL AND date(ct.transaction_date) BETWEEN date(?) AND date(?)
    GROUP BY period ORDER BY period`).all(from, to);
  const map = new Map();
  for (const row of sales) map.set(row.period, { ...row });
  for (const row of expenses) map.set(row.period, { ...(map.get(row.period) || { period: row.period, revenue_cents: 0, cogs_cents: 0 }), ...row });
  for (const row of cash) map.set(row.period, { ...(map.get(row.period) || { period: row.period, revenue_cents: 0, cogs_cents: 0, expenses_cents: 0 }), ...row });
  return buildBuckets(from, to, daily).map((period) => {
    const row = map.get(period) || {};
    const revenue = Number(row.revenue_cents || 0);
    const knownCogs = Number(row.known_cogs_cents ?? row.cogs_cents ?? 0);
    const incomplete = Number(row.cost_incomplete_items || 0);
    const costsComplete = incomplete === 0;
    const expense = Number(row.expenses_cents || 0);
    return {
      period,
      revenue_cents: revenue,
      cogs_cents: costsComplete ? knownCogs : null,
      known_cogs_cents: knownCogs,
      costs_complete: costsComplete,
      cost_incomplete_items: incomplete,
      gross_profit_cents: costsComplete ? revenue - knownCogs : null,
      expenses_cents: expense,
      net_result_cents: costsComplete ? revenue - knownCogs - expense : null,
      cash_in_cents: Number(row.cash_in_cents || 0),
      cash_out_cents: Number(row.cash_out_cents || 0)
    };
  });
}

function getExpenseCategories(db, from, to) {
  return db.prepare(`SELECT ec.id AS category_id,ec.name AS category_name,
      COUNT(e.id) AS expense_count,COALESCE(SUM(e.amount_cents),0) AS amount_cents
    FROM expense_categories ec LEFT JOIN expenses e ON e.expense_category_id=ec.id
      AND e.status<>'cancelled' AND date(COALESCE(e.competence_date,e.incurred_on)) BETWEEN date(?) AND date(?)
    GROUP BY ec.id ORDER BY amount_cents DESC,ec.name COLLATE NOCASE`).all(from, to)
    .filter((row) => Number(row.expense_count) > 0);
}

function getTopProducts(db, from, to, limit = 10) {
  return db.prepare(`SELECT p.id AS product_id,p.code AS product_code,p.name AS product_name,
      COUNT(DISTINCT s.id) AS sale_count,
      COALESCE(SUM(CASE WHEN si.unit='piece' THEN si.quantity_pieces ELSE 0 END),0) AS pieces_sold,
      COALESCE(SUM(CASE WHEN si.unit='kg' THEN si.weight_grams ELSE 0 END),0) AS grams_sold,
      COALESCE(SUM(CASE WHEN si.unit='piece' THEN si.quantity_pieces*si.unit_price_cents
        ELSE ROUND(si.weight_grams*si.unit_price_cents/1000) END - si.discount_cents),0) AS revenue_cents,
      CASE WHEN SUM(CASE WHEN si.cost_is_known=0 THEN 1 ELSE 0 END)>0 THEN NULL ELSE COALESCE(SUM(si.cost_snapshot_cents),0) END AS cogs_cents,
      COALESCE(SUM(CASE WHEN si.cost_is_known=0 THEN 1 ELSE 0 END),0) AS cost_incomplete_items,
      CASE WHEN SUM(CASE WHEN si.cost_is_known=0 THEN 1 ELSE 0 END)>0 THEN NULL
        ELSE COALESCE(SUM(CASE WHEN si.unit='piece' THEN si.quantity_pieces*si.unit_price_cents
          ELSE ROUND(si.weight_grams*si.unit_price_cents/1000) END - si.discount_cents),0)-COALESCE(SUM(si.cost_snapshot_cents),0) END AS gross_profit_cents
    FROM sale_items si JOIN sales s ON s.id=si.sale_id JOIN products p ON p.id=si.product_id
    WHERE s.status='active' AND date(s.sold_at) BETWEEN date(?) AND date(?)
    GROUP BY p.id ORDER BY revenue_cents DESC,p.name COLLATE NOCASE LIMIT ?`).all(from, to, limit);
}

function getCustomers(db, from, to, limit = 20) {
  return getProfitabilityByCustomer(db, { from, to }).slice(0, limit).map((row) => ({
    customer_id: Number(row.customer_id), customer_name: row.customer_name,
    revenue_cents: Number(row.revenue_cents), cogs_cents: row.cogs_cents===null?null:Number(row.cogs_cents),
    costs_complete: row.costs_complete, gross_profit_cents: row.gross_profit_cents===null?null:Number(row.gross_profit_cents), trip_cost_cents: Number(row.trip_cost_cents),
    contribution_after_trip_cents: row.contribution_after_trip_cents===null?null:Number(row.contribution_after_trip_cents)
  }));
}

function getSuppliers(db, from, to, limit = 20) {
  return db.prepare(`SELECT sp.id AS supplier_id,sp.name AS supplier_name,
      COUNT(CASE WHEN po.status<>'cancelled' THEN po.id END) AS purchase_count,
      COALESCE(SUM(CASE WHEN po.status<>'cancelled' THEN po.total_estimated_cents ELSE 0 END),0) AS purchase_total_cents,
      COALESCE(SUM(CASE WHEN po.status='received' THEN 1 ELSE 0 END),0) AS received_count,
      COALESCE(SUM(CASE WHEN po.status IN ('planned','placed','in_transit','partially_received') THEN 1 ELSE 0 END),0) AS pending_count
    FROM suppliers sp LEFT JOIN purchase_orders po ON po.supplier_id=sp.id
      AND date(po.ordered_at) BETWEEN date(?) AND date(?)
    GROUP BY sp.id ORDER BY purchase_total_cents DESC,sp.name COLLATE NOCASE LIMIT ?`).all(from, to, limit)
    .map((row) => ({ ...row, purchase_count: Number(row.purchase_count), purchase_total_cents: Number(row.purchase_total_cents), received_count: Number(row.received_count), pending_count: Number(row.pending_count) }));
}

function getStockByProduct(db) {
  return db.prepare(`SELECT p.id AS product_id,p.code AS product_code,p.name AS product_name,
      COALESCE(SUM(CASE WHEN b.unit='piece' THEN b.quantity ELSE 0 END),0) AS pieces,
      COALESCE(SUM(CASE WHEN b.unit='kg' THEN b.quantity ELSE 0 END),0) AS grams,
      COALESCE(SUM(b.total_cost_cents),0) AS stock_value_cents,
      COALESCE(SUM(CASE WHEN b.unit='piece' THEN p.minimum_stock_pieces WHEN b.unit='kg' THEN p.minimum_stock_grams ELSE 0 END),0) AS minimum_configured
    FROM products p LEFT JOIN inventory_balances b ON b.product_id=p.id
    WHERE p.is_active=1 AND p.tracks_inventory=1 GROUP BY p.id ORDER BY stock_value_cents DESC,p.name COLLATE NOCASE`).all()
    .map((row) => ({ ...row, pieces: Number(row.pieces), grams: Number(row.grams), stock_value_cents: Number(row.stock_value_cents), minimum_configured: Number(row.minimum_configured) }));
}

function getStockEvolution(db, from, to) {
  const current = Number(db.prepare('SELECT COALESCE(SUM(total_cost_cents),0) AS total FROM inventory_balances').get().total);
  const events = db.prepare(`SELECT occurred_at,value_delta_cents FROM inventory_movements
      UNION ALL SELECT occurred_at,value_delta_cents FROM inventory_delivery_outflows
      UNION ALL SELECT occurred_at,-cost_transferred_cents AS value_delta_cents FROM inventory_unit_conversions
      UNION ALL SELECT occurred_at,cost_transferred_cents AS value_delta_cents FROM inventory_unit_conversions
      ORDER BY occurred_at`).all();
  const daily = false;
  const buckets = buildBuckets(from, to, daily);
  return buckets.map((period) => {
    const [year, month] = period.split('-').map(Number);
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const cutoff = `${period}-${String(lastDay).padStart(2, '0')}` > to ? to : `${period}-${String(lastDay).padStart(2, '0')}`;
    const futureDelta = events.reduce((sum, event) => sum + (String(event.occurred_at).slice(0, 10) > cutoff ? Number(event.value_delta_cents || 0) : 0), 0);
    return { period, stock_value_cents: Math.max(0, current - futureDelta) };
  });
}

function getSalesRows(db, from, to, limit = 500) {
  return db.prepare(`SELECT s.id,s.sale_number,s.sold_at,s.total_cents,s.gross_cents,s.discount_cents,s.origin,
      s.status,c.name AS customer_name,d.delivery_number,co.order_number,
      CASE WHEN EXISTS (SELECT 1 FROM sale_items si WHERE si.sale_id=s.id AND si.cost_is_known=0) THEN NULL
        ELSE COALESCE((SELECT SUM(si.cost_snapshot_cents) FROM sale_items si WHERE si.sale_id=s.id),0) END AS cogs_cents,
      (SELECT COUNT(*) FROM sale_items si WHERE si.sale_id=s.id AND si.cost_is_known=0) AS cost_incomplete_items
    FROM sales s JOIN customers c ON c.id=s.customer_id JOIN deliveries d ON d.id=s.delivery_id
      JOIN customer_orders co ON co.id=d.customer_order_id
    WHERE s.status='active' AND date(s.sold_at) BETWEEN date(?) AND date(?)
    ORDER BY s.sold_at DESC,s.id DESC LIMIT ?`).all(from, to, limit);
}

function getExpenseRows(db, from, to, limit = 500) {
  return db.prepare(`SELECT e.id,e.description,e.incurred_on,e.competence_date,e.amount_cents,e.status,
      ec.name AS category_name,t.destination AS trip_destination
    FROM expenses e JOIN expense_categories ec ON ec.id=e.expense_category_id
      LEFT JOIN trip_expenses te ON te.expense_id=e.id LEFT JOIN trips t ON t.id=te.trip_id
    WHERE e.status<>'cancelled' AND date(COALESCE(e.competence_date,e.incurred_on)) BETWEEN date(?) AND date(?)
    ORDER BY COALESCE(e.competence_date,e.incurred_on) DESC,e.id DESC LIMIT ?`).all(from, to, limit);
}

function getRecentActivity(db, limit = 12) {
  return db.prepare(`SELECT * FROM (
      SELECT s.sold_at AS occurred_at,'Venda' AS event_type,s.sale_number AS reference,c.name AS description,s.total_cents AS amount_cents,'inflow' AS direction
        FROM sales s JOIN customers c ON c.id=s.customer_id WHERE s.status='active'
      UNION ALL
      SELECT po.ordered_at,'Compra',po.purchase_number,sp.name,po.total_estimated_cents,'outflow'
        FROM purchase_orders po JOIN suppliers sp ON sp.id=po.supplier_id WHERE po.status<>'cancelled'
      UNION ALL
      SELECT e.incurred_on,'Despesa',CAST(e.id AS TEXT),e.description,e.amount_cents,'outflow'
        FROM expenses e WHERE e.status<>'cancelled'
      UNION ALL
      SELECT p.paid_at,'Recebimento',CAST(p.id AS TEXT),c.name,p.amount_cents,'inflow'
        FROM payments p JOIN customers c ON c.id=p.customer_id WHERE p.voided_at IS NULL
      UNION ALL
      SELECT sp.paid_at,'Pagamento fornecedor',CAST(sp.id AS TEXT),s.name,sp.amount_cents,'outflow'
        FROM supplier_payments sp JOIN suppliers s ON s.id=sp.supplier_id WHERE sp.voided_at IS NULL
    ) ORDER BY occurred_at DESC LIMIT ?`).all(limit);
}

function getReportsOverview(db, query = {}) {
  const range = resolveRange(query);
  const summary = getFinancialSummary(db, range);
  const previousTo = addDays(range.from, -1);
  const previousFrom = addDays(previousTo, -(range.days - 1));
  const previous = getFinancialSummary(db, { from: previousFrom, to: previousTo });
  const pct = (current, before) => current===null||current===undefined||before===null||before===undefined ? null : Number(before) === 0 ? (Number(current) === 0 ? 0 : null) : Math.round(((Number(current) - Number(before)) / Math.abs(Number(before))) * 10000) / 100;
  const daily = range.days <= 45;
  const stock = getStockByProduct(db);
  const stockSummary = {
    value_cents: stock.reduce((sum, row) => sum + row.stock_value_cents, 0),
    products_with_stock: stock.filter((row) => row.pieces > 0 || row.grams > 0).length,
    pieces: stock.reduce((sum, row) => sum + row.pieces, 0),
    grams: stock.reduce((sum, row) => sum + row.grams, 0)
  };
  return {
    period: { from: range.from, to: range.to, days: range.days, granularity: daily ? 'day' : 'month' },
    summary,
    comparison: {
      previous_from: previousFrom,
      previous_to: previousTo,
      revenue_change_pct: pct(summary.revenue_cents, previous.revenue_cents),
      gross_profit_change_pct: pct(summary.gross_profit_cents, previous.gross_profit_cents),
      net_result_change_pct: pct(summary.net_result_cents, previous.net_result_cents),
      expenses_change_pct: pct(summary.operating_expenses_cents, previous.operating_expenses_cents),
      previous_summary: previous
    },
    trends: getTrend(db, range.from, range.to, daily),
    expenses_by_category: getExpenseCategories(db, range.from, range.to),
    top_products: getTopProducts(db, range.from, range.to),
    customers: getCustomers(db, range.from, range.to),
    suppliers: getSuppliers(db, range.from, range.to),
    stock: { summary: stockSummary, products: stock, evolution: getStockEvolution(db, range.from, range.to) },
    sales: getSalesRows(db, range.from, range.to),
    expenses: getExpenseRows(db, range.from, range.to),
    recent_activity: getRecentActivity(db)
  };
}

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return `"${text.replaceAll('"', '""')}"`;
}

function rowsForExport(db, type, query = {}) {
  const range = resolveRange(query);
  const { from, to } = range;
  const allowed = ['sales', 'products', 'customers', 'suppliers', 'expenses', 'cashflow', 'inventory'];
  if (!allowed.includes(type)) throw new AppError('Tipo de relatório para exportação inválido.');
  if (type === 'sales') return { headers: ['Venda','Data','Cliente','Pedido','Entrega','Receita (centavos)','Custo (centavos)','Lucro bruto (centavos)','Situação'], rows: getSalesRows(db, from, to, 5000).map((r) => [r.sale_number,r.sold_at,r.customer_name,r.order_number,r.delivery_number,r.total_cents,r.cogs_cents,r.cogs_cents===null?null:Number(r.total_cents)-Number(r.cogs_cents),r.status]) };
  if (type === 'products') return { headers: ['Produto','Código','Vendas','Peças vendidas','Peso vendido (gramas)','Receita (centavos)','Custo (centavos)','Lucro bruto (centavos)'], rows: getTopProducts(db, from, to, 5000).map((r) => [r.product_name,r.product_code,r.sale_count,r.pieces_sold,r.grams_sold,r.revenue_cents,r.cogs_cents,r.gross_profit_cents]) };
  if (type === 'customers') return { headers: ['Cliente','Receita (centavos)','Custo mercadorias (centavos)','Lucro bruto (centavos)','Rateio viagens (centavos)','Contribuição (centavos)'], rows: getCustomers(db, from, to, 5000).map((r) => [r.customer_name,r.revenue_cents,r.cogs_cents,r.gross_profit_cents,r.trip_cost_cents,r.contribution_after_trip_cents]) };
  if (type === 'suppliers') return { headers: ['Fornecedor','Quantidade de compras','Total estimado (centavos)','Compras recebidas','Compras pendentes'], rows: getSuppliers(db, from, to, 5000).map((r) => [r.supplier_name,r.purchase_count,r.purchase_total_cents,r.received_count,r.pending_count]) };
  if (type === 'expenses') return { headers: ['Data ocorrência','Competência','Categoria','Descrição','Valor (centavos)','Situação','Viagem'], rows: getExpenseRows(db, from, to, 5000).map((r) => [r.incurred_on,r.competence_date,r.category_name,r.description,r.amount_cents,r.status,r.trip_destination]) };
  if (type === 'cashflow') {
    const rows = db.prepare(`SELECT ct.transaction_date,ct.transaction_type,ct.source_type,ct.amount_cents,pm.name AS payment_method,ct.notes
      FROM cash_transactions ct LEFT JOIN payment_methods pm ON pm.id=ct.payment_method_id
      WHERE ct.voided_at IS NULL AND date(ct.transaction_date) BETWEEN date(?) AND date(?) ORDER BY ct.transaction_date,ct.id`).all(from, to);
    return { headers: ['Data','Tipo','Origem','Valor (centavos)','Forma de pagamento','Observação'], rows: rows.map((r) => [r.transaction_date,r.transaction_type,r.source_type,r.amount_cents,r.payment_method,r.notes]) };
  }
  return { headers: ['Produto','Código','Peças em estoque','Peso em estoque (gramas)','Valor do estoque (centavos)'], rows: getStockByProduct(db).map((r) => [r.product_name,r.product_code,r.pieces,r.grams,r.stock_value_cents]) };
}

function createCsvExport(db, type, query = {}) {
  const report = rowsForExport(db, type, query);
  const lines = [report.headers, ...report.rows].map((row) => row.map(csvCell).join(';'));
  return `\uFEFF${lines.join('\r\n')}`;
}

module.exports = { resolveRange, getReportsOverview, rowsForExport, createCsvExport, getStockByProduct, getStockEvolution };
