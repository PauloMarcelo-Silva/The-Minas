const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../config/env');
const { runMigrations } = require('./migrate');

/**
 * Adapta a API nativa node:sqlite para preservar a interface utilizada pelo
 * restante do projeto na Etapa 2 (prepare/exec/pragma/transaction/close).
 * Não há driver externo nem compilação C/C++ durante npm install.
 */
function createDatabaseAdapter(nativeDb) {
  const adapter = {
    prepare: nativeDb.prepare.bind(nativeDb),
    exec: nativeDb.exec.bind(nativeDb),
    close: nativeDb.close.bind(nativeDb),

    pragma(sql, options = {}) {
      const statement = String(sql).trim().replace(/^PRAGMA\s+/i, '');
      const rows = nativeDb.prepare(`PRAGMA ${statement}`).all();
      const plainRows = rows.map((row) => ({ ...row }));
      if (options.simple) {
        if (plainRows.length === 0) return undefined;
        return Object.values(plainRows[0])[0];
      }
      return plainRows;
    },

    transaction(callback) {
      if (typeof callback !== 'function') {
        throw new TypeError('A transação exige uma função.');
      }

      return (...args) => {
        const nested = nativeDb.isTransaction;
        const savepoint = `de_minas_sp_${Date.now()}_${Math.random().toString(16).slice(2)}`;
        nativeDb.exec(nested ? `SAVEPOINT ${savepoint}` : 'BEGIN IMMEDIATE');
        try {
          const result = callback(...args);
          nativeDb.exec(nested ? `RELEASE SAVEPOINT ${savepoint}` : 'COMMIT');
          return result;
        } catch (error) {
          try {
            if (nested) {
              nativeDb.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
              nativeDb.exec(`RELEASE SAVEPOINT ${savepoint}`);
            } else if (nativeDb.isTransaction) {
              nativeDb.exec('ROLLBACK');
            }
          } catch (rollbackError) {
            error.rollbackError = rollbackError;
          }
          throw error;
        }
      };
    }
  };

  Object.defineProperty(adapter, 'open', {
    enumerable: true,
    get: () => nativeDb.isOpen
  });

  Object.defineProperty(adapter, 'isTransaction', {
    enumerable: true,
    get: () => nativeDb.isTransaction
  });

  return adapter;
}

function openDatabase(options = {}) {
  const filename = options.filename || config.databasePath;
  const busyTimeout = options.busyTimeoutMs || config.databaseBusyTimeoutMs;

  if (filename !== ':memory:') {
    fs.mkdirSync(path.dirname(filename), { recursive: true });
  }

  const nativeDb = new DatabaseSync(filename);
  const db = createDatabaseAdapter(nativeDb);

  try {
    db.pragma('foreign_keys = ON');
    db.pragma(`busy_timeout = ${busyTimeout}`);
    db.pragma('synchronous = NORMAL');
    db.pragma('temp_store = MEMORY');
    if (filename !== ':memory:') db.pragma('journal_mode = WAL');

    const migrations = runMigrations(db);
    // Recebimentos antigos da etapa 5 entram uma única vez, em transação.
    const { syncPreviousReceipts } = require('../services/inventory.service');
    syncPreviousReceipts(db);
    return { db, migrations, filename };
  } catch (error) {
    if (nativeDb.isOpen) nativeDb.close();
    throw error;
  }
}

function databaseDiagnostics(db) {
  const integrity = db.pragma('quick_check', { simple: true });
  const foreignKeyProblems = db.pragma('foreign_key_check');
  const migrations = db.prepare('SELECT COUNT(*) AS total FROM schema_migrations').get().total;
  const latest = db.prepare('SELECT version, name FROM schema_migrations ORDER BY version DESC LIMIT 1').get() || null;

  return {
    integrity: integrity === 'ok' ? 'ok' : 'error',
    foreignKeys: foreignKeyProblems.length === 0 ? 'ok' : 'error',
    foreignKeyProblems: foreignKeyProblems.length,
    migrationsApplied: migrations,
    latestMigration: latest
  };
}

module.exports = { openDatabase, databaseDiagnostics, createDatabaseAdapter };
