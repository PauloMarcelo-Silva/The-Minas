const { getRegistryCounts, getSchemaStatus } = require('../repositories/dashboard.repository');
const { inventorySummary } = require('./inventory.service');
const { getFinancialSummary } = require('./finance.service');

function getDashboardSummary(db, now = new Date()) {
  const registryCounts = getRegistryCounts(db);
  const schema = getSchemaStatus(db);
  const inventory = inventorySummary(db);
  const pendingOrders = db.prepare("SELECT COUNT(*) AS total FROM customer_orders WHERE status IN ('confirmed','partially_delivered')").get().total;
  const monthStart = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-01`;
  const today = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
  const financial = getFinancialSummary(db, { from: monthStart, to: today });

  return {
    generatedAt: now.toISOString(),
    period: { month: now.getMonth() + 1, year: now.getFullYear() },
    dataState: 'sales_available',
    database: {
      status: 'connected',
      migrationsApplied: schema.migrationsApplied,
      latestMigration: schema.latestMigration
    },
    registryCounts,
    indicators: {
      revenueCents: financial.revenue_cents,
      grossProfitCents: financial.gross_profit_cents,
      netProfitCents: financial.net_result_cents,
      costsComplete: financial.costs_complete,
      costsIncompleteItems: financial.costs_incomplete_items,
      inventoryValueCents: inventory.value_cents,
      receivablesCents: financial.receivables_open_cents,
      pendingOrders,
      overdueReceivables: financial.receivables_overdue_cents,
      lowStockProducts: inventory.low_stock_positions
    },
    message: 'Banco conectado. Cadastros, pedidos, compras, estoque, entregas, vendas, pagamentos, despesas, viagens, fluxo de caixa, relatórios gerenciais e correções auditáveis de registros estão disponíveis.'
  };
}

module.exports = { getDashboardSummary };
