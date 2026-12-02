'use strict';
// Cópia consistente da Etapa 8 para uma Etapa 9 ainda sem banco.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../backend/config/env');
const source = process.env.DB_STAGE8_PATH
  ? path.resolve(process.env.DB_STAGE8_PATH)
  : path.resolve(config.projectRoot, '..', 'de-minas-erp-etapa-8', 'database', 'de-minas.sqlite');
const dest = config.databasePath;
function sqlStr(value) { return `'${String(value).replaceAll("'", "''")}'`; }
function inspect(db) {
  const integrity = db.prepare('PRAGMA integrity_check').get();
  if (Object.values(integrity)[0] !== 'ok') throw new Error('Banco não passou no teste de integridade.');
  const fk = db.prepare('PRAGMA foreign_key_check').all();
  if (fk.length) throw new Error(`Banco contém ${fk.length} problema(s) de relacionamento.`);
  const tables = ['customers','suppliers','products','customer_orders','purchase_orders','purchase_receipts','receipt_items','inventory_balances','inventory_movements','sales','deliveries','receivables','accounts_payable','expenses','trips','cash_transactions'];
  return Object.fromEntries(tables.map(table => [table, Number(db.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get().total)]));
}
function main() {
  if (!fs.existsSync(source)) throw new Error(`Banco da Etapa 8 não encontrado: ${source}`);
  if (source === dest || dest === ':memory:') throw new Error('Origem e destino devem ser arquivos distintos.');
  if (fs.existsSync(dest) || fs.existsSync(dest+'-wal') || fs.existsSync(dest+'-shm')) throw new Error('Já existe um banco na Etapa 9. Nenhum arquivo será sobrescrito.');
  const dir = path.dirname(dest); fs.mkdirSync(dir, { recursive: true });
  const temp = path.join(dir, `de-minas-importacao-stage8-${process.pid}.sqlite`);
  if (fs.existsSync(temp)) throw new Error('O arquivo temporário já existe.');
  let stats;
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    stats = inspect(db);
    const migrations = Number(db.prepare('SELECT COUNT(*) AS total FROM schema_migrations').get().total);
    if (migrations < 8) throw new Error('Origem não corresponde ao banco completo da Etapa 8.');
    db.exec(`VACUUM INTO ${sqlStr(temp)}`);
  } finally { db.close(); }
  try {
    const check = new DatabaseSync(temp, { readOnly: true });
    try { if (JSON.stringify(inspect(check)) !== JSON.stringify(stats)) throw new Error('A cópia não corresponde à origem.'); }
    finally { check.close(); }
    fs.renameSync(temp, dest);
    console.log('IMPORTAÇÃO CONCLUÍDA. Banco da Etapa 8 preservado.');
    console.log(`Origem: ${source}\nDestino: ${dest}`);
    for (const [table,count] of Object.entries(stats)) console.log(`  ${table}: ${count}`);
    console.log('Execute npm run db:check para aplicar as migrações 009 e 010.');
  } catch (error) { if (fs.existsSync(temp)) fs.rmSync(temp, { force: true }); throw error; }
}
try { main(); } catch (error) { console.error('Importação não realizada:', error.message); process.exitCode = 1; }
