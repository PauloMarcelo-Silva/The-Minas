const { getDashboardSummary } = require('../services/dashboard.service');

function dashboardSummary(req, res, next) {
  try {
    res.json({ success: true, data: getDashboardSummary(req.app.locals.db) });
  } catch (error) {
    next(error);
  }
}

module.exports = { dashboardSummary };
