const express = require('express');
const controller = require('../controllers/purchases.controller');
const router = express.Router();

router.get('/purchases', controller.list);
router.post('/purchases', controller.create);
router.get('/purchases/:id', controller.get);
router.patch('/purchases/:id/status', controller.status);
router.post('/purchases/:id/receipts', controller.receive);
router.get('/purchases/:id/share-text', controller.shareText);

module.exports = router;
