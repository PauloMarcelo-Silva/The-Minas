'use strict';

const { AppError } = require('./catalog.service');

function localToday() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function requireId(value, label = 'Identificador') {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new AppError(`${label} inválido.`);
  return id;
}

function cleanText(value, label, max = 500, required = false) {
  if (value === undefined || value === null || String(value).trim() === '') {
    if (required) throw new AppError(`Informe ${label}.`);
    return null;
  }
  const result = String(value).trim();
  if (result.length > max) throw new AppError(`${label} deve ter no máximo ${max} caracteres.`);
  return result;
}

function cleanDate(value, label, required = true) {
  if ((value === undefined || value === null || value === '') && !required) return null;
  const result = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result)) throw new AppError(`${label} inválida.`);
  const parsed = new Date(`${result}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== result) throw new AppError(`${label} inválida.`);
  return result;
}

function moneyCents(value, centsValue, label, { required = true, allowZero = false } = {}) {
  let cents;
  if (centsValue !== undefined && centsValue !== null && centsValue !== '') {
    cents = Number(centsValue);
    if (!Number.isSafeInteger(cents)) throw new AppError(`${label} inválido.`);
  } else if (value !== undefined && value !== null && value !== '') {
    let raw = String(value).trim().replace(/^R\$\s*/i, '');
    if (raw.includes(',')) raw = raw.replace(/\./g, '').replace(',', '.');
    if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) throw new AppError(`${label} deve ser um valor monetário válido.`);
    const [whole, fraction = ''] = raw.split('.');
    cents = Number(whole) * 100 + Number((fraction + '00').slice(0, 2));
  } else if (!required) return null;
  else throw new AppError(`Informe ${label}.`);
  if (!Number.isSafeInteger(cents) || cents < (allowZero ? 0 : 1)) throw new AppError(`${label} deve ser ${allowZero ? 'maior ou igual a zero' : 'maior que zero'}.`);
  return cents;
}

function audit(db, entityType, entityId, action, before, after, reason) {
  db.prepare(`INSERT INTO audit_logs(entity_type,entity_id,action,before_json,after_json,reason)
    VALUES(?,?,?,?,?,?)`).run(entityType, entityId, action, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, reason || null);
}

function methodId(db, value) {
  if (value === undefined || value === null || value === '') return null;
  const id = requireId(value, 'Forma de pagamento');
  const row = db.prepare('SELECT id FROM payment_methods WHERE id=? AND is_active=1').get(id);
  if (!row) throw new AppError('Forma de pagamento não encontrada ou inativa.', 404);
  return id;
}

function sumAllocated(db, table, fk, id) {
  return Number(db.prepare(`SELECT COALESCE(SUM(amount_cents),0) AS total FROM ${table} WHERE ${fk}=?`).get(id).total);
}

function receivableStatus(row, today = localToday()) {
  if (row.status === 'cancelled') return 'cancelled';
  const balance = Number(row.total_cents) - Number(row.paid_cents || 0);
  if (balance <= 0) return 'paid';
  if (Number(row.paid_cents || 0) > 0) return row.due_date && row.due_date < today ? 'overdue' : 'partial';
  return row.due_date && row.due_date < today ? 'overdue' : 'open';
}

function refreshReceivableStatus(db, receivableId, today) {
  const row = db.prepare(`SELECT r.*,COALESCE((SELECT SUM(pa.amount_cents) FROM payment_allocations pa JOIN payments p ON p.id=pa.payment_id AND p.voided_at IS NULL WHERE pa.receivable_id=r.id),0) AS paid_cents
    FROM receivables r WHERE r.id=?`).get(receivableId);
  if (!row) throw new AppError('Conta a receber não encontrada.', 404);
  const status = receivableStatus(row, today);
  db.prepare('UPDATE receivables SET status=? WHERE id=?').run(status, receivableId);
  return status;
}

function receivableRows(db, query = {}) {
  const from = query.from ? cleanDate(query.from, 'Data inicial') : null;
  const to = query.to ? cleanDate(query.to, 'Data final') : null;
  if (from && to && from > to) throw new AppError('A data inicial não pode ser posterior à data final.');
  const q = cleanText(query.q, 'Busca', 100, false);
  const like = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : null;
  const rows = db.prepare(`SELECT r.*,s.sale_number,s.sold_at,c.name AS customer_name,
      d.delivery_number,COALESCE((SELECT SUM(pa.amount_cents) FROM payment_allocations pa JOIN payments p ON p.id=pa.payment_id AND p.voided_at IS NULL WHERE pa.receivable_id=r.id),0) AS paid_cents
    FROM receivables r JOIN sales s ON s.id=r.sale_id JOIN customers c ON c.id=r.customer_id
    JOIN deliveries d ON d.id=s.delivery_id
    WHERE (? IS NULL OR date(s.sold_at)>=date(?)) AND (? IS NULL OR date(s.sold_at)<=date(?))
      AND (? IS NULL OR c.name LIKE ? ESCAPE '\\' OR s.sale_number LIKE ? ESCAPE '\\' OR d.delivery_number LIKE ? ESCAPE '\\')
    ORDER BY COALESCE(r.due_date,'9999-12-31'),s.sold_at DESC,r.id DESC`).all(from, from, to, to, like, like, like, like);
  return rows.map((row) => ({ ...row, balance_cents: Math.max(0, Number(row.total_cents) - Number(row.paid_cents)), status: receivableStatus(row) }))
    .filter((row) => !query.status || query.status === 'all' || row.status === query.status);
}

function listReceivables(db, query = {}) {
  if (query.status && !['all','open','partial','paid','overdue','cancelled'].includes(query.status)) throw new AppError('Filtro de contas a receber inválido.');
  return receivableRows(db, query);
}

function updateReceivableDueDate(db, receivableId, input) {
  const id = requireId(receivableId, 'Conta a receber');
  const before = db.prepare('SELECT * FROM receivables WHERE id=?').get(id);
  if (!before) throw new AppError('Conta a receber não encontrada.', 404);
  if (before.status === 'cancelled') throw new AppError('Conta cancelada não pode ser alterada.', 409);
  const dueDate = cleanDate(input.due_date, 'Vencimento', false);
  return db.transaction(() => {
    db.prepare('UPDATE receivables SET due_date=? WHERE id=?').run(dueDate, id);
    refreshReceivableStatus(db, id);
    const after = db.prepare('SELECT * FROM receivables WHERE id=?').get(id);
    audit(db, 'receivable', id, 'update', before, after, 'Alteração do vencimento');
    return listReceivables(db).find((row) => row.id === id);
  })();
}

function getReceivablePaymentHistory(db, receivableId) {
  const id = requireId(receivableId, 'Conta a receber');
  const exists = db.prepare('SELECT id FROM receivables WHERE id=?').get(id);
  if (!exists) throw new AppError('Conta a receber não encontrada.', 404);
  return db.prepare(`SELECT p.*,pm.name AS payment_method_name,pa.amount_cents AS allocated_cents
    FROM payment_allocations pa JOIN payments p ON p.id=pa.payment_id
    LEFT JOIN payment_methods pm ON pm.id=p.payment_method_id
    WHERE pa.receivable_id=? ORDER BY p.paid_at DESC,p.id DESC`).all(id);
}

function registerCustomerPayment(db, input) {
  const allocationsInput = Array.isArray(input.allocations) && input.allocations.length
    ? input.allocations
    : [{ receivable_id: input.receivable_id ?? input.receivableId, amount: input.amount, amount_cents: input.amount_cents }];
  if (!allocationsInput.length) throw new AppError('Selecione pelo menos uma conta a receber.');
  const allocations = allocationsInput.map((item, index) => ({
    receivable_id: requireId(item.receivable_id ?? item.receivableId, `Conta ${index + 1}`),
    amount_cents: moneyCents(item.amount, item.amount_cents, `Valor da alocação ${index + 1}`)
  }));
  if (new Set(allocations.map(item => item.receivable_id)).size !== allocations.length) throw new AppError('A mesma conta a receber não pode aparecer duas vezes no mesmo lançamento.');
  const amountFromAllocations = allocations.reduce((sum, item) => sum + item.amount_cents, 0);
  const amountCents = moneyCents(input.amount, input.amount_cents, 'Valor recebido', { required: false });
  if (amountCents !== null && amountCents !== amountFromAllocations) throw new AppError('O valor recebido deve ser igual à soma das alocações selecionadas.');
  const customerId = input.customer_id || input.customerId ? requireId(input.customer_id ?? input.customerId, 'Cliente') : null;
  const paidAt = cleanDate(input.paid_at ?? input.paidAt, 'Data do recebimento');
  const paymentMethodId = methodId(db, input.payment_method_id ?? input.paymentMethodId);
  const reference = cleanText(input.reference, 'Referência', 120, false);
  const notes = cleanText(input.notes, 'Observação', 1000, false);

  return db.transaction(() => {
    const resolvedCustomer = customerId || Number(db.prepare('SELECT customer_id FROM receivables WHERE id=?').get(allocations[0].receivable_id)?.customer_id || 0);
    if (!resolvedCustomer) throw new AppError('Cliente não encontrado.', 404);
    const checked = allocations.map((allocation) => {
      const row = db.prepare(`SELECT r.*,COALESCE((SELECT SUM(pa.amount_cents) FROM payment_allocations pa JOIN payments p ON p.id=pa.payment_id AND p.voided_at IS NULL WHERE pa.receivable_id=r.id),0) AS paid_cents
        FROM receivables r WHERE r.id=?`).get(allocation.receivable_id);
      if (!row) throw new AppError(`Conta a receber ${allocation.receivable_id} não encontrada.`, 404);
      if (row.customer_id !== resolvedCustomer) throw new AppError('Todas as contas selecionadas devem pertencer ao mesmo cliente.', 409);
      if (row.status === 'cancelled') throw new AppError('Não é possível receber uma conta cancelada.', 409);
      const balance = Number(row.total_cents) - Number(row.paid_cents);
      if (allocation.amount_cents > balance) throw new AppError(`O recebimento excede o saldo da venda ${row.sale_id}. Saldo: ${(balance / 100).toFixed(2)}.`, 409);
      return row;
    });
    const payment = db.prepare(`INSERT INTO payments(customer_id,paid_at,amount_cents,payment_method_id,reference,notes)
      VALUES(?,?,?,?,?,?)`).run(resolvedCustomer, paidAt, amountFromAllocations, paymentMethodId, reference, notes);
    const paymentId = Number(payment.lastInsertRowid);
    const insert = db.prepare('INSERT INTO payment_allocations(payment_id,receivable_id,amount_cents) VALUES(?,?,?)');
    for (const allocation of allocations) {
      insert.run(paymentId, allocation.receivable_id, allocation.amount_cents);
      refreshReceivableStatus(db, allocation.receivable_id, paidAt);
    }
    db.prepare(`INSERT INTO cash_transactions(transaction_type,source_type,source_id,transaction_date,amount_cents,payment_method_id,notes)
      VALUES('inflow','customer_payment',?,?,?, ?,?)`).run(paymentId, paidAt, amountFromAllocations, paymentMethodId, notes);
    const after = db.prepare(`SELECT p.*,pm.name AS payment_method_name FROM payments p LEFT JOIN payment_methods pm ON pm.id=p.payment_method_id WHERE p.id=?`).get(paymentId);
    audit(db, 'customer_payment', paymentId, 'create', null, { ...after, allocations }, 'Recebimento de cliente registrado');
    return { ...after, allocations };
  })();
}

function listCustomerPayments(db, query = {}) {
  const customerId = query.customer_id ? requireId(query.customer_id, 'Cliente') : null;
  return db.prepare(`SELECT p.*,c.name AS customer_name,pm.name AS payment_method_name,
      COALESCE((SELECT SUM(pa.amount_cents) FROM payment_allocations pa WHERE pa.payment_id=p.id AND p.voided_at IS NULL),0) AS allocated_cents
    FROM payments p JOIN customers c ON c.id=p.customer_id LEFT JOIN payment_methods pm ON pm.id=p.payment_method_id
    WHERE (? IS NULL OR p.customer_id=?) ORDER BY p.paid_at DESC,p.id DESC`).all(customerId, customerId).map((payment) => ({
      ...payment,
      allocations: db.prepare(`SELECT pa.*,s.sale_number,r.due_date FROM payment_allocations pa JOIN receivables r ON r.id=pa.receivable_id JOIN sales s ON s.id=r.sale_id WHERE pa.payment_id=?`).all(payment.id)
    }));
}

function payableStatus(db, payableId, today = localToday()) {
  const payable = db.prepare('SELECT * FROM accounts_payable WHERE id=?').get(payableId);
  if (!payable) throw new AppError('Conta a pagar não encontrada.', 404);
  const installments = db.prepare(`SELECT pi.*,COALESCE((SELECT SUM(spa.amount_cents) FROM supplier_payment_allocations spa JOIN supplier_payments sp ON sp.id=spa.supplier_payment_id AND sp.voided_at IS NULL WHERE spa.payable_installment_id=pi.id),0) AS paid_cents
    FROM payable_installments pi WHERE pi.accounts_payable_id=?`).all(payableId);
  if (payable.status === 'cancelled') {
    const totalPaid = installments.reduce((sum, item) => sum + Number(item.paid_cents), 0);
    return { status: 'cancelled', total_paid_cents: totalPaid,
      balance_cents: Math.max(0, Number(payable.total_cents) - totalPaid), installments };
  }
  let totalPaid = 0;
  let overdue = false;
  for (const installment of installments) {
    totalPaid += Number(installment.paid_cents);
    const balance = Number(installment.amount_cents) - Number(installment.paid_cents);
    const status = balance <= 0 ? 'paid' : Number(installment.paid_cents) > 0 ? (installment.due_date < today ? 'overdue' : 'partial') : (installment.due_date < today ? 'overdue' : 'open');
    overdue ||= status === 'overdue';
    if (installment.status !== status) db.prepare('UPDATE payable_installments SET status=? WHERE id=?').run(status, installment.id);
  }
  const balance = Number(payable.total_cents) - totalPaid;
  const status = balance <= 0 ? 'paid' : overdue ? 'overdue' : totalPaid > 0 ? 'partial' : 'open';
  if (payable.status !== status) db.prepare('UPDATE accounts_payable SET status=? WHERE id=?').run(status, payableId);
  return { status, total_paid_cents: totalPaid, balance_cents: Math.max(0, balance), installments };
}

function getPayable(db, payableId) {
  const id = requireId(payableId, 'Conta a pagar');
  const payable = db.prepare(`SELECT ap.*,s.name AS supplier_name,po.purchase_number,po.ordered_at
    FROM accounts_payable ap JOIN suppliers s ON s.id=ap.supplier_id JOIN purchase_orders po ON po.id=ap.purchase_order_id WHERE ap.id=?`).get(id);
  if (!payable) throw new AppError('Conta a pagar não encontrada.', 404);
  const status = payableStatus(db, id);
  const installments = db.prepare(`SELECT pi.*,COALESCE((SELECT SUM(spa.amount_cents) FROM supplier_payment_allocations spa JOIN supplier_payments sp ON sp.id=spa.supplier_payment_id AND sp.voided_at IS NULL WHERE spa.payable_installment_id=pi.id),0) AS paid_cents
    FROM payable_installments pi WHERE pi.accounts_payable_id=? ORDER BY pi.installment_number`).all(id).map((item) => ({
      ...item, balance_cents: Math.max(0, Number(item.amount_cents) - Number(item.paid_cents))
    }));
  return { ...payable, ...status, installments };
}

function listPayables(db, query = {}) {
  if (query.status && !['all','open','partial','paid','overdue','cancelled'].includes(query.status)) throw new AppError('Filtro de contas a pagar inválido.');
  const rows = db.prepare(`SELECT ap.id FROM accounts_payable ap JOIN suppliers s ON s.id=ap.supplier_id
    WHERE (? IS NULL OR s.name LIKE ? ESCAPE '\\' OR ap.description LIKE ? ESCAPE '\\') ORDER BY ap.created_at DESC,ap.id DESC`)
    .all(query.q ? `%${String(query.q).replace(/[\\%_]/g, '\\$&')}%` : null, query.q ? `%${String(query.q).replace(/[\\%_]/g, '\\$&')}%` : null, query.q ? `%${String(query.q).replace(/[\\%_]/g, '\\$&')}%` : null);
  return rows.map((row) => getPayable(db, row.id)).filter((row) => !query.status || query.status === 'all' || row.status === query.status);
}

function listPurchasesWithoutPayable(db) {
  return db.prepare(`SELECT po.id,po.purchase_number,po.ordered_at,po.total_estimated_cents,po.payment_terms,s.name AS supplier_name
    FROM purchase_orders po JOIN suppliers s ON s.id=po.supplier_id
    LEFT JOIN accounts_payable ap ON ap.purchase_order_id=po.id
    WHERE po.status<>'cancelled' AND ap.id IS NULL ORDER BY po.ordered_at DESC,po.id DESC`).all();
}

function addDays(date, days) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function createPayableFromPurchase(db, input) {
  const purchaseId = requireId(input.purchase_order_id ?? input.purchaseOrderId, 'Compra');
  const purchase = db.prepare('SELECT * FROM purchase_orders WHERE id=?').get(purchaseId);
  if (!purchase) throw new AppError('Compra não encontrada.', 404);
  if (purchase.status === 'cancelled') throw new AppError('Não é possível gerar conta a pagar para compra cancelada.', 409);
  if (db.prepare('SELECT id FROM accounts_payable WHERE purchase_order_id=?').get(purchaseId)) throw new AppError('Esta compra já possui conta a pagar.', 409);
  const total = moneyCents(input.total, input.total_cents, 'Valor da obrigação', { required: false }) ?? Number(purchase.total_estimated_cents);
  if (total < 1) throw new AppError('O valor da obrigação deve ser maior que zero.');
  const firstDueDate = cleanDate(input.first_due_date ?? input.due_date, 'Primeiro vencimento');
  const count = Number(input.installments ?? 1);
  if (!Number.isSafeInteger(count) || count < 1 || count > 36) throw new AppError('Informe entre 1 e 36 parcelas.');
  if (count > total) throw new AppError('A quantidade de parcelas não pode superar o total em centavos da obrigação.');
  const intervalDays = Number(input.interval_days ?? 30);
  if (!Number.isSafeInteger(intervalDays) || intervalDays < 1 || intervalDays > 365) throw new AppError('Intervalo entre parcelas deve ser de 1 a 365 dias.');
  const description = cleanText(input.description, 'Descrição', 300, false) || `Compra ${purchase.purchase_number}`;
  return db.transaction(() => {
    const result = db.prepare(`INSERT INTO accounts_payable(purchase_order_id,supplier_id,description,total_cents,status)
      VALUES(?,?,?,?, 'open')`).run(purchaseId, purchase.supplier_id, description, total);
    const payableId = Number(result.lastInsertRowid);
    const base = Math.floor(total / count);
    const insert = db.prepare(`INSERT INTO payable_installments(accounts_payable_id,installment_number,due_date,amount_cents,status)
      VALUES(?,?,?,?, 'open')`);
    for (let i = 0; i < count; i++) insert.run(payableId, i + 1, addDays(firstDueDate, i * intervalDays), base + (i === count - 1 ? total - base * count : 0));
    audit(db, 'accounts_payable', payableId, 'create', null, getPayable(db, payableId), 'Conta a pagar gerada a partir de compra');
    return getPayable(db, payableId);
  })();
}

function registerSupplierPayment(db, input) {
  const allocationsInput = Array.isArray(input.allocations) && input.allocations.length
    ? input.allocations
    : [{ installment_id: input.installment_id ?? input.installmentId, amount: input.amount, amount_cents: input.amount_cents }];
  if (!allocationsInput.length) throw new AppError('Selecione pelo menos uma parcela.');
  const allocations = allocationsInput.map((item, index) => ({
    installment_id: requireId(item.installment_id ?? item.installmentId, `Parcela ${index + 1}`),
    amount_cents: moneyCents(item.amount, item.amount_cents, `Valor da parcela ${index + 1}`)
  }));
  if (new Set(allocations.map(item => item.installment_id)).size !== allocations.length) throw new AppError('A mesma parcela não pode aparecer duas vezes no mesmo pagamento.');
  const amount = allocations.reduce((sum, item) => sum + item.amount_cents, 0);
  const paidAt = cleanDate(input.paid_at ?? input.paidAt, 'Data do pagamento');
  const paymentMethodId = methodId(db, input.payment_method_id ?? input.paymentMethodId);
  const reference = cleanText(input.reference, 'Referência', 120, false);
  const notes = cleanText(input.notes, 'Observação', 1000, false);
  return db.transaction(() => {
    const installmentRows = allocations.map((allocation) => {
      const row = db.prepare(`SELECT pi.*,ap.supplier_id,ap.id AS payable_id,ap.status AS payable_status,
        COALESCE((SELECT SUM(spa.amount_cents) FROM supplier_payment_allocations spa JOIN supplier_payments sp ON sp.id=spa.supplier_payment_id AND sp.voided_at IS NULL WHERE spa.payable_installment_id=pi.id),0) AS paid_cents
        FROM payable_installments pi JOIN accounts_payable ap ON ap.id=pi.accounts_payable_id WHERE pi.id=?`).get(allocation.installment_id);
      if (!row) throw new AppError(`Parcela ${allocation.installment_id} não encontrada.`, 404);
      if (row.payable_status === 'cancelled') throw new AppError('Conta a pagar cancelada não pode receber pagamento.', 409);
      const balance = Number(row.amount_cents) - Number(row.paid_cents);
      if (allocation.amount_cents > balance) throw new AppError(`O pagamento excede o saldo da parcela ${row.installment_number}.`, 409);
      return row;
    });
    const supplierId = input.supplier_id || input.supplierId ? requireId(input.supplier_id ?? input.supplierId, 'Fornecedor') : installmentRows[0].supplier_id;
    if (installmentRows.some((row) => row.supplier_id !== supplierId)) throw new AppError('Todas as parcelas devem pertencer ao mesmo fornecedor.', 409);
    const payment = db.prepare(`INSERT INTO supplier_payments(supplier_id,paid_at,amount_cents,payment_method_id,reference,notes)
      VALUES(?,?,?,?,?,?)`).run(supplierId, paidAt, amount, paymentMethodId, reference, notes);
    const paymentId = Number(payment.lastInsertRowid);
    const insert = db.prepare(`INSERT INTO supplier_payment_allocations(supplier_payment_id,payable_installment_id,amount_cents) VALUES(?,?,?)`);
    for (const allocation of allocations) insert.run(paymentId, allocation.installment_id, allocation.amount_cents);
    db.prepare(`INSERT INTO cash_transactions(transaction_type,source_type,source_id,transaction_date,amount_cents,payment_method_id,notes)
      VALUES('outflow','supplier_payment',?,?,?, ?,?)`).run(paymentId, paidAt, amount, paymentMethodId, notes);
    for (const row of installmentRows) payableStatus(db, row.payable_id, paidAt);
    const after = db.prepare(`SELECT sp.*,s.name AS supplier_name,pm.name AS payment_method_name FROM supplier_payments sp
      JOIN suppliers s ON s.id=sp.supplier_id LEFT JOIN payment_methods pm ON pm.id=sp.payment_method_id WHERE sp.id=?`).get(paymentId);
    audit(db, 'supplier_payment', paymentId, 'create', null, { ...after, allocations }, 'Pagamento de fornecedor registrado');
    return { ...after, allocations };
  })();
}

function listSupplierPayments(db, query = {}) {
  const supplierId = query.supplier_id ? requireId(query.supplier_id, 'Fornecedor') : null;
  return db.prepare(`SELECT sp.*,s.name AS supplier_name,pm.name AS payment_method_name FROM supplier_payments sp
    JOIN suppliers s ON s.id=sp.supplier_id LEFT JOIN payment_methods pm ON pm.id=sp.payment_method_id
    WHERE (? IS NULL OR sp.supplier_id=?) ORDER BY sp.paid_at DESC,sp.id DESC`).all(supplierId, supplierId);
}

function listPaymentMethods(db) { return db.prepare('SELECT * FROM payment_methods ORDER BY is_active DESC,name COLLATE NOCASE').all(); }
function createPaymentMethod(db, input) {
  const name = cleanText(input.name, 'Nome da forma de pagamento', 80, true);
  try {
    const result = db.prepare('INSERT INTO payment_methods(name) VALUES(?)').run(name);
    const row = db.prepare('SELECT * FROM payment_methods WHERE id=?').get(Number(result.lastInsertRowid));
    audit(db, 'payment_method', row.id, 'create', null, row, 'Cadastro de forma de pagamento');
    return row;
  } catch (error) {
    if (/UNIQUE constraint failed/i.test(error.message)) throw new AppError('Esta forma de pagamento já existe.', 409);
    throw error;
  }
}
function setPaymentMethodStatus(db, idValue, active) {
  const id = requireId(idValue, 'Forma de pagamento');
  const before = db.prepare('SELECT * FROM payment_methods WHERE id=?').get(id);
  if (!before) throw new AppError('Forma de pagamento não encontrada.', 404);
  db.prepare(`UPDATE payment_methods SET is_active=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).run(active ? 1 : 0, id);
  const after = db.prepare('SELECT * FROM payment_methods WHERE id=?').get(id);
  audit(db, 'payment_method', id, active ? 'reactivate' : 'deactivate', before, after, 'Alteração da forma de pagamento');
  return after;
}

function listExpenseCategories(db) { return db.prepare('SELECT * FROM expense_categories ORDER BY is_active DESC,name COLLATE NOCASE').all(); }
function createExpenseCategory(db, input) {
  const name = cleanText(input.name, 'Nome da categoria', 100, true);
  const description = cleanText(input.description, 'Descrição', 300, false);
  try {
    const result = db.prepare('INSERT INTO expense_categories(name,description) VALUES(?,?)').run(name, description);
    const row = db.prepare('SELECT * FROM expense_categories WHERE id=?').get(Number(result.lastInsertRowid));
    audit(db, 'expense_category', row.id, 'create', null, row, 'Cadastro de categoria de despesa');
    return row;
  } catch (error) {
    if (/UNIQUE constraint failed/i.test(error.message)) throw new AppError('Esta categoria já existe.', 409);
    throw error;
  }
}
function setExpenseCategoryStatus(db, idValue, active) {
  const id = requireId(idValue, 'Categoria');
  const before = db.prepare('SELECT * FROM expense_categories WHERE id=?').get(id);
  if (!before) throw new AppError('Categoria não encontrada.', 404);
  db.prepare(`UPDATE expense_categories SET is_active=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).run(active ? 1 : 0, id);
  const after = db.prepare('SELECT * FROM expense_categories WHERE id=?').get(id);
  audit(db, 'expense_category', id, active ? 'reactivate' : 'deactivate', before, after, 'Alteração da categoria');
  return after;
}

function listExpenses(db, query = {}) {
  const from = query.from ? cleanDate(query.from, 'Data inicial') : null;
  const to = query.to ? cleanDate(query.to, 'Data final') : null;
  if (from && to && from > to) throw new AppError('A data inicial não pode ser posterior à data final.');
  const rows = db.prepare(`SELECT e.*,ec.name AS category_name,t.trip_number,t.destination,pm.name AS payment_method_name
    FROM expenses e JOIN expense_categories ec ON ec.id=e.expense_category_id
    LEFT JOIN trip_expenses te ON te.expense_id=e.id LEFT JOIN trips t ON t.id=te.trip_id
    LEFT JOIN payment_methods pm ON pm.id=e.payment_method_id
    WHERE (? IS NULL OR date(COALESCE(e.competence_date,e.incurred_on))>=date(?))
      AND (? IS NULL OR date(COALESCE(e.competence_date,e.incurred_on))<=date(?))
    ORDER BY e.incurred_on DESC,e.id DESC`).all(from, from, to, to);
  const today = localToday();
  return rows.map((row) => ({ ...row, is_overdue: row.status === 'pending' && row.due_date && row.due_date < today }));
}

function createExpense(db, input) {
  const categoryId = requireId(input.expense_category_id ?? input.category_id, 'Categoria');
  const category = db.prepare('SELECT * FROM expense_categories WHERE id=? AND is_active=1').get(categoryId);
  if (!category) throw new AppError('Categoria não encontrada ou inativa.', 404);
  const description = cleanText(input.description, 'Descrição', 240, true);
  const incurredOn = cleanDate(input.incurred_on ?? input.date, 'Data da despesa');
  const competenceDate = cleanDate(input.competence_date, 'Data de competência', false);
  const dueDate = cleanDate(input.due_date, 'Vencimento', false);
  const amount = moneyCents(input.amount, input.amount_cents, 'Valor da despesa', { allowZero: true });
  const status = String(input.status || 'pending');
  if (!['pending', 'paid'].includes(status)) throw new AppError('Situação inicial da despesa inválida.');
  const paidAt = status === 'paid' ? cleanDate(input.paid_at || incurredOn, 'Data do pagamento') : null;
  const paymentMethodId = status === 'paid' ? methodId(db, input.payment_method_id) : null;
  const notes = cleanText(input.notes, 'Observações', 1000, false);
  const tripId = input.trip_id ? requireId(input.trip_id, 'Viagem') : null;
  if (tripId) {
    const trip = db.prepare('SELECT * FROM trips WHERE id=?').get(tripId);
    if (!trip || trip.status === 'cancelled') throw new AppError('Viagem não encontrada ou cancelada.', 404);
  }
  return db.transaction(() => {
    const result = db.prepare(`INSERT INTO expenses(expense_category_id,description,incurred_on,competence_date,amount_cents,status,paid_at,payment_method_id,notes,due_date)
      VALUES(?,?,?,?,?,?,?,?,?,?)`).run(categoryId, description, incurredOn, competenceDate, amount, status, paidAt, paymentMethodId, notes, dueDate);
    const expenseId = Number(result.lastInsertRowid);
    if (tripId) db.prepare('INSERT INTO trip_expenses(trip_id,expense_id) VALUES(?,?)').run(tripId, expenseId);
    if (status === 'paid' && amount > 0) {
      db.prepare(`INSERT INTO cash_transactions(transaction_type,source_type,source_id,transaction_date,amount_cents,payment_method_id,notes)
        VALUES('outflow','expense',?,?,?, ?,?)`).run(expenseId, paidAt, amount, paymentMethodId, notes);
    }
    const after = db.prepare('SELECT * FROM expenses WHERE id=?').get(expenseId);
    audit(db, 'expense', expenseId, 'create', null, after, 'Despesa registrada');
    return after;
  })();
}

function payExpense(db, expenseIdValue, input) {
  const id = requireId(expenseIdValue, 'Despesa');
  const paidAt = cleanDate(input.paid_at, 'Data do pagamento');
  const paymentMethodId = methodId(db, input.payment_method_id);
  return db.transaction(() => {
    const before = db.prepare('SELECT * FROM expenses WHERE id=?').get(id);
    if (!before) throw new AppError('Despesa não encontrada.', 404);
    if (before.status !== 'pending') throw new AppError('Somente despesas pendentes podem ser pagas.', 409);
    db.prepare(`UPDATE expenses SET status='paid',paid_at=?,payment_method_id=? WHERE id=?`).run(paidAt, paymentMethodId, id);
    if (before.amount_cents > 0) db.prepare(`INSERT INTO cash_transactions(transaction_type,source_type,source_id,transaction_date,amount_cents,payment_method_id,notes)
      VALUES('outflow','expense',?,?,?, ?,?)`).run(id, paidAt, before.amount_cents, paymentMethodId, before.notes);
    const after = db.prepare('SELECT * FROM expenses WHERE id=?').get(id);
    audit(db, 'expense', id, 'update', before, after, 'Despesa paga');
    return after;
  })();
}

function cancelExpense(db, expenseIdValue, reason) {
  const id = requireId(expenseIdValue, 'Despesa');
  const before = db.prepare('SELECT * FROM expenses WHERE id=?').get(id);
  if (!before) throw new AppError('Despesa não encontrada.', 404);
  if (before.status === 'paid') throw new AppError('Despesa paga não pode ser cancelada sem estorno financeiro.', 409);
  if (before.status === 'cancelled') return before;
  return db.transaction(() => {
    db.prepare("UPDATE expenses SET status='cancelled' WHERE id=?").run(id);
    const after = db.prepare('SELECT * FROM expenses WHERE id=?').get(id);
    audit(db, 'expense', id, 'cancel', before, after, cleanText(reason, 'Motivo', 500, false) || 'Cancelamento de despesa pendente');
    return after;
  })();
}

function tripNumber(db, dateValue) {
  const month = dateValue.slice(0, 7).replace('-', '');
  const prefix = `VIA-${month}-`;
  const last = db.prepare('SELECT trip_number FROM trips WHERE trip_number LIKE ? ORDER BY id DESC LIMIT 1').get(`${prefix}%`);
  return prefix + String(last ? Number(last.trip_number.slice(prefix.length)) + 1 : 1).padStart(4, '0');
}


function listAvailableTripDeliveries(db) {
  return db.prepare(`SELECT d.id,d.delivery_number,d.delivered_at,co.order_number,co.customer_id,c.name AS customer_name,s.total_cents
    FROM deliveries d JOIN customer_orders co ON co.id=d.customer_order_id JOIN customers c ON c.id=co.customer_id
    LEFT JOIN sales s ON s.delivery_id=d.id
    WHERE d.status='confirmed' AND NOT EXISTS (SELECT 1 FROM trip_deliveries td WHERE td.delivery_id=d.id)
    ORDER BY d.delivered_at DESC,d.id DESC`).all();
}

function createTrip(db, input) {
  const destination = cleanText(input.destination, 'Destino', 180, true);
  const startedAt = cleanDate(input.started_at ?? input.date, 'Data da viagem');
  const endedAt = cleanDate(input.ended_at, 'Data de retorno', false);
  if (endedAt && endedAt < startedAt) throw new AppError('A data de retorno não pode ser anterior à saída.');
  const odometerStart = input.odometer_start_km === '' || input.odometer_start_km === undefined ? null : Number(input.odometer_start_km);
  const odometerEnd = input.odometer_end_km === '' || input.odometer_end_km === undefined ? null : Number(input.odometer_end_km);
  if (odometerStart !== null && (!Number.isSafeInteger(odometerStart) || odometerStart < 0)) throw new AppError('Quilometragem inicial inválida.');
  if (odometerEnd !== null && (!Number.isSafeInteger(odometerEnd) || odometerEnd < 0 || (odometerStart !== null && odometerEnd < odometerStart))) throw new AppError('Quilometragem final inválida.');
  const notes = cleanText(input.notes, 'Observações', 1000, false);
  if (input.customer_ids !== undefined && !Array.isArray(input.customer_ids)) throw new AppError('A lista de clientes da viagem deve ser uma lista.');
  if (input.delivery_ids !== undefined && !Array.isArray(input.delivery_ids)) throw new AppError('A lista de entregas da viagem deve ser uma lista.');
  const customerIds = [...new Set((input.customer_ids || []).map((value) => requireId(value, 'Cliente')))];
  const deliveryIds = [...new Set((input.delivery_ids || []).map((value) => requireId(value, 'Entrega')))];
  return db.transaction(() => {
    const tripNo = tripNumber(db, startedAt);
    const result = db.prepare(`INSERT INTO trips(trip_number,destination,started_at,ended_at,odometer_start_km,odometer_end_km,status,notes)
      VALUES(?,?,?,?,?,?,'planned',?)`).run(tripNo, destination, startedAt, endedAt, odometerStart, odometerEnd, notes);
    const tripId = Number(result.lastInsertRowid);
    const addCustomer = db.prepare('INSERT OR IGNORE INTO trip_customers(trip_id,customer_id) VALUES(?,?)');
    for (const customerId of customerIds) {
      if (!db.prepare('SELECT id FROM customers WHERE id=?').get(customerId)) throw new AppError(`Cliente ${customerId} não encontrado.`, 404);
      addCustomer.run(tripId, customerId);
    }
    for (const deliveryId of deliveryIds) {
      const delivery = db.prepare(`SELECT d.id,d.status,co.customer_id FROM deliveries d JOIN customer_orders co ON co.id=d.customer_order_id WHERE d.id=?`).get(deliveryId);
      if (!delivery || delivery.status !== 'confirmed') throw new AppError(`Entrega ${deliveryId} não encontrada ou ainda não confirmada.`, 409);
      if (db.prepare('SELECT id FROM trip_deliveries WHERE delivery_id=?').get(deliveryId)) throw new AppError(`Entrega ${deliveryId} já está vinculada a outra viagem.`, 409);
      db.prepare('INSERT INTO trip_deliveries(trip_id,delivery_id) VALUES(?,?)').run(tripId, deliveryId);
      addCustomer.run(tripId, delivery.customer_id);
    }
    const after = getTrip(db, tripId);
    audit(db, 'trip', tripId, 'create', null, after, 'Viagem cadastrada');
    return after;
  })();
}

function getTrip(db, tripIdValue) {
  const id = requireId(tripIdValue, 'Viagem');
  const trip = db.prepare('SELECT * FROM trips WHERE id=?').get(id);
  if (!trip) throw new AppError('Viagem não encontrada.', 404);
  const customers = db.prepare(`SELECT c.id,c.name FROM trip_customers tc JOIN customers c ON c.id=tc.customer_id WHERE tc.trip_id=? ORDER BY c.name`).all(id);
  const deliveries = db.prepare(`SELECT d.id,d.delivery_number,d.delivered_at,c.name AS customer_name,s.total_cents
    FROM trip_deliveries td JOIN deliveries d ON d.id=td.delivery_id JOIN customer_orders o ON o.id=d.customer_order_id
    JOIN customers c ON c.id=o.customer_id LEFT JOIN sales s ON s.delivery_id=d.id WHERE td.trip_id=? ORDER BY d.delivered_at,d.id`).all(id);
  const expenses = db.prepare(`SELECT e.*,ec.name AS category_name FROM trip_expenses te JOIN expenses e ON e.id=te.expense_id
    JOIN expense_categories ec ON ec.id=e.expense_category_id WHERE te.trip_id=? ORDER BY e.incurred_on,e.id`).all(id);
  const allocations = db.prepare(`SELECT tca.*,c.name AS customer_name,e.description AS expense_description
    FROM trip_cost_allocations tca JOIN customers c ON c.id=tca.customer_id LEFT JOIN expenses e ON e.id=tca.expense_id WHERE tca.trip_id=? ORDER BY tca.id`).all(id);
  return { ...trip, customers, deliveries, expenses, allocations, total_expenses_cents: expenses.reduce((sum, expense) => sum + Number(expense.amount_cents), 0) };
}

function listTrips(db, query = {}) {
  const rows = db.prepare(`SELECT t.id FROM trips t WHERE (? IS NULL OR t.destination LIKE ? ESCAPE '\\' OR t.trip_number LIKE ? ESCAPE '\\') ORDER BY t.started_at DESC,t.id DESC`)
    .all(query.q ? `%${String(query.q).replace(/[\\%_]/g, '\\$&')}%` : null, query.q ? `%${String(query.q).replace(/[\\%_]/g, '\\$&')}%` : null, query.q ? `%${String(query.q).replace(/[\\%_]/g, '\\$&')}%` : null);
  return rows.map((row) => getTrip(db, row.id));
}

function updateTripStatus(db, tripIdValue, statusValue, input = {}) {
  const id = requireId(tripIdValue, 'Viagem');
  const status = String(statusValue || '');
  if (!['planned', 'in_progress', 'completed', 'cancelled'].includes(status)) throw new AppError('Situação da viagem inválida.');
  const before = getTrip(db, id);
  const transitions = { planned: ['in_progress', 'cancelled'], in_progress: ['completed'], completed: [], cancelled: [] };
  if (status === before.status) return before;
  if (!transitions[before.status].includes(status)) throw new AppError('Transição de situação da viagem não permitida.', 409);
  if (status === 'cancelled' && (before.deliveries.length || before.expenses.some((expense) => expense.status === 'paid'))) throw new AppError('Viagem com entregas ou despesas pagas não pode ser cancelada.', 409);
  const endedAt = status === 'completed' ? cleanDate(input.ended_at || localToday(), 'Data de retorno') : before.ended_at;
  if (endedAt && endedAt < before.started_at) throw new AppError('A data de retorno não pode ser anterior à saída.');
  const odometerEnd = input.odometer_end_km !== undefined && input.odometer_end_km !== '' ? Number(input.odometer_end_km) : before.odometer_end_km;
  if (odometerEnd !== null && (!Number.isSafeInteger(odometerEnd) || odometerEnd < 0 || (before.odometer_start_km !== null && odometerEnd < before.odometer_start_km))) throw new AppError('Quilometragem final inválida ou menor que a inicial.');
  return db.transaction(() => {
    db.prepare('UPDATE trips SET status=?,ended_at=?,odometer_end_km=? WHERE id=?').run(status, endedAt, odometerEnd, id);
    const after = getTrip(db, id);
    audit(db, 'trip', id, 'update', before, after, 'Atualização da situação da viagem');
    return after;
  })();
}

function allocateTripExpense(db, tripIdValue, expenseIdValue, input) {
  const tripId = requireId(tripIdValue, 'Viagem');
  const expenseId = requireId(expenseIdValue, 'Despesa');
  const trip = getTrip(db, tripId);
  const expense = db.prepare(`SELECT e.* FROM expenses e JOIN trip_expenses te ON te.expense_id=e.id WHERE e.id=? AND te.trip_id=?`).get(expenseId, tripId);
  if (!expense) throw new AppError('A despesa não está vinculada a esta viagem.', 404);
  const method = String(input.method || input.allocation_method || 'equal');
  if (!['manual', 'equal', 'by_weight', 'by_sales_value'].includes(method)) throw new AppError('Método de rateio inválido.');
  if (!trip.customers.length) throw new AppError('Vincule clientes à viagem antes de ratear despesas.');
  if (db.prepare('SELECT id FROM trip_cost_allocations WHERE trip_id=? AND expense_id=? LIMIT 1').get(tripId, expenseId)) throw new AppError('Esta despesa já possui rateio. Para preservar o histórico, não é permitido substituir a distribuição.', 409);
  const customers = trip.customers.map((customer) => customer.id);
  let weights = new Map(customers.map((id) => [id, 1]));
  if (method === 'by_weight' || method === 'by_sales_value') {
    const rows = db.prepare(`SELECT o.customer_id,
      SUM(CASE WHEN di.unit='kg' THEN di.weight_grams ELSE di.quantity_pieces*COALESCE(p.default_weight_grams,0) END) AS weight_grams,
      SUM(CASE WHEN si.unit='kg' THEN ROUND(si.weight_grams*si.unit_price_cents/1000.0) ELSE si.quantity_pieces*si.unit_price_cents END-si.discount_cents) AS sales_cents
      FROM trip_deliveries td JOIN deliveries d ON d.id=td.delivery_id JOIN customer_orders o ON o.id=d.customer_order_id
      JOIN delivery_items di ON di.delivery_id=d.id JOIN products p ON p.id=di.product_id
      JOIN sale_items si ON si.delivery_item_id=di.id WHERE td.trip_id=? AND d.status='confirmed' GROUP BY o.customer_id`).all(tripId);
    weights = new Map(customers.map((id) => [id, 0]));
    for (const row of rows) weights.set(row.customer_id, Number(method === 'by_weight' ? row.weight_grams : row.sales_cents));
    if ([...weights.values()].every((value) => value <= 0)) throw new AppError(method === 'by_weight' ? 'Não há pesos reais ou padrão suficientes nas entregas para ratear.' : 'Não há vendas vinculadas à viagem para ratear por valor.');
  }
  let result;
  if (method === 'manual') {
    if (!Array.isArray(input.allocations) || input.allocations.length !== customers.length) throw new AppError('Informe um valor manual para cada cliente da viagem.');
    result = input.allocations.map((item) => ({ customer_id: requireId(item.customer_id, 'Cliente'), amount_cents: moneyCents(item.amount, item.amount_cents, 'Valor do rateio', { allowZero: true }) }));
    if (result.some((item) => !customers.includes(item.customer_id))) throw new AppError('O rateio manual contém cliente que não pertence à viagem.');
    if (new Set(result.map((item) => item.customer_id)).size !== customers.length) throw new AppError('Informe cada cliente uma única vez.');
    if (result.reduce((sum, item) => sum + item.amount_cents, 0) !== Number(expense.amount_cents)) throw new AppError('A soma do rateio manual deve ser igual ao valor total da despesa.');
  } else {
    const denominator = [...weights.values()].reduce((sum, value) => sum + value, 0);
    let allocated = 0;
    result = customers.map((customerId, index) => {
      const amount = index === customers.length - 1
        ? Number(expense.amount_cents) - allocated
        : Math.floor(Number(expense.amount_cents) * weights.get(customerId) / denominator);
      allocated += amount;
      return { customer_id: customerId, amount_cents: amount };
    });
  }
  return db.transaction(() => {
    const insert = db.prepare(`INSERT INTO trip_cost_allocations(trip_id,customer_id,expense_id,allocation_method,amount_cents)
      VALUES(?,?,?,?,?)`);
    for (const item of result) insert.run(tripId, item.customer_id, expenseId, method, item.amount_cents);
    db.prepare(`INSERT INTO trip_cost_allocation_audit(trip_id,expense_id,allocation_method,total_cents,allocations_json)
      VALUES(?,?,?,?,?)`).run(tripId, expenseId, method, expense.amount_cents, JSON.stringify(result));
    audit(db, 'trip_cost_allocation', expenseId, 'create', null, { trip_id: tripId, method, allocations: result }, 'Rateio de despesa da viagem');
    return getTrip(db, tripId);
  })();
}

function listCashTransactions(db, query = {}) {
  const from = query.from ? cleanDate(query.from, 'Data inicial') : null;
  const to = query.to ? cleanDate(query.to, 'Data final') : null;
  if (from && to && from > to) throw new AppError('A data inicial não pode ser posterior à final.');
  const type = query.type || 'all';
  if (!['all', 'inflow', 'outflow'].includes(type)) throw new AppError('Tipo de movimentação inválido.');
  return db.prepare(`SELECT ct.*,pm.name AS payment_method_name,
      CASE ct.source_type WHEN 'customer_payment' THEN (SELECT c.name FROM payments p JOIN customers c ON c.id=p.customer_id WHERE p.id=ct.source_id)
        WHEN 'supplier_payment' THEN (SELECT s.name FROM supplier_payments sp JOIN suppliers s ON s.id=sp.supplier_id WHERE sp.id=ct.source_id)
        WHEN 'expense' THEN (SELECT e.description FROM expenses e WHERE e.id=ct.source_id)
        ELSE ct.source_type END AS source_label
    FROM cash_transactions ct LEFT JOIN payment_methods pm ON pm.id=ct.payment_method_id
    WHERE ct.voided_at IS NULL AND (? IS NULL OR date(ct.transaction_date)>=date(?)) AND (? IS NULL OR date(ct.transaction_date)<=date(?))
      AND (?='all' OR ct.transaction_type=?) ORDER BY ct.transaction_date DESC,ct.id DESC`).all(from, from, to, to, type, type);
}

function getFinancialSummary(db, query = {}) {
  const from = query.from ? cleanDate(query.from, 'Data inicial') : localToday().slice(0, 7) + '-01';
  const to = query.to ? cleanDate(query.to, 'Data final') : localToday();
  if (from > to) throw new AppError('A data inicial não pode ser posterior à final.');
  const sales = db.prepare(`SELECT COALESCE(SUM(total_cents),0) AS revenue_cents FROM sales WHERE status='active' AND date(sold_at) BETWEEN date(?) AND date(?)`).get(from, to);
  const cogs = db.prepare(`SELECT
      COALESCE(SUM(CASE WHEN si.cost_is_known=1 THEN si.cost_snapshot_cents ELSE 0 END),0) AS known_cogs_cents,
      COALESCE(SUM(CASE WHEN si.cost_is_known=0 THEN 1 ELSE 0 END),0) AS incomplete_items
    FROM sale_items si JOIN sales s ON s.id=si.sale_id
    WHERE s.status='active' AND date(s.sold_at) BETWEEN date(?) AND date(?)`).get(from, to);
  const expenses = db.prepare(`SELECT COALESCE(SUM(amount_cents),0) AS expenses_cents FROM expenses WHERE status<>'cancelled' AND date(COALESCE(competence_date,incurred_on)) BETWEEN date(?) AND date(?)`).get(from, to);
  const cash = db.prepare(`SELECT COALESCE(SUM(CASE WHEN transaction_type='inflow' THEN amount_cents ELSE 0 END),0) AS inflows_cents,
      COALESCE(SUM(CASE WHEN transaction_type='outflow' THEN amount_cents ELSE 0 END),0) AS outflows_cents
    FROM cash_transactions WHERE voided_at IS NULL AND date(transaction_date) BETWEEN date(?) AND date(?)`).get(from, to);
  const receivableRows = receivableRowsForTotals(db);
  const payableRows = listPayables(db);
  const receivablesOpen = receivableRows.filter((row) => row.status !== 'paid' && row.status !== 'cancelled');
  const payablesOpen = payableRows.filter((row) => row.status !== 'paid' && row.status !== 'cancelled');
  const revenue = Number(sales.revenue_cents);
  const knownCost = Number(cogs.known_cogs_cents);
  const incompleteItems = Number(cogs.incomplete_items);
  const costsComplete = incompleteItems === 0;
  const cost = costsComplete ? knownCost : null;
  const expenseTotal = Number(expenses.expenses_cents);
  const inflows = Number(cash.inflows_cents);
  const outflows = Number(cash.outflows_cents);
  return {
    period: { from, to },
    revenue_cents: revenue,
    cogs_cents: cost,
    known_cogs_cents: knownCost,
    costs_complete: costsComplete,
    costs_incomplete_items: incompleteItems,
    gross_profit_cents: costsComplete ? revenue - knownCost : null,
    operating_expenses_cents: expenseTotal,
    net_result_cents: costsComplete ? revenue - knownCost - expenseTotal : null,
    cash_inflows_cents: inflows,
    cash_outflows_cents: outflows,
    net_cash_flow_cents: inflows - outflows,
    receivables_open_cents: receivablesOpen.reduce((sum, row) => sum + row.balance_cents, 0),
    receivables_overdue_cents: receivablesOpen.filter((row) => row.status === 'overdue').reduce((sum, row) => sum + row.balance_cents, 0),
    payables_open_cents: payablesOpen.reduce((sum, row) => sum + row.balance_cents, 0),
    payables_overdue_cents: payablesOpen.filter((row) => row.status === 'overdue').reduce((sum, row) => sum + row.balance_cents, 0)
  };
}

function receivableRowsForTotals(db) {
  return receivableRows(db, { status: 'all' });
}

function getProfitabilityByCustomer(db, query = {}) {
  const from = query.from ? cleanDate(query.from, 'Data inicial') : localToday().slice(0, 7) + '-01';
  const to = query.to ? cleanDate(query.to, 'Data final') : localToday();
  if (from > to) throw new AppError('A data inicial não pode ser posterior à final.');
  const rows = db.prepare(`SELECT c.id AS customer_id,c.name AS customer_name,
      COALESCE(SUM(s.total_cents),0) AS revenue_cents,
      COALESCE(SUM((SELECT SUM(CASE WHEN si.cost_is_known=1 THEN si.cost_snapshot_cents ELSE 0 END) FROM sale_items si WHERE si.sale_id=s.id)),0) AS known_cogs_cents,
      COALESCE(SUM((SELECT SUM(CASE WHEN si.cost_is_known=0 THEN 1 ELSE 0 END) FROM sale_items si WHERE si.sale_id=s.id)),0) AS cost_incomplete_items
    FROM customers c LEFT JOIN sales s ON s.customer_id=c.id AND s.status='active' AND date(s.sold_at) BETWEEN date(?) AND date(?)
    GROUP BY c.id ORDER BY revenue_cents DESC,c.name`).all(from, to);
  const allocations = db.prepare(`SELECT tca.customer_id,COALESCE(SUM(tca.amount_cents),0) AS trip_cost_cents
    FROM trip_cost_allocations tca JOIN expenses e ON e.id=tca.expense_id
    WHERE e.status<>'cancelled' AND date(COALESCE(e.competence_date,e.incurred_on)) BETWEEN date(?) AND date(?)
    GROUP BY tca.customer_id`).all(from, to);
  const map = new Map(allocations.map((row) => [row.customer_id, Number(row.trip_cost_cents)]));
  return rows.map((row) => {
    const costsComplete=Number(row.cost_incomplete_items)===0;
    const cogs=costsComplete?Number(row.known_cogs_cents):null;
    return {...row,cogs_cents:cogs,costs_complete:costsComplete,trip_cost_cents:map.get(row.customer_id)||0,
      gross_profit_cents:costsComplete?Number(row.revenue_cents)-Number(row.known_cogs_cents):null,
      contribution_after_trip_cents:costsComplete?Number(row.revenue_cents)-Number(row.known_cogs_cents)-(map.get(row.customer_id)||0):null};
  }).filter((row) => row.revenue_cents || row.trip_cost_cents);
}

function listReceivablePaymentsByCustomer(db, customerId) {
  return listCustomerPayments(db, { customer_id: customerId });
}

module.exports = {
  listReceivables, updateReceivableDueDate, getReceivablePaymentHistory, registerCustomerPayment, listCustomerPayments,
  listPayables, getPayable, listPurchasesWithoutPayable, createPayableFromPurchase, registerSupplierPayment, listSupplierPayments,
  listPaymentMethods, createPaymentMethod, setPaymentMethodStatus,
  listExpenseCategories, createExpenseCategory, setExpenseCategoryStatus,
  listExpenses, createExpense, payExpense, cancelExpense,
  createTrip, getTrip, listTrips, listAvailableTripDeliveries, updateTripStatus, allocateTripExpense,
  listCashTransactions, getFinancialSummary, getProfitabilityByCustomer
};
