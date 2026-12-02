-- De Minas ERP - Migration 005: custos por fornecedor, reposicao e reservas pendentes.
-- Alteracoes aditivas: preservam todos os registros existentes.

ALTER TABLE product_suppliers ADD COLUMN supplier_cost_cents INTEGER
  CHECK (supplier_cost_cents IS NULL OR supplier_cost_cents >= 0);
ALTER TABLE product_suppliers ADD COLUMN supplier_cost_unit TEXT
  CHECK (supplier_cost_unit IS NULL OR supplier_cost_unit IN ('piece','kg'));

ALTER TABLE order_reservations ADD COLUMN allocation_status TEXT NOT NULL DEFAULT 'pending_stock'
  CHECK (allocation_status IN ('pending_stock','partially_allocated','allocated'));
ALTER TABLE order_reservations ADD COLUMN allocated_pieces INTEGER NOT NULL DEFAULT 0
  CHECK (allocated_pieces >= 0);
ALTER TABLE order_reservations ADD COLUMN allocated_weight_grams INTEGER NOT NULL DEFAULT 0
  CHECK (allocated_weight_grams >= 0);

ALTER TABLE customer_orders ADD COLUMN confirmed_at TEXT;
ALTER TABLE order_items ADD COLUMN product_name_snapshot TEXT;
ALTER TABLE order_items ADD COLUMN product_code_snapshot TEXT;

CREATE TABLE IF NOT EXISTS product_replenishment_settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  unit TEXT NOT NULL CHECK (unit IN ('piece','kg')),
  method TEXT NOT NULL CHECK (method IN ('fixed','percentage')),
  fixed_quantity INTEGER NOT NULL DEFAULT 0 CHECK (fixed_quantity >= 0),
  percentage_basis_points INTEGER NOT NULL DEFAULT 0 CHECK (percentage_basis_points >= 0 AND percentage_basis_points <= 100000),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(product_id, unit)
);
CREATE INDEX IF NOT EXISTS idx_replenishment_product ON product_replenishment_settings(product_id, is_active);
CREATE INDEX IF NOT EXISTS idx_order_reservations_allocation ON order_reservations(allocation_status, status);
