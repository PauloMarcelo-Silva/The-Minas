-- De Minas ERP - Migration 002: pedidos, compras, recebimentos e estoque.

CREATE TABLE IF NOT EXISTS customer_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_number TEXT NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  ordered_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','confirmed','partially_delivered','delivered','cancelled')),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_customer_orders_customer_date ON customer_orders(customer_id, ordered_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_orders_status_date ON customer_orders(status, ordered_at);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES customer_orders(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  quantity_pieces INTEGER NOT NULL DEFAULT 0 CHECK (quantity_pieces >= 0),
  weight_grams INTEGER NOT NULL DEFAULT 0 CHECK (weight_grams >= 0),
  unit TEXT NOT NULL CHECK (unit IN ('piece','kg')),
  quoted_unit_price_cents INTEGER CHECK (quoted_unit_price_cents IS NULL OR quoted_unit_price_cents >= 0),
  notes TEXT,
  CHECK (quantity_pieces > 0 OR weight_grams > 0)
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product ON order_items(product_id);

CREATE TABLE IF NOT EXISTS order_status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES customer_orders(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  from_status TEXT,
  to_status TEXT NOT NULL,
  changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  notes TEXT,
  actor TEXT NOT NULL DEFAULT 'local-owner'
);
CREATE INDEX IF NOT EXISTS idx_order_status_history_order ON order_status_history(order_id, changed_at);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_number TEXT NOT NULL UNIQUE,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  supplier_order_reference TEXT,
  ordered_at TEXT NOT NULL,
  expected_receipt_date TEXT,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','placed','in_transit','partially_received','received','cancelled')),
  payment_terms TEXT,
  subtotal_cents INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_cents >= 0),
  freight_estimated_cents INTEGER NOT NULL DEFAULT 0 CHECK (freight_estimated_cents >= 0),
  total_estimated_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_estimated_cents >= 0),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_supplier_date ON purchase_orders(supplier_id, ordered_at DESC);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_status ON purchase_orders(status, expected_receipt_date);

CREATE TABLE IF NOT EXISTS purchase_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_order_id INTEGER NOT NULL REFERENCES purchase_orders(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  quantity_pieces INTEGER NOT NULL DEFAULT 0 CHECK (quantity_pieces >= 0),
  weight_grams INTEGER NOT NULL DEFAULT 0 CHECK (weight_grams >= 0),
  received_pieces INTEGER NOT NULL DEFAULT 0 CHECK (received_pieces >= 0),
  received_weight_grams INTEGER NOT NULL DEFAULT 0 CHECK (received_weight_grams >= 0),
  unit TEXT NOT NULL CHECK (unit IN ('piece','kg')),
  unit_cost_cents INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_cents >= 0),
  subtotal_cents INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_cents >= 0),
  notes TEXT,
  CHECK (quantity_pieces > 0 OR weight_grams > 0),
  CHECK (received_pieces <= quantity_pieces OR quantity_pieces = 0),
  CHECK (received_weight_grams <= weight_grams OR weight_grams = 0)
);
CREATE INDEX IF NOT EXISTS idx_purchase_items_order ON purchase_items(purchase_order_id);
CREATE INDEX IF NOT EXISTS idx_purchase_items_product ON purchase_items(product_id);

CREATE TABLE IF NOT EXISTS purchase_receipts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_number TEXT NOT NULL UNIQUE,
  purchase_order_id INTEGER NOT NULL REFERENCES purchase_orders(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  received_at TEXT NOT NULL,
  weighing_method TEXT NOT NULL CHECK (weighing_method IN ('individual','batch','both')),
  freight_rate_cents_per_kg INTEGER CHECK (freight_rate_cents_per_kg IS NULL OR freight_rate_cents_per_kg >= 0),
  freight_calculated_cents INTEGER NOT NULL DEFAULT 0 CHECK (freight_calculated_cents >= 0),
  freight_actual_cents INTEGER CHECK (freight_actual_cents IS NULL OR freight_actual_cents >= 0),
  other_direct_costs_cents INTEGER NOT NULL DEFAULT 0 CHECK (other_direct_costs_cents >= 0),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_purchase_receipts_order ON purchase_receipts(purchase_order_id, received_at);

CREATE TABLE IF NOT EXISTS receipt_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_receipt_id INTEGER NOT NULL REFERENCES purchase_receipts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  purchase_item_id INTEGER NOT NULL REFERENCES purchase_items(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  quantity_pieces INTEGER NOT NULL DEFAULT 0 CHECK (quantity_pieces >= 0),
  weight_grams INTEGER NOT NULL DEFAULT 0 CHECK (weight_grams >= 0),
  weighing_method TEXT NOT NULL CHECK (weighing_method IN ('individual','batch')),
  weight_is_estimated INTEGER NOT NULL DEFAULT 0 CHECK (weight_is_estimated IN (0,1)),
  unit_cost_cents INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_cents >= 0),
  discrepancy_notes TEXT,
  CHECK (quantity_pieces > 0 OR weight_grams > 0)
);
CREATE INDEX IF NOT EXISTS idx_receipt_items_receipt ON receipt_items(purchase_receipt_id);
CREATE INDEX IF NOT EXISTS idx_receipt_items_purchase_item ON receipt_items(purchase_item_id);

CREATE TABLE IF NOT EXISTS purchase_attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_order_id INTEGER NOT NULL REFERENCES purchase_orders(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  file_path TEXT NOT NULL,
  original_name TEXT NOT NULL,
  mime_type TEXT,
  size_bytes INTEGER CHECK (size_bytes IS NULL OR size_bytes >= 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS stock_lots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_item_id INTEGER NOT NULL REFERENCES receipt_items(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  initial_pieces INTEGER NOT NULL DEFAULT 0 CHECK (initial_pieces >= 0),
  current_pieces INTEGER NOT NULL DEFAULT 0 CHECK (current_pieces >= 0),
  initial_weight_grams INTEGER NOT NULL DEFAULT 0 CHECK (initial_weight_grams >= 0),
  current_weight_grams INTEGER NOT NULL DEFAULT 0 CHECK (current_weight_grams >= 0),
  cost_basis TEXT NOT NULL CHECK (cost_basis IN ('piece','kg')),
  total_cost_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_cost_cents >= 0),
  received_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','reserved','depleted','damaged','closed')),
  CHECK (current_pieces <= initial_pieces),
  CHECK (current_weight_grams <= initial_weight_grams)
);
CREATE INDEX IF NOT EXISTS idx_stock_lots_product_status ON stock_lots(product_id, status);
CREATE INDEX IF NOT EXISTS idx_stock_lots_received ON stock_lots(received_at);

CREATE TABLE IF NOT EXISTS stock_units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  stock_lot_id INTEGER NOT NULL REFERENCES stock_lots(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  unit_code TEXT NOT NULL,
  initial_weight_grams INTEGER NOT NULL CHECK (initial_weight_grams > 0),
  current_weight_grams INTEGER NOT NULL CHECK (current_weight_grams >= 0 AND current_weight_grams <= initial_weight_grams),
  cost_cents INTEGER NOT NULL DEFAULT 0 CHECK (cost_cents >= 0),
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','reserved','partially_consumed','depleted','damaged')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(stock_lot_id, unit_code)
);
CREATE INDEX IF NOT EXISTS idx_stock_units_lot_status ON stock_units(stock_lot_id, status);

CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  stock_lot_id INTEGER REFERENCES stock_lots(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  stock_unit_id INTEGER REFERENCES stock_units(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('opening','purchase_entry','sale_exit','return_entry','loss','damage','adjustment_in','adjustment_out','reversal')),
  quantity_pieces INTEGER NOT NULL DEFAULT 0 CHECK (quantity_pieces >= 0),
  weight_grams INTEGER NOT NULL DEFAULT 0 CHECK (weight_grams >= 0),
  unit_cost_cents INTEGER CHECK (unit_cost_cents IS NULL OR unit_cost_cents >= 0),
  total_cost_cents INTEGER CHECK (total_cost_cents IS NULL OR total_cost_cents >= 0),
  source_type TEXT NOT NULL,
  source_id INTEGER NOT NULL,
  occurred_at TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (quantity_pieces > 0 OR weight_grams > 0)
);
CREATE INDEX IF NOT EXISTS idx_stock_movements_product_date ON stock_movements(product_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_stock_movements_source ON stock_movements(source_type, source_id);

CREATE TABLE IF NOT EXISTS order_reservations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_item_id INTEGER NOT NULL REFERENCES order_items(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  stock_lot_id INTEGER REFERENCES stock_lots(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  stock_unit_id INTEGER REFERENCES stock_units(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  quantity_pieces INTEGER NOT NULL DEFAULT 0 CHECK (quantity_pieces >= 0),
  weight_grams INTEGER NOT NULL DEFAULT 0 CHECK (weight_grams >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','consumed','released')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  released_at TEXT,
  CHECK (quantity_pieces > 0 OR weight_grams > 0)
);
CREATE INDEX IF NOT EXISTS idx_order_reservations_item_status ON order_reservations(order_item_id, status);
CREATE INDEX IF NOT EXISTS idx_order_reservations_lot_status ON order_reservations(stock_lot_id, status);
