const packageInfo = require('../../package.json');
const { databaseDiagnostics } = require('../database');

function health(req, res, next) {
  try {
    req.app.locals.db.prepare('SELECT 1 AS ok').get();
    const diagnostics = databaseDiagnostics(req.app.locals.db);
    const healthy = diagnostics.integrity === 'ok' && diagnostics.foreignKeys === 'ok';

    res.status(healthy ? 200 : 503).json({
      success: healthy,
      application: packageInfo.name,
      version: packageInfo.version,
      stage: '9.2',
      status: healthy ? 'online' : 'degraded',
      database: healthy ? 'connected' : 'integrity_warning',
      diagnostics
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { health };
