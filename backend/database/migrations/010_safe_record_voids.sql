-- Etapa 9.1: exclusão lógica, estornos e trilha de auditoria.
-- Registros comerciais nunca são apagados fisicamente por esta funcionalidade.
ALTER TABLE payments ADD COLUMN voided_at TEXT;
ALTER TABLE payments ADD COLUMN void_reason TEXT;
ALTER TABLE supplier_payments ADD COLUMN voided_at TEXT;
ALTER TABLE supplier_payments ADD COLUMN void_reason TEXT;
ALTER TABLE cash_transactions ADD COLUMN voided_at TEXT;
ALTER TABLE cash_transactions ADD COLUMN void_reason TEXT;
ALTER TABLE inventory_movements ADD COLUMN source_type TEXT;
ALTER TABLE inventory_movements ADD COLUMN source_id INTEGER;

CREATE INDEX IF NOT EXISTS idx_payments_voided ON payments(voided_at, paid_at);
CREATE INDEX IF NOT EXISTS idx_supplier_payments_voided ON supplier_payments(voided_at, paid_at);
CREATE INDEX IF NOT EXISTS idx_cash_transactions_voided ON cash_transactions(voided_at, transaction_date);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_source ON inventory_movements(source_type,source_id);

CREATE TABLE IF NOT EXISTS record_voids (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL CHECK (entity_type IN (
    'purchase','delivery','order','inventory_movement','inventory_conversion',
    'expense','trip','customer_payment','supplier_payment'
  )),
  entity_id INTEGER NOT NULL CHECK (entity_id > 0),
  reason TEXT NOT NULL CHECK (length(trim(reason)) >= 5),
  before_json TEXT NOT NULL,
  effects_json TEXT,
  actor TEXT NOT NULL DEFAULT 'local-owner',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(entity_type, entity_id)
);
CREATE INDEX IF NOT EXISTS idx_record_voids_created ON record_voids(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_record_voids_entity ON record_voids(entity_type,entity_id);
