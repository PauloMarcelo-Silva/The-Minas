const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../backend/config/env');

function quoteSqlString(value) { return `'${String(value).replaceAll("'", "''")}'`; }

function run() {
  const source = config.databasePath;
  if (source === ':memory:' || !fs.existsSync(source)) {
    throw new Error(`Banco SQLite não encontrado: ${source}`);
  }
  const backupDir = path.join(config.projectRoot, 'storage', 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}-${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}${String(now.getSeconds()).padStart(2,'0')}`;
  const destination = path.join(backupDir, `de-minas-${stamp}.sqlite`);
  const db = new DatabaseSync(source);
  try {
    const integrity = db.prepare('PRAGMA integrity_check').all();
    if (integrity.length !== 1 || Object.values(integrity[0])[0] !== 'ok') {
      throw new Error('O banco não passou no integrity_check. Backup não foi criado.');
    }
    db.exec(`VACUUM INTO ${quoteSqlString(destination)}`);
  } finally {
    db.close();
  }
  const verify = new DatabaseSync(destination, { readOnly: true });
  try {
    const result = verify.prepare('PRAGMA integrity_check').all();
    if (result.length !== 1 || Object.values(result[0])[0] !== 'ok') {
      throw new Error('O arquivo de backup foi criado, mas falhou na verificação de integridade.');
    }
  } finally {
    verify.close();
  }
  console.log('[De Minas ERP] Backup verificado com sucesso:');
  console.log(destination);
}

try { run(); }
catch (error) { console.error('[De Minas ERP] Não foi possível criar o backup:', error.message); process.exitCode = 1; }
