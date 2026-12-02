const orders = require('../services/orders.service');
const documents = require('../services/order-document.service');
function respond(res, data, status = 200) { return res.status(status).json({ success: true, data }); }
const controller = {
  list(req, res, next) { try { return respond(res, orders.listOrders(req.app.locals.db, req.query)); } catch (e) { return next(e); } },
  customerOrders(req, res, next) { try { return respond(res, orders.listOrders(req.app.locals.db, { ...req.query, customerId: req.params.id })); } catch (e) { return next(e); } },
  create(req, res, next) { try { return respond(res, orders.createOrder(req.app.locals.db, req.body || {}), 201); } catch (e) { return next(e); } },
  get(req, res, next) { try { return respond(res, orders.getOrder(req.app.locals.db, req.params.id)); } catch (e) { return next(e); } },
  update(req, res, next) { try { return respond(res, orders.updateOrder(req.app.locals.db, req.params.id, req.body || {})); } catch (e) { return next(e); } },
  status(req, res, next) { try { return respond(res, orders.changeOrderStatus(req.app.locals.db, req.params.id, req.body?.status, req.body?.reason)); } catch (e) { return next(e); } },
  consolidation(req, res, next) { try { return respond(res, orders.getConsolidation(req.app.locals.db, req.query)); } catch (e) { return next(e); } },
  monthlyConsolidation(req, res, next) { try { return respond(res, orders.getMonthlyConsolidation(req.app.locals.db, req.query)); } catch (e) { return next(e); } },
  monthlySupplierShare(req, res, next) { try { return respond(res, orders.buildMonthlySupplierDocument(req.app.locals.db, req.params.supplierId, req.query)); } catch (e) { return next(e); } },
  monthlySupplierPdf(req, res, next) { try { const doc = orders.buildMonthlySupplierDocument(req.app.locals.db, req.params.supplierId, req.query); const bytes = documents.generatePdf({ ...doc, text: doc.text }); res.setHeader('Content-Type','application/pdf'); res.setHeader('Content-Disposition',`attachment; filename="${doc.filename_base}.pdf"`); res.setHeader('Content-Length',bytes.length); return res.end(bytes); } catch (e) { return next(e); } },
  shareText(req,res,next){try{return respond(res,documents.buildOrderDocument(req.app.locals.db,req.params.id));}catch(e){return next(e);}},
  pdf(req,res,next){try{const doc=documents.buildOrderDocument(req.app.locals.db,req.params.id);const bytes=documents.generatePdf(doc);res.setHeader('Content-Type','application/pdf');res.setHeader('Content-Disposition',`attachment; filename="${doc.filename_base}.pdf"`);res.setHeader('Content-Length',bytes.length);return res.end(bytes);}catch(e){return next(e);}},
  replenishment(req, res, next) { try { return respond(res, orders.upsertReplenishmentSetting(req.app.locals.db, req.params.productId, req.body || {})); } catch (e) { return next(e); } }
};
module.exports = controller;
