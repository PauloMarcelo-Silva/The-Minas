function getRegistryCounts(db) {
  const count = (table) => db.prepare(`SELECT COUNT(*) AS total FROM ${table} WHERE is_active = 1`).get().total;
  return {
    activeCustomers: count('customers'),
    activeSuppliers: count('suppliers'),
    activeProducts: count('products')
  };
}

function getSchemaStatus(db) {
  const migrations = db.prepare('SELECT COUNT(*) AS total FROM schema_migrations').get().total;
  const latest = db.prepare('SELECT version, name, applied_at FROM schema_migrations ORDER BY version DESC LIMIT 1').get() || null;
  return { migrationsApplied: migrations, latestMigration: latest };
}

module.exports = { getRegistryCounts, getSchemaStatus };
