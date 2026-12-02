const express = require('express');
const { dashboardSummary } = require('../controllers/dashboard.controller');

const router = express.Router();
router.get('/summary', dashboardSummary);

module.exports = router;
