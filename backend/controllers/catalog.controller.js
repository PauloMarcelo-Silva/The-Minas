const catalog = require('../services/catalog.service');

function respond(res, data, status = 200) {
  return res.status(status).json({ success: true, data });
}

function activeFromBody(body) {
  if (typeof body.active === 'boolean') return body.active;
  if (body.active === 1 || body.active === '1' || body.active === 'true') return true;
  if (body.active === 0 || body.active === '0' || body.active === 'false') return false;
  throw new catalog.AppError('Informe active como true ou false.');
}

const controller = {
  listCustomers(req, res, next) { try { return respond(res, catalog.listCustomers(req.app.locals.db, req.query)); } catch (e) { return next(e); } },
  getCustomer(req, res, next) { try { return respond(res, catalog.getCustomer(req.app.locals.db, req.params.id)); } catch (e) { return next(e); } },
  createCustomer(req, res, next) { try { return respond(res, catalog.createCustomer(req.app.locals.db, req.body || {}), 201); } catch (e) { return next(e); } },
  updateCustomer(req, res, next) { try { return respond(res, catalog.updateCustomer(req.app.locals.db, req.params.id, req.body || {})); } catch (e) { return next(e); } },
  setCustomerStatus(req, res, next) { try { return respond(res, catalog.setCustomerStatus(req.app.locals.db, req.params.id, activeFromBody(req.body || {}))); } catch (e) { return next(e); } },

  listSuppliers(req, res, next) { try { return respond(res, catalog.listSuppliers(req.app.locals.db, req.query)); } catch (e) { return next(e); } },
  getSupplier(req, res, next) { try { return respond(res, catalog.getSupplier(req.app.locals.db, req.params.id)); } catch (e) { return next(e); } },
  createSupplier(req, res, next) { try { return respond(res, catalog.createSupplier(req.app.locals.db, req.body || {}), 201); } catch (e) { return next(e); } },
  updateSupplier(req, res, next) { try { return respond(res, catalog.updateSupplier(req.app.locals.db, req.params.id, req.body || {})); } catch (e) { return next(e); } },
  setSupplierStatus(req, res, next) { try { return respond(res, catalog.setSupplierStatus(req.app.locals.db, req.params.id, activeFromBody(req.body || {}))); } catch (e) { return next(e); } },
  listSupplierProducts(req, res, next) { try { return respond(res, catalog.listSupplierProducts(req.app.locals.db, req.params.id, req.query)); } catch (e) { return next(e); } },
  addSupplierProduct(req, res, next) { try { return respond(res, catalog.addProductToSupplier(req.app.locals.db, req.params.id, req.body || {}), 201); } catch (e) { return next(e); } },
  updateSupplierProduct(req, res, next) { try { return respond(res, catalog.updateSupplierProduct(req.app.locals.db, req.params.id, req.params.productId, req.body || {})); } catch (e) { return next(e); } },
  setSupplierProductStatus(req, res, next) { try { return respond(res, catalog.setSupplierProductStatus(req.app.locals.db, req.params.id, req.params.productId, activeFromBody(req.body || {}))); } catch (e) { return next(e); } },
  supplierProductHistory(req, res, next) { try { return respond(res, catalog.getSupplierProductHistory(req.app.locals.db, req.params.id, req.params.productId)); } catch (e) { return next(e); } },

  listProducts(req, res, next) { try { return respond(res, catalog.listProducts(req.app.locals.db, req.query)); } catch (e) { return next(e); } },
  getProduct(req, res, next) { try { return respond(res, catalog.getProduct(req.app.locals.db, req.params.id)); } catch (e) { return next(e); } },
  createProduct(req, res, next) { try { return respond(res, catalog.createProduct(req.app.locals.db, req.body || {}), 201); } catch (e) { return next(e); } },
  updateProduct(req, res, next) { try { return respond(res, catalog.updateProduct(req.app.locals.db, req.params.id, req.body || {})); } catch (e) { return next(e); } },
  setProductStatus(req, res, next) { try { return respond(res, catalog.setProductStatus(req.app.locals.db, req.params.id, activeFromBody(req.body || {}))); } catch (e) { return next(e); } },

  auditHistory(req, res, next) { try { return respond(res, catalog.getAuditHistory(req.app.locals.db, req.params.entityType, req.params.entityId)); } catch (e) { return next(e); } }
};

module.exports = controller;
