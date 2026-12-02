'use strict';
const reports = require('../services/reports.service');
function overview(req, res, next) {
  try { return res.json({ success: true, data: reports.getReportsOverview(req.app.locals.db, req.query) }); }
  catch (error) { return next(error); }
}
function exportCsv(req, res, next) {
  try {
    const type = String(req.params.type || '').toLowerCase();
    const csv = reports.createCsvExport(req.app.locals.db, type, req.query);
    const from = String(req.query.from || 'periodo').slice(0, 10);
    const to = String(req.query.to || 'atual').slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="de-minas-${type}-${from}-a-${to}.csv"`);
    return res.status(200).send(csv);
  } catch (error) { return next(error); }
}
module.exports = { overview, exportCsv };
