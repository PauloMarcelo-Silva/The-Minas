#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../backend/config/env');

const source = process.env.DB_STAGE9_PATH
  ? path.resolve(process.env.DB_STAGE9_PATH)
  : path.resolve(config.projectRoot, '..', 'de-minas-erp-etapa-9-2', 'database', 'de-minas.sqlite');
const destination = config.databasePath;
const temporary = `${destination}.stage93-import.tmp`;

function check(db) {
  const integrity = db.prepare('PRAGMA integrity_check').get();
  if (integrity.integrity_check !== 'ok') throw new Error('O banco de origem não passou no integrity_check.');
  const fk = db.prepare('PRAGMA foreign_key_check').all();
  if (fk.length) throw new Error(`O banco de origem possui ${fk.length} problema(s) de chave estrangeira.`);
  const count = Number(db.prepare('SELECT COUNT(*) AS total FROM schema_migrations').get().total);
  if (count < 11) throw new Error(`Banco de origem inesperado: somente ${count} migração(ões) encontrada(s). A Etapa 9.3 requer a base da Etapa 9.2 com pelo menos 11 migrações.`);
  const tables = ['customers','suppliers','products','customer_orders','purchase_orders','sales','deliveries'];
  const counts = Object.fromEntries(tables.map(table => [table,Number(db.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get().total)]));
  return { migrations: count, counts };
}
function quote(value) { return String(value).replaceAll("'", "''"); }

if (!fs.existsSync(source)) {
  console.error('Banco da Etapa 9.2 não encontrado:', source);
  process.exit(1);
}
if (fs.existsSync(destination) || fs.existsSync(`${destination}-wal`) || fs.existsSync(`${destination}-shm`)) {
  console.error('Já existe um banco na Etapa 9.3. A importação foi interrompida para não sobrescrever dados.');
  process.exit(1);
}
if (fs.existsSync(temporary)) {
  console.error('Existe um arquivo temporário de importação anterior. Verifique antes de continuar:', temporary);
  process.exit(1);
}
fs.mkdirSync(path.dirname(destination), { recursive: true });
let sourceDb;
try {
  sourceDb = new DatabaseSync(source, { readOnly: true });
  const sourceInfo = check(sourceDb);
  sourceDb.exec(`VACUUM INTO '${quote(temporary)}'`);
  console.log(`Cópia consistente criada a partir da Etapa 9.2 (${sourceInfo.migrations} migrações).`);
} catch (error) {
  try { fs.rmSync(temporary, { force: true }); } catch {}
  console.error('Falha ao importar banco:', error.message);
  process.exitCode = 1;
} finally {
  if (sourceDb) sourceDb.close();
}
if (process.exitCode) process.exit(process.exitCode);
const copied = new DatabaseSync(temporary, { readOnly: true });
try {
  const copiedInfo = check(copied);
  console.log(`Cópia verificada: ${copiedInfo.migrations} migrações, integrity_check=ok, foreign_key_check=ok.`);
  console.log('Registros preservados:', copiedInfo.counts);
} catch (error) {
  copied.close();
  fs.rmSync(temporary, { force: true });
  console.error('A cópia não passou na verificação:', error.message);
  process.exit(1);
}
copied.close();
fs.renameSync(temporary, destination);
console.log('Banco importado para a Etapa 9.3. A Etapa 9.2 permaneceu intacta.');
