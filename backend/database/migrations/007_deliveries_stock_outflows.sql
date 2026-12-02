-- Etapa 7: baixas físicas por entrega confirmada.
-- Tabela separada do log de entradas/ajustes da Etapa 6 para preservar o CHECK
-- e o histórico original sem reconstrução destrutiva de tabelas.
CREATE TABLE IF NOT EXISTS inventory_delivery_outflows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  delivery_item_id INTEGER NOT NULL UNIQUE REFERENCES delivery_items(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  sale_item_id INTEGER NOT NULL UNIQUE REFERENCES sale_items(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  unit TEXT NOT NULL CHECK (unit IN ('piece','kg')),
  quantity_delta INTEGER NOT NULL CHECK (quantity_delta < 0),
  value_delta_cents INTEGER NOT NULL CHECK (value_delta_cents <= 0),
  quantity_after INTEGER NOT NULL CHECK (quantity_after >= 0),
  value_after_cents INTEGER NOT NULL CHECK (value_after_cents >= 0),
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_inventory_delivery_outflows_product_date
  ON inventory_delivery_outflows(product_id,occurred_at DESC,id DESC);

-- Conversão física e auditável de peças em peso aferido, sem criar estoque duplicado.
-- Necessária quando o queijo é comprado por peça, mas vendido por kg.
CREATE TABLE IF NOT EXISTS inventory_unit_conversions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  pieces_out INTEGER NOT NULL CHECK (pieces_out>0),
  weight_grams_in INTEGER NOT NULL CHECK (weight_grams_in>0),
  cost_transferred_cents INTEGER NOT NULL CHECK (cost_transferred_cents>=0),
  pieces_after INTEGER NOT NULL CHECK (pieces_after>=0),
  grams_after INTEGER NOT NULL CHECK (grams_after>=0),
  reason TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_inventory_unit_conversions_product_date
  ON inventory_unit_conversions(product_id,occurred_at DESC,id DESC);
