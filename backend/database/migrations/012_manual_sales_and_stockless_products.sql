-- De Minas ERP - Etapa 9.3: vendas avulsas/historicas e correcao de registros cancelados.
-- Alteracoes aditivas: preservam os registros das etapas anteriores.

ALTER TABLE products ADD COLUMN tracks_inventory INTEGER NOT NULL DEFAULT 1
  CHECK (tracks_inventory IN (0,1));

ALTER TABLE customer_orders ADD COLUMN origin TEXT NOT NULL DEFAULT 'customer_order'
  CHECK (origin IN ('customer_order','manual_sale'));
ALTER TABLE deliveries ADD COLUMN origin TEXT NOT NULL DEFAULT 'customer_order'
  CHECK (origin IN ('customer_order','manual_sale'));
ALTER TABLE sales ADD COLUMN origin TEXT NOT NULL DEFAULT 'delivery'
  CHECK (origin IN ('delivery','manual_sale'));

ALTER TABLE delivery_items ADD COLUMN cost_is_known INTEGER NOT NULL DEFAULT 1
  CHECK (cost_is_known IN (0,1));
ALTER TABLE sale_items ADD COLUMN cost_is_known INTEGER NOT NULL DEFAULT 1
  CHECK (cost_is_known IN (0,1));
ALTER TABLE sale_items ADD COLUMN description TEXT;

CREATE INDEX IF NOT EXISTS idx_customer_orders_origin ON customer_orders(origin,status,ordered_at);
CREATE INDEX IF NOT EXISTS idx_deliveries_origin ON deliveries(origin,status,delivered_at);
CREATE INDEX IF NOT EXISTS idx_sales_origin ON sales(origin,status,sold_at);
CREATE INDEX IF NOT EXISTS idx_sale_items_cost_known ON sale_items(cost_is_known,sale_id);

-- Se o produto "Diversos" ja existir e nunca tiver movimentacao/compra,
-- transforma-o em item sem controle de estoque para vendas avulsas.
UPDATE products
SET tracks_inventory=0,
    sale_unit='kg',
    sale_mode='both',
    cost_basis='kg',
    default_sale_price_cents=6220,
    notes=CASE WHEN COALESCE(notes,'')='' THEN 'Produto generico para vendas avulsas/historicas, sem movimentacao de estoque. Preco padrao inicial: R$ 62,20/kg.' ELSE notes END,
    updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE name='Diversos' COLLATE NOCASE
  AND NOT EXISTS (SELECT 1 FROM inventory_movements im WHERE im.product_id=products.id)
  AND NOT EXISTS (SELECT 1 FROM purchase_items pi WHERE pi.product_id=products.id)
  AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.product_id=products.id)
  AND NOT EXISTS (SELECT 1 FROM sale_items si WHERE si.product_id=products.id)
  AND NOT EXISTS (SELECT 1 FROM inventory_balances ib WHERE ib.product_id=products.id AND (ib.quantity<>0 OR ib.total_cost_cents<>0))
  AND NOT EXISTS (SELECT 1 FROM product_suppliers ps WHERE ps.product_id=products.id AND ps.is_active=1);

-- Cadastro inicial solicitado pelo proprietario: sem fornecedor e sem estoque.
-- R$ 62,20/kg e apenas o preco padrao inicial editavel; custo de aquisicao nao e presumido.
INSERT INTO products
  (code,name,purchase_unit,stock_unit,sale_unit,sale_mode,cost_basis,default_weight_grams,
   standard_cost_cents,default_sale_price_cents,minimum_stock_pieces,minimum_stock_grams,
   notes,is_active,tracks_inventory)
SELECT 'DIVERSOS-AVULSO','Diversos','kg','kg','kg','both','kg',NULL,
       NULL,6220,0,0,
       'Produto generico para registrar vendas avulsas/historicas sem compra ou movimentacao de estoque. Preco padrao inicial editavel: R$ 62,20/kg. Informe o custo real em cada venda para calcular a lucratividade.',
       1,0
WHERE NOT EXISTS (SELECT 1 FROM products WHERE name='Diversos' COLLATE NOCASE)
  AND NOT EXISTS (SELECT 1 FROM products WHERE code='DIVERSOS-AVULSO');

-- Caso ja existisse um "Diversos" com historico, cria-se uma variante distinta
-- para nao alterar a natureza contabil do cadastro historico.
INSERT INTO products
  (code,name,purchase_unit,stock_unit,sale_unit,sale_mode,cost_basis,default_weight_grams,
   standard_cost_cents,default_sale_price_cents,minimum_stock_pieces,minimum_stock_grams,
   notes,is_active,tracks_inventory)
SELECT 'DIVERSOS-AVULSO','Diversos (venda avulsa)','kg','kg','kg','both','kg',NULL,
       NULL,6220,0,0,
       'Produto generico para vendas avulsas/historicas sem compra ou movimentacao de estoque. Preco padrao inicial editavel: R$ 62,20/kg. Informe o custo real em cada venda para calcular a lucratividade.',
       1,0
WHERE EXISTS (SELECT 1 FROM products WHERE name='Diversos' COLLATE NOCASE AND tracks_inventory=1)
  AND NOT EXISTS (SELECT 1 FROM products WHERE code='DIVERSOS-AVULSO');
