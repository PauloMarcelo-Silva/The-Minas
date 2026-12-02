const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..', '..');

function positiveInteger(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function resolveDatabasePath(value) {
  if (value === ':memory:') return value;
  if (value) return path.isAbsolute(value) ? value : path.resolve(projectRoot, value);
  return path.join(projectRoot, 'database', 'de-minas.sqlite');
}

module.exports = {
  projectRoot,
  host: process.env.HOST || '127.0.0.1',
  port: positiveInteger(process.env.PORT, 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  databasePath: resolveDatabasePath(process.env.DB_PATH),
  databaseBusyTimeoutMs: positiveInteger(process.env.DB_BUSY_TIMEOUT_MS, 5000)
};
