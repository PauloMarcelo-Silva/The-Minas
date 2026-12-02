const { openDatabase, databaseDiagnostics } = require('../backend/database');

let connection;
try {
  connection = openDatabase();
  const result = databaseDiagnostics(connection.db);
  console.log('DE MINAS ERP - Verificação do SQLite');
  console.log(JSON.stringify(result, null, 2));
  if (result.integrity !== 'ok' || result.foreignKeys !== 'ok') process.exitCode = 1;
} catch (error) {
  console.error('Falha na verificação do banco:', error.message);
  process.exitCode = 1;
} finally {
  if (connection?.db?.open) connection.db.close();
}
