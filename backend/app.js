const express = require('express');
const path = require('node:path');
const config = require('./config/env');
const systemRoutes = require('./routes/system.routes');
const dashboardRoutes = require('./routes/dashboard.routes');
const catalogRoutes = require('./routes/catalog.routes');
const ordersRoutes = require('./routes/orders.routes');
const purchasesRoutes = require('./routes/purchases.routes');
const inventoryRoutes = require('./routes/inventory.routes');
const deliveriesRoutes = require('./routes/deliveries.routes');
const financeRoutes = require('./routes/finance.routes');
const reportsRoutes = require('./routes/reports.routes');
const recordManagementRoutes = require('./routes/record-management.routes');
const { AppError } = require('./services/catalog.service');

function createApp({ db }) {
  if (!db) throw new Error('A conexão SQLite deve ser fornecida ao criar a aplicação.');

  const app = express();
  const publicDirectory = path.join(config.projectRoot, 'public');

  app.disable('x-powered-by');
  app.locals.db = db;
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  app.use('/api', systemRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api', catalogRoutes);
  app.use('/api', ordersRoutes);
  app.use('/api', purchasesRoutes);
  app.use('/api', inventoryRoutes);
  app.use('/api', deliveriesRoutes);
  app.use('/api', financeRoutes);
  app.use('/api', reportsRoutes);
  app.use('/api', recordManagementRoutes);

  app.use(express.static(publicDirectory, {
    etag: true,
    lastModified: true,
    maxAge: config.nodeEnv === 'production' ? '1h' : 0
  }));

  app.use('/api', (_req, res) => {
    res.status(404).json({
      success: false,
      error: { code: 'API_ROUTE_NOT_FOUND', message: 'Rota da API não encontrada.' }
    });
  });

  app.get('*', (_req, res) => {
    res.sendFile(path.join(publicDirectory, 'index.html'));
  });

  app.use((error, _req, res, _next) => {
    const isDevelopment = config.nodeEnv !== 'production';
    const known = error instanceof AppError;
    const status = known ? error.status : (error.status && Number.isInteger(error.status) ? error.status : 500);
    if (status >= 500) console.error('[De Minas ERP] Erro na requisição:', error);
    res.status(status).json({
      success: false,
      error: {
        code: known ? error.code : (status === 400 ? 'BAD_REQUEST' : 'INTERNAL_SERVER_ERROR'),
        message: known ? error.message : (status === 400 ? 'A solicitação contém dados inválidos.' : 'Não foi possível concluir a solicitação.'),
        ...(isDevelopment ? { detail: error.message } : {})
      }
    });
  });

  return app;
}

module.exports = { createApp };
