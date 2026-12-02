const purchases = require('../services/purchases.service');
function respond(res, data, status = 200) { return res.status(status).json({ success: true, data }); }

const controller = {
  list(req, res, next) { try { return respond(res, purchases.listPurchaseOrders(req.app.locals.db, req.query)); } catch (e) { return next(e); } },
  create(req, res, next) { try { return respond(res, purchases.createPurchaseOrder(req.app.locals.db, req.body || {}), 201); } catch (e) { return next(e); } },
  get(req, res, next) { try { return respond(res, purchases.getPurchaseOrder(req.app.locals.db, req.params.id)); } catch (e) { return next(e); } },
  status(req, res, next) { try { return respond(res, purchases.updatePurchaseStatus(req.app.locals.db, req.params.id, req.body?.status, req.body?.reason)); } catch (e) { return next(e); } },
  receive(req, res, next) { try { return respond(res, purchases.createReceipt(req.app.locals.db, req.params.id, req.body || {}), 201); } catch (e) { return next(e); } },
  shareText(req, res, next) { try { return respond(res, { text: purchases.getPurchaseOrder(req.app.locals.db, req.params.id).share_text }); } catch (e) { return next(e); } }
};

module.exports = controller;
