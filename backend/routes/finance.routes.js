'use strict';
const express = require('express');
const c = require('../controllers/finance.controller');
const router = express.Router();

router.get('/finance/summary', c.summary);
router.get('/finance/receivables', c.receivables);
router.patch('/finance/receivables/:id/due-date', c.receivableDueDate);
router.get('/finance/receivables/:id/payments', c.receivableHistory);
router.get('/finance/customer-payments', c.customerPayments);
router.post('/finance/customer-payments', c.createCustomerPayment);
router.get('/finance/payables', c.payables);
router.get('/finance/payables/purchases-without-payable', c.purchasesWithoutPayable);
router.post('/finance/payables', c.createPayable);
router.get('/finance/payables/:id', c.payable);
router.post('/finance/supplier-payments', c.createSupplierPayment);
router.get('/finance/supplier-payments', c.supplierPayments);
router.get('/finance/payment-methods', c.paymentMethods);
router.post('/finance/payment-methods', c.createPaymentMethod);
router.patch('/finance/payment-methods/:id/status', c.setPaymentMethodStatus);
router.get('/finance/cashflow', c.cashflow);
router.get('/finance/profitability/customers', c.profitability);

router.get('/expense-categories', c.expenseCategories);
router.post('/expense-categories', c.createExpenseCategory);
router.patch('/expense-categories/:id/status', c.setExpenseCategoryStatus);
router.get('/expenses', c.expenses);
router.post('/expenses', c.createExpense);
router.patch('/expenses/:id/pay', c.payExpense);
router.patch('/expenses/:id/cancel', c.cancelExpense);
router.get('/trips', c.trips);
router.get('/trips/available-deliveries', c.availableTripDeliveries);
router.post('/trips', c.createTrip);
router.get('/trips/:id', c.trip);
router.patch('/trips/:id/status', c.tripStatus);
router.post('/trips/:tripId/expenses/:expenseId/allocate', c.allocateTripExpense);

module.exports = router;
