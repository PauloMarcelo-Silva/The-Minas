-- Etapa 9.2: separar a data de cadastro da previsão de entrega dos pedidos.
-- Os pedidos existentes preservam ordered_at como a data de referência informada pelo proprietário.
ALTER TABLE customer_orders ADD COLUMN expected_delivery_date TEXT;

UPDATE customer_orders
SET expected_delivery_date = ordered_at
WHERE expected_delivery_date IS NULL OR trim(expected_delivery_date) = '';

CREATE INDEX IF NOT EXISTS idx_customer_orders_expected_delivery
  ON customer_orders(expected_delivery_date, status, customer_id);

CREATE INDEX IF NOT EXISTS idx_order_items_product_unit
  ON order_items(product_id, unit, order_id);
