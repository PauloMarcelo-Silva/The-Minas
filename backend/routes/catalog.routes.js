const express = require('express');
const controller = require('../controllers/catalog.controller');
const router = express.Router();

router.get('/customers', controller.listCustomers);
router.post('/customers', controller.createCustomer);
router.get('/customers/:id', controller.getCustomer);
router.put('/customers/:id', controller.updateCustomer);
router.patch('/customers/:id/status', controller.setCustomerStatus);

router.get('/suppliers', controller.listSuppliers);
router.post('/suppliers', controller.createSupplier);
router.get('/suppliers/:id/products', controller.listSupplierProducts);
router.get('/suppliers/:id/products/:productId/history', controller.supplierProductHistory);
router.post('/suppliers/:id/products', controller.addSupplierProduct);
router.put('/suppliers/:id/products/:productId', controller.updateSupplierProduct);
router.patch('/suppliers/:id/products/:productId/status', controller.setSupplierProductStatus);
router.get('/suppliers/:id', controller.getSupplier);
router.put('/suppliers/:id', controller.updateSupplier);
router.patch('/suppliers/:id/status', controller.setSupplierStatus);

router.get('/products', controller.listProducts);
router.post('/products', controller.createProduct);
router.get('/products/:id', controller.getProduct);
router.put('/products/:id', controller.updateProduct);
router.patch('/products/:id/status', controller.setProductStatus);

router.get('/audit/:entityType/:entityId', controller.auditHistory);

module.exports = router;
