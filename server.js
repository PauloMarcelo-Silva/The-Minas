const config = require('./backend/config/env');
const { openDatabase } = require('./backend/database');
const { createApp } = require('./backend/app');

function startServer() {
  const database = openDatabase();
  const app = createApp({ db: database.db });
  const server = app.listen(config.port, config.host, () => {
    console.log('');
    console.log('  DE MINAS ERP');
    console.log('  Etapa 9 - Dashboard, relatórios e correções seguras de registros');
    console.log(`  Site: http://localhost:${config.port}`);
    console.log(`  API:  http://localhost:${config.port}/api/health`);
    console.log(`  DB:   ${database.filename === ':memory:' ? ':memory:' : 'database/de-minas.sqlite'}`);
    console.log(`  Migrações aplicadas: ${database.migrations.appliedCount}`);
    console.log('');
  });

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[De Minas ERP] Encerrando por ${signal}...`);
    server.close(() => {
      database.db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  return { app, server, db: database.db };
}

if (require.main === module) {
  try {
    startServer();
  } catch (error) {
    console.error('\n[De Minas ERP] Não foi possível iniciar a aplicação.');
    console.error(error);
    process.exit(1);
  }
}

module.exports = { startServer };
