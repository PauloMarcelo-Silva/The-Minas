'use strict';
const express = require('express');
const controller = require('../controllers/reports.controller');
const router = express.Router();
router.get('/reports/overview', controller.overview);
router.get('/reports/export/:type.csv', controller.exportCsv);
module.exports = router;
