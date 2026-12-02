const express = require('express');
const controller = require('../controllers/orders.controller');
const router = express.Router();

// Rotas estáticas antes de /:id para evitar colisão com "consolidation".
router.get('/consolidation/monthly', controller.monthlyConsolidation);
router.get('/consolidation/monthly/supplier/:supplierId/share', controller.monthlySupplierShare);
router.get('/consolidation/monthly/supplier/:supplierId/document.pdf', controller.monthlySupplierPdf);
router.get('/consolidation', controller.consolidation);
router.put('/products/:productId/replenishment-settings', controller.replenishment);
router.get('/customers/:id/orders', controller.customerOrders);
router.get('/orders', controller.list);
router.post('/orders', controller.create);
router.get('/orders/:id', controller.get);
router.get('/orders/:id/share-text', controller.shareText);
router.get('/orders/:id/document.pdf', controller.pdf);
router.put('/orders/:id', controller.update);
router.patch('/orders/:id/status', controller.status);

module.exports = router;
