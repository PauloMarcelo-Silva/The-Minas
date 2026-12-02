# Dicionário de dados — versão de referência para o schema físico

Este dicionário descreve os principais campos previstos no modelo. O schema físico inicial, com tipos, nulabilidade e constraints, foi criado na Etapa 2 nas migrações SQL. Campos específicos poderão ser refinados junto da implementação de cada módulo, mantendo a documentação sincronizada.

## Convenções

- `id`: chave primária interna.
- `*_id`: chave estrangeira.
- `*_cents`: valor monetário em centavos inteiros.
- `*_grams`: peso em gramas inteiras.
- `*_at`: data/hora em ISO 8601.
- `is_active`: situação cadastral, sem exclusão histórica.

## customers

| Campo | Tipo lógico | Regra |
|---|---|---|
| id | INTEGER | PK |
| name | TEXT | Obrigatório |
| phone | TEXT | Opcional |
| whatsapp | TEXT | Opcional; pode ser igual ao telefone |
| address | TEXT | Opcional |
| city | TEXT | Opcional |
| state | TEXT | UF, quando informado |
| notes | TEXT | Opcional |
| is_active | INTEGER/BOOLEAN | Padrão verdadeiro |
| created_at / updated_at | TEXT | Auditoria temporal |

## suppliers

| Campo | Tipo lógico | Regra |
|---|---|---|
| id | INTEGER | PK |
| name | TEXT | Obrigatório |
| contact_name | TEXT | Opcional |
| phone / whatsapp | TEXT | Opcionais |
| email | TEXT | Opcional |
| address | TEXT | Opcional |
| notes | TEXT | Opcional |
| is_active | INTEGER/BOOLEAN | Desativação lógica |

## products

| Campo | Tipo lógico | Regra |
|---|---|---|
| id | INTEGER | PK |
| code | TEXT | Código interno; único quando informado |
| name | TEXT | Obrigatório |
| category_id | INTEGER | FK opcional para classificação geral; não é gerenciado nas abas individuais dos fornecedores |
| purchase_unit | TEXT | Ex.: peça, kg, caixa |
| stock_unit | TEXT | Unidade-base de estoque definida por produto |
| sale_unit | TEXT | Peça, kg ou ambas, conforme configuração |
| sale_mode | TEXT | `piece`, `weight` ou `both` |
| cost_basis | TEXT | `piece` ou `weight` |
| standard_piece_weight_grams | INTEGER | Peso de referência opcional |
| minimum_stock_pieces | INTEGER | Opcional |
| minimum_stock_grams | INTEGER | Opcional |
| default_sale_price_cents | INTEGER | Opcional até ser cadastrado |
| is_active | INTEGER/BOOLEAN | Desativação lógica |

## product_suppliers

Tabela associativa que representa a presença de um produto no catálogo de um fornecedor. A lista exibida na aba do fornecedor deverá consultar apenas vínculos ativos.

| Campo | Tipo lógico | Regra |
|---|---|---|
| id | INTEGER | PK |
| supplier_id | INTEGER | FK obrigatória para `suppliers.id` |
| product_id | INTEGER | FK obrigatória para `products.id` |
| supplier_product_code | TEXT | Código/SKU no fornecedor; opcional |
| supplier_product_name | TEXT | Nome comercial no fornecedor; opcional |
| is_active | INTEGER/BOOLEAN | Padrão verdadeiro; falso remove da lista ativa sem apagar histórico |
| is_preferred | INTEGER/BOOLEAN | Padrão falso; preferência entre fornecedores do mesmo produto |
| created_at / updated_at | TEXT | Auditoria temporal |

**Integridade:** criar restrição única para (`supplier_id`, `product_id`). Um produto pode possuir vínculos ativos com vários fornecedores. Desativar um vínculo não desativa o produto global nem os vínculos com outros fornecedores.

## customer_orders e order_items

| Campo | Tipo lógico | Regra |
|---|---|---|
| customer_orders.id | INTEGER | PK |
| customer_orders.customer_id | INTEGER | FK obrigatória |
| customer_orders.ordered_at | TEXT | Data do pedido |
| customer_orders.status | TEXT | Rascunho, confirmado, em atendimento, parcial, concluído, cancelado |
| customer_orders.notes | TEXT | Opcional |
| order_items.id | INTEGER | PK |
| order_items.order_id | INTEGER | FK obrigatória |
| order_items.product_id | INTEGER | FK obrigatória |
| order_items.quantity | INTEGER/NUMERIC | Conforme unidade do item |
| order_items.unit | TEXT | Unidade explícita |
| order_items.notes | TEXT | Opcional |

## Compras e recebimentos

| Campo | Tipo lógico | Regra |
|---|---|---|
| purchase_orders.supplier_id | INTEGER | FK obrigatória |
| purchase_orders.ordered_at | TEXT | Data da compra |
| purchase_orders.external_reference | TEXT | Opcional |
| purchase_orders.status | TEXT | Planejado, realizado, transporte, parcial, recebido, cancelado |
| purchase_items.quantity_ordered | INTEGER/NUMERIC | Unidade do item |
| purchase_items.unit_cost_cents | INTEGER | Preço unitário na unidade indicada |
| purchase_receipts.purchase_order_id | INTEGER | FK obrigatória |
| purchase_receipts.received_at | TEXT | Data efetiva |
| receipt_items.quantity_received | INTEGER/NUMERIC | Quantidade conferida |
| receipt_items.weighing_mode | TEXT | `individual` ou `batch` |
| receipt_items.total_weight_grams | INTEGER | Peso conferido, quando aplicável |
| receipt_items.actual_freight_cents | INTEGER | Frete efetivo atribuído ao recebimento |

## Estoque

| Campo | Tipo lógico | Regra |
|---|---|---|
| stock_lots.id | INTEGER | PK |
| stock_lots.receipt_item_id | INTEGER | FK de origem |
| stock_lots.product_id | INTEGER | FK obrigatória |
| stock_lots.pieces_received | INTEGER | Quantidade física recebida |
| stock_lots.weight_received_grams | INTEGER | Peso total recebido |
| stock_units.id | INTEGER | PK de peça individual |
| stock_units.stock_lot_id | INTEGER | FK obrigatória |
| stock_units.initial_weight_grams | INTEGER | Peso inicial |
| stock_units.current_weight_grams | INTEGER | Peso atual após cortes/saídas |
| stock_movements.movement_type | TEXT | Entrada, saída, devolução, perda, dano, ajuste ou estorno |
| stock_movements.quantity | INTEGER/NUMERIC | Quantidade na unidade do movimento |
| stock_movements.weight_grams | INTEGER | Peso associado, quando aplicável |
| stock_movements.reference_type/id | TEXT/INTEGER | Origem comercial/documental |
| stock_movements.occurred_at | TEXT | Data efetiva |

## Entregas, vendas e recebimentos

| Campo | Tipo lógico | Regra |
|---|---|---|
| deliveries.order_id | INTEGER | FK do pedido |
| deliveries.status | TEXT | Preparação, confirmada, cancelada |
| delivery_items.order_item_id | INTEGER | FK do item do pedido |
| delivery_items.quantity_delivered | INTEGER/NUMERIC | Quantidade efetiva |
| delivery_items.weight_delivered_grams | INTEGER | Peso efetivo |
| sales.delivery_id | INTEGER | Único: uma venda por entrega confirmada |
| sale_items.sale_price_cents | INTEGER | Preço aplicado na venda |
| sale_items.discount_cents | INTEGER | Desconto do item |
| sale_items.cost_snapshot_cents | INTEGER | Custo histórico reconhecido |
| receivables.sale_id | INTEGER | Uma obrigação principal por venda |
| receivables.amount_cents | INTEGER | Valor a receber |
| payments.amount_cents | INTEGER | Valor efetivamente recebido |
| payment_allocations.payment_id | INTEGER | FK do pagamento |
| payment_allocations.receivable_id | INTEGER | FK da obrigação |
| payment_allocations.amount_cents | INTEGER | Parcela alocada |

## Fornecedores a pagar

| Campo | Tipo lógico | Regra |
|---|---|---|
| accounts_payable.purchase_order_id | INTEGER | FK da compra |
| payable_installments.due_date | TEXT | Vencimento pactuado |
| payable_installments.amount_cents | INTEGER | Valor da parcela |
| supplier_payments.amount_cents | INTEGER | Valor efetivamente pago |
| supplier_payment_allocations.amount_cents | INTEGER | Valor aplicado à parcela |

## Despesas, viagens e auditoria

Campos essenciais:
- `expenses`: categoria, descrição, competência, valor em centavos, situação de pagamento e referência opcional à viagem.
- `trips`: data, destino, quilometragem e observações.
- `trip_customers`: clientes atendidos pela viagem.
- `trip_cost_allocations`: cliente, método, valor em centavos e memória de cálculo.
- `audit_logs`: entidade, identificador, ação, data/hora, resumo antes/depois e origem da operação.
- `attachments`: caminho local controlado, nome original, MIME type, tamanho, hash e referência documental.

## Observação sobre precisão

Os valores efetivamente lançados em documentos financeiros serão inteiros em centavos. Pesos serão inteiros em gramas. Cálculos intermediários de custo unitário poderão exigir escala inteira de precisão superior a centavos, com arredondamento explícito no momento de gerar valores financeiros.
