const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function ensureMigrationsTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      checksum_sha256 TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
  `);
}

function runMigrations(db, migrationsDirectory = path.join(__dirname, 'migrations')) {
  ensureMigrationsTable(db);
  const files = fs.readdirSync(migrationsDirectory)
    .filter((file) => /^\d+_[a-z0-9_-]+\.sql$/i.test(file))
    .sort((a, b) => a.localeCompare(b, 'en'));

  const getApplied = db.prepare('SELECT checksum_sha256 FROM schema_migrations WHERE version = ?');
  const insertApplied = db.prepare('INSERT INTO schema_migrations (version, name, checksum_sha256) VALUES (?, ?, ?)');
  const appliedNow = [];

  for (const file of files) {
    const version = file.split('_', 1)[0];
    const sql = fs.readFileSync(path.join(migrationsDirectory, file), 'utf8');
    const checksum = crypto.createHash('sha256').update(sql).digest('hex');
    const existing = getApplied.get(version);
    if (existing) {
      if (existing.checksum_sha256 !== checksum) {
        throw new Error(`A migração ${file} foi alterada depois de aplicada. Crie uma nova migração em vez de editar uma migração existente.`);
      }
      continue;
    }

    const apply = db.transaction(() => {
      db.exec(sql);
      insertApplied.run(version, file, checksum);
    });
    apply();
    appliedNow.push(file);
  }

  const appliedCount = db.prepare('SELECT COUNT(*) AS total FROM schema_migrations').get().total;
  const latest = db.prepare('SELECT version, name, applied_at FROM schema_migrations ORDER BY version DESC LIMIT 1').get() || null;

  return { appliedNow, appliedCount, latest };
}

module.exports = { runMigrations };
