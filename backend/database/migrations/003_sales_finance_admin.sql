-- De Minas ERP - Migration 003: entregas, vendas, financeiro, viagens e administracao.

CREATE TABLE IF NOT EXISTS deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  delivery_number TEXT NOT NULL UNIQUE,
  customer_order_id INTEGER NOT NULL REFERENCES customer_orders(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','preparing','confirmed','cancelled')),
  scheduled_at TEXT,
  delivered_at TEXT,
  confirmed_at TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_deliveries_order ON deliveries(customer_order_id, created_at);
CREATE INDEX IF NOT EXISTS idx_deliveries_status ON deliveries(status, scheduled_at);

CREATE TABLE IF NOT EXISTS delivery_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  delivery_id INTEGER NOT NULL REFERENCES deliveries(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  order_item_id INTEGER NOT NULL REFERENCES order_items(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  stock_lot_id INTEGER REFERENCES stock_lots(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  stock_unit_id INTEGER REFERENCES stock_units(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  quantity_pieces INTEGER NOT NULL DEFAULT 0 CHECK (quantity_pieces >= 0),
  weight_grams INTEGER NOT NULL DEFAULT 0 CHECK (weight_grams >= 0),
  unit TEXT NOT NULL CHECK (unit IN ('piece','kg')),
  unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
  discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  cost_snapshot_cents INTEGER NOT NULL DEFAULT 0 CHECK (cost_snapshot_cents >= 0),
  CHECK (quantity_pieces > 0 OR weight_grams > 0)
);
CREATE INDEX IF NOT EXISTS idx_delivery_items_delivery ON delivery_items(delivery_id);

CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_number TEXT NOT NULL UNIQUE,
  delivery_id INTEGER NOT NULL UNIQUE REFERENCES deliveries(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  sold_at TEXT NOT NULL,
  gross_cents INTEGER NOT NULL CHECK (gross_cents >= 0),
  discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','reversed')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (discount_cents <= gross_cents),
  CHECK (total_cents = gross_cents - discount_cents)
);
CREATE INDEX IF NOT EXISTS idx_sales_customer_date ON sales(customer_id, sold_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(sold_at);

CREATE TABLE IF NOT EXISTS sale_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  delivery_item_id INTEGER NOT NULL UNIQUE REFERENCES delivery_items(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  quantity_pieces INTEGER NOT NULL DEFAULT 0 CHECK (quantity_pieces >= 0),
  weight_grams INTEGER NOT NULL DEFAULT 0 CHECK (weight_grams >= 0),
  unit TEXT NOT NULL CHECK (unit IN ('piece','kg')),
  unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
  discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  cost_snapshot_cents INTEGER NOT NULL CHECK (cost_snapshot_cents >= 0),
  CHECK (quantity_pieces > 0 OR weight_grams > 0)
);
CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_product ON sale_items(product_id);

CREATE TABLE IF NOT EXISTS receivables (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id INTEGER NOT NULL UNIQUE REFERENCES sales(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','partial','paid','overdue','cancelled')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_receivables_customer_status ON receivables(customer_id, status);
CREATE INDEX IF NOT EXISTS idx_receivables_due_date ON receivables(due_date, status);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  paid_at TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  payment_method_id INTEGER REFERENCES payment_methods(id) ON UPDATE CASCADE ON DELETE SET NULL,
  reference TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_payments_customer_date ON payments(customer_id, paid_at DESC);

CREATE TABLE IF NOT EXISTS payment_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payment_id INTEGER NOT NULL REFERENCES payments(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  receivable_id INTEGER NOT NULL REFERENCES receivables(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  allocated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(payment_id, receivable_id)
);
CREATE INDEX IF NOT EXISTS idx_payment_allocations_receivable ON payment_allocations(receivable_id);

CREATE TABLE IF NOT EXISTS accounts_payable (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_order_id INTEGER NOT NULL UNIQUE REFERENCES purchase_orders(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  description TEXT,
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','partial','paid','overdue','cancelled')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_accounts_payable_supplier ON accounts_payable(supplier_id, status);

CREATE TABLE IF NOT EXISTS payable_installments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  accounts_payable_id INTEGER NOT NULL REFERENCES accounts_payable(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  installment_number INTEGER NOT NULL CHECK (installment_number > 0),
  due_date TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','partial','paid','overdue','cancelled')),
  UNIQUE(accounts_payable_id, installment_number)
);
CREATE INDEX IF NOT EXISTS idx_payable_installments_due ON payable_installments(due_date, status);

CREATE TABLE IF NOT EXISTS supplier_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  paid_at TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  payment_method_id INTEGER REFERENCES payment_methods(id) ON UPDATE CASCADE ON DELETE SET NULL,
  reference TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_supplier_payments_supplier_date ON supplier_payments(supplier_id, paid_at DESC);

CREATE TABLE IF NOT EXISTS supplier_payment_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_payment_id INTEGER NOT NULL REFERENCES supplier_payments(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  payable_installment_id INTEGER NOT NULL REFERENCES payable_installments(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  allocated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(supplier_payment_id, payable_installment_id)
);
CREATE INDEX IF NOT EXISTS idx_supplier_payment_allocations_installment ON supplier_payment_allocations(payable_installment_id);

CREATE TABLE IF NOT EXISTS trips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_number TEXT NOT NULL UNIQUE,
  destination TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  odometer_start_km INTEGER CHECK (odometer_start_km IS NULL OR odometer_start_km >= 0),
  odometer_end_km INTEGER CHECK (odometer_end_km IS NULL OR odometer_end_km >= 0),
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','in_progress','completed','cancelled')),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (odometer_end_km IS NULL OR odometer_start_km IS NULL OR odometer_end_km >= odometer_start_km)
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  expense_category_id INTEGER NOT NULL REFERENCES expense_categories(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  description TEXT NOT NULL,
  incurred_on TEXT NOT NULL,
  competence_date TEXT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','cancelled')),
  paid_at TEXT,
  payment_method_id INTEGER REFERENCES payment_methods(id) ON UPDATE CASCADE ON DELETE SET NULL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(incurred_on, status);
CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(expense_category_id, incurred_on);

CREATE TABLE IF NOT EXISTS trip_customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id INTEGER NOT NULL REFERENCES trips(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  UNIQUE(trip_id, customer_id)
);

CREATE TABLE IF NOT EXISTS trip_expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id INTEGER NOT NULL REFERENCES trips(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  expense_id INTEGER NOT NULL UNIQUE REFERENCES expenses(id) ON UPDATE CASCADE ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS trip_cost_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id INTEGER NOT NULL REFERENCES trips(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  expense_id INTEGER REFERENCES expenses(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  allocation_method TEXT NOT NULL CHECK (allocation_method IN ('manual','equal','by_weight','by_sales_value')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(trip_id, customer_id, expense_id)
);
CREATE INDEX IF NOT EXISTS idx_trip_cost_allocations_trip ON trip_cost_allocations(trip_id);

CREATE TABLE IF NOT EXISTS cash_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_type TEXT NOT NULL CHECK (transaction_type IN ('inflow','outflow')),
  source_type TEXT NOT NULL,
  source_id INTEGER NOT NULL,
  transaction_date TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  payment_method_id INTEGER REFERENCES payment_methods(id) ON UPDATE CASCADE ON DELETE SET NULL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(source_type, source_id)
);
CREATE INDEX IF NOT EXISTS idx_cash_transactions_date ON cash_transactions(transaction_date, transaction_type);

CREATE TABLE IF NOT EXISTS attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL,
  entity_id INTEGER NOT NULL,
  storage_path TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  mime_type TEXT,
  size_bytes INTEGER CHECK (size_bytes IS NULL OR size_bytes >= 0),
  sha256 TEXT,
  uploaded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_attachments_entity ON attachments(entity_type, entity_id);

CREATE TABLE IF NOT EXISTS backups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_path TEXT NOT NULL,
  size_bytes INTEGER CHECK (size_bytes IS NULL OR size_bytes >= 0),
  checksum_sha256 TEXT,
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created','verified','failed','restored')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  notes TEXT
);

CREATE TABLE IF NOT EXISTS import_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_name TEXT NOT NULL,
  source_format TEXT NOT NULL CHECK (source_format IN ('csv','xlsx','xls')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','reviewing','validated','imported','cancelled','failed')),
  started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  completed_at TEXT,
  summary_json TEXT,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS import_rows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  import_batch_id INTEGER NOT NULL REFERENCES import_batches(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  row_number INTEGER NOT NULL CHECK (row_number > 0),
  entity_type TEXT NOT NULL,
  raw_json TEXT NOT NULL,
  normalized_json TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','valid','invalid','duplicate','imported','skipped')),
  validation_messages_json TEXT,
  imported_entity_id INTEGER,
  UNIQUE(import_batch_id, row_number)
);
CREATE INDEX IF NOT EXISTS idx_import_rows_batch_status ON import_rows(import_batch_id, status);
