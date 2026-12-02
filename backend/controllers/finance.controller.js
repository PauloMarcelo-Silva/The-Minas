'use strict';
const finance = require('../services/finance.service');
const { AppError } = require('../services/catalog.service');
function respond(res, data, status = 200) { return res.status(status).json({ success: true, data }); }
function active(body) {
  if (typeof body.active === 'boolean') return body.active;
  if (body.active === 1 || body.active === '1' || body.active === 'true') return true;
  if (body.active === 0 || body.active === '0' || body.active === 'false') return false;
  throw new AppError('Informe active como true ou false.');
}
module.exports = {
  summary(req,res,next){try{return respond(res,finance.getFinancialSummary(req.app.locals.db,req.query));}catch(e){return next(e);}},
  receivables(req,res,next){try{return respond(res,finance.listReceivables(req.app.locals.db,req.query));}catch(e){return next(e);}},
  receivableDueDate(req,res,next){try{return respond(res,finance.updateReceivableDueDate(req.app.locals.db,req.params.id,req.body||{}));}catch(e){return next(e);}},
  receivableHistory(req,res,next){try{return respond(res,finance.getReceivablePaymentHistory(req.app.locals.db,req.params.id));}catch(e){return next(e);}},
  customerPayments(req,res,next){try{return respond(res,finance.listCustomerPayments(req.app.locals.db,req.query));}catch(e){return next(e);}},
  createCustomerPayment(req,res,next){try{return respond(res,finance.registerCustomerPayment(req.app.locals.db,req.body||{}),201);}catch(e){return next(e);}},
  payables(req,res,next){try{return respond(res,finance.listPayables(req.app.locals.db,req.query));}catch(e){return next(e);}},
  payable(req,res,next){try{return respond(res,finance.getPayable(req.app.locals.db,req.params.id));}catch(e){return next(e);}},
  purchasesWithoutPayable(req,res,next){try{return respond(res,finance.listPurchasesWithoutPayable(req.app.locals.db));}catch(e){return next(e);}},
  createPayable(req,res,next){try{return respond(res,finance.createPayableFromPurchase(req.app.locals.db,req.body||{}),201);}catch(e){return next(e);}},
  createSupplierPayment(req,res,next){try{return respond(res,finance.registerSupplierPayment(req.app.locals.db,req.body||{}),201);}catch(e){return next(e);}},
  supplierPayments(req,res,next){try{return respond(res,finance.listSupplierPayments(req.app.locals.db,req.query));}catch(e){return next(e);}},
  paymentMethods(req,res,next){try{return respond(res,finance.listPaymentMethods(req.app.locals.db));}catch(e){return next(e);}},
  createPaymentMethod(req,res,next){try{return respond(res,finance.createPaymentMethod(req.app.locals.db,req.body||{}),201);}catch(e){return next(e);}},
  setPaymentMethodStatus(req,res,next){try{return respond(res,finance.setPaymentMethodStatus(req.app.locals.db,req.params.id,active(req.body||{})));}catch(e){return next(e);}},
  expenseCategories(req,res,next){try{return respond(res,finance.listExpenseCategories(req.app.locals.db));}catch(e){return next(e);}},
  createExpenseCategory(req,res,next){try{return respond(res,finance.createExpenseCategory(req.app.locals.db,req.body||{}),201);}catch(e){return next(e);}},
  setExpenseCategoryStatus(req,res,next){try{return respond(res,finance.setExpenseCategoryStatus(req.app.locals.db,req.params.id,active(req.body||{})));}catch(e){return next(e);}},
  expenses(req,res,next){try{return respond(res,finance.listExpenses(req.app.locals.db,req.query));}catch(e){return next(e);}},
  createExpense(req,res,next){try{return respond(res,finance.createExpense(req.app.locals.db,req.body||{}),201);}catch(e){return next(e);}},
  payExpense(req,res,next){try{return respond(res,finance.payExpense(req.app.locals.db,req.params.id,req.body||{}));}catch(e){return next(e);}},
  cancelExpense(req,res,next){try{return respond(res,finance.cancelExpense(req.app.locals.db,req.params.id,req.body?.reason));}catch(e){return next(e);}},
  trips(req,res,next){try{return respond(res,finance.listTrips(req.app.locals.db,req.query));}catch(e){return next(e);}},
  availableTripDeliveries(req,res,next){try{return respond(res,finance.listAvailableTripDeliveries(req.app.locals.db));}catch(e){return next(e);}},
  createTrip(req,res,next){try{return respond(res,finance.createTrip(req.app.locals.db,req.body||{}),201);}catch(e){return next(e);}},
  trip(req,res,next){try{return respond(res,finance.getTrip(req.app.locals.db,req.params.id));}catch(e){return next(e);}},
  tripStatus(req,res,next){try{return respond(res,finance.updateTripStatus(req.app.locals.db,req.params.id,req.body?.status,req.body||{}));}catch(e){return next(e);}},
  allocateTripExpense(req,res,next){try{return respond(res,finance.allocateTripExpense(req.app.locals.db,req.params.tripId,req.params.expenseId,req.body||{}));}catch(e){return next(e);}},
  cashflow(req,res,next){try{return respond(res,finance.listCashTransactions(req.app.locals.db,req.query));}catch(e){return next(e);}},
  profitability(req,res,next){try{return respond(res,finance.getProfitabilityByCustomer(req.app.locals.db,req.query));}catch(e){return next(e);}}
};
