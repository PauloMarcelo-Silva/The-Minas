-- Etapa 6: controle contábil do saldo físico por produto e unidade.
-- A unidade 'kg' usa gramas inteiros; 'piece' usa quantidade inteira.
-- Adição exclusivamente: não apaga nem altera registros existentes.
CREATE TABLE IF NOT EXISTS inventory_balances (
  product_id INTEGER NOT NULL REFERENCES products(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  unit TEXT NOT NULL CHECK (unit IN ('piece','kg')),
  quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  total_cost_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_cost_cents >= 0),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (product_id,unit)
);

CREATE TABLE IF NOT EXISTS inventory_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  unit TEXT NOT NULL CHECK (unit IN ('piece','kg')),
  movement_type TEXT NOT NULL CHECK (movement_type IN ('purchase_entry','opening','adjustment_in','adjustment_out','loss','damage')),
  quantity_delta INTEGER NOT NULL CHECK (quantity_delta <> 0),
  value_delta_cents INTEGER NOT NULL,
  quantity_after INTEGER NOT NULL CHECK (quantity_after >= 0),
  value_after_cents INTEGER NOT NULL CHECK (value_after_cents >= 0),
  receipt_item_id INTEGER REFERENCES receipt_items(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  reason TEXT,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_product_date ON inventory_movements(product_id, occurred_at DESC, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS ux_inventory_receipt_item_once ON inventory_movements(receipt_item_id) WHERE receipt_item_id IS NOT NULL;

-- Pesagens reais individuais vinculadas aos itens recebidos.
-- Não aumenta o saldo em kg ou peças: é medida complementar, sem contagem dupla.
CREATE TABLE IF NOT EXISTS inventory_piece_weights (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_item_id INTEGER NOT NULL REFERENCES receipt_items(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  piece_sequence INTEGER NOT NULL CHECK (piece_sequence >= 1),
  weight_grams INTEGER NOT NULL CHECK (weight_grams > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(receipt_item_id,piece_sequence)
);
CREATE INDEX IF NOT EXISTS idx_inventory_piece_weights_product ON inventory_piece_weights(product_id,id DESC);
