-- Etapa 8: contas a receber/pagar, pagamentos, despesas, viagens e fluxo de caixa.
-- Alterações aditivas: preservam dados e estruturas das etapas anteriores.

ALTER TABLE expenses ADD COLUMN due_date TEXT;

CREATE TABLE IF NOT EXISTS trip_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id INTEGER NOT NULL REFERENCES trips(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  delivery_id INTEGER NOT NULL UNIQUE REFERENCES deliveries(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(trip_id, delivery_id)
);
CREATE INDEX IF NOT EXISTS idx_trip_deliveries_trip ON trip_deliveries(trip_id);

CREATE TABLE IF NOT EXISTS trip_cost_allocation_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id INTEGER NOT NULL REFERENCES trips(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  expense_id INTEGER NOT NULL REFERENCES expenses(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  allocation_method TEXT NOT NULL CHECK (allocation_method IN ('manual','equal','by_weight','by_sales_value')),
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  allocations_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_trip_allocation_audit ON trip_cost_allocation_audit(trip_id, expense_id, created_at);

INSERT INTO payment_methods (name)
SELECT 'Pix' WHERE NOT EXISTS (SELECT 1 FROM payment_methods WHERE name='Pix' COLLATE NOCASE);
INSERT INTO payment_methods (name)
SELECT 'Dinheiro' WHERE NOT EXISTS (SELECT 1 FROM payment_methods WHERE name='Dinheiro' COLLATE NOCASE);
INSERT INTO payment_methods (name)
SELECT 'Transferência bancária' WHERE NOT EXISTS (SELECT 1 FROM payment_methods WHERE name='Transferência bancária' COLLATE NOCASE);
INSERT INTO payment_methods (name)
SELECT 'Cartão' WHERE NOT EXISTS (SELECT 1 FROM payment_methods WHERE name='Cartão' COLLATE NOCASE);
INSERT INTO payment_methods (name)
SELECT 'Boleto' WHERE NOT EXISTS (SELECT 1 FROM payment_methods WHERE name='Boleto' COLLATE NOCASE);
INSERT INTO payment_methods (name)
SELECT 'Outro' WHERE NOT EXISTS (SELECT 1 FROM payment_methods WHERE name='Outro' COLLATE NOCASE);

INSERT INTO expense_categories (name, description)
SELECT 'Combustível', 'Combustível de veículos utilizados na operação.'
WHERE NOT EXISTS (SELECT 1 FROM expense_categories WHERE name='Combustível' COLLATE NOCASE);
INSERT INTO expense_categories (name, description)
SELECT 'Alimentação', 'Alimentação durante atividades e viagens.'
WHERE NOT EXISTS (SELECT 1 FROM expense_categories WHERE name='Alimentação' COLLATE NOCASE);
INSERT INTO expense_categories (name, description)
SELECT 'Transporte', 'Despesas de transporte e deslocamento.'
WHERE NOT EXISTS (SELECT 1 FROM expense_categories WHERE name='Transporte' COLLATE NOCASE);
INSERT INTO expense_categories (name, description)
SELECT 'Frete', 'Fretes e despesas de transporte de mercadorias.'
WHERE NOT EXISTS (SELECT 1 FROM expense_categories WHERE name='Frete' COLLATE NOCASE);
INSERT INTO expense_categories (name, description)
SELECT 'Manutenção', 'Manutenção de veículos e equipamentos.'
WHERE NOT EXISTS (SELECT 1 FROM expense_categories WHERE name='Manutenção' COLLATE NOCASE);
INSERT INTO expense_categories (name, description)
SELECT 'Outras despesas', 'Despesas operacionais não classificadas nas demais categorias.'
WHERE NOT EXISTS (SELECT 1 FROM expense_categories WHERE name='Outras despesas' COLLATE NOCASE);
