-- Etapa 9: índices adicionais para consultas gerenciais e relatórios.
-- Migração exclusivamente aditiva; não altera nem remove dados comerciais.
CREATE INDEX IF NOT EXISTS idx_sales_status_date ON sales(status, sold_at);
CREATE INDEX IF NOT EXISTS idx_sale_items_product_sale ON sale_items(product_id, sale_id);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_status_date_supplier ON purchase_orders(status, ordered_at, supplier_id);
CREATE INDEX IF NOT EXISTS idx_expenses_competence_status ON expenses(competence_date, status);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_date ON inventory_movements(occurred_at, product_id);
CREATE INDEX IF NOT EXISTS idx_inventory_outflows_date ON inventory_delivery_outflows(occurred_at, product_id);
CREATE INDEX IF NOT EXISTS idx_inventory_conversions_date ON inventory_unit_conversions(occurred_at, product_id);
