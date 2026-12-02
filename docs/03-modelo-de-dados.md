# Modelo de dados — modelo lógico e schema físico inicial

## 1. Princípios

- Banco relacional SQLite.
- Chaves primárias numéricas internas.
- Chaves estrangeiras com integridade habilitada.
- Cadastros desativáveis; documentos financeiros e movimentos não são apagados fisicamente.
- Datas armazenadas em formato ISO 8601 local/UTC definido por padrão único do projeto; exibição em `dd/mm/aaaa`.
- Valores monetários de documentos em centavos inteiros.
- Pesos em gramas inteiras.
- Quantidades fracionárias só são aceitas quando a unidade do produto exigir; peças inteiras permanecem inteiras.

## 2. Diagrama entidade-relacionamento

```mermaid
erDiagram
 CUSTOMERS ||--o{ CUSTOMER_ORDERS : realiza
 CUSTOMER_ORDERS ||--|{ ORDER_ITEMS : contem
 PRODUCTS ||--o{ ORDER_ITEMS : solicitado
 SUPPLIERS ||--o{ PRODUCT_SUPPLIERS : oferece
 PRODUCTS ||--o{ PRODUCT_SUPPLIERS : possui
 SUPPLIERS ||--o{ PURCHASE_ORDERS : recebe
 PURCHASE_ORDERS ||--|{ PURCHASE_ITEMS : contem
 PRODUCTS ||--o{ PURCHASE_ITEMS : adquirido
 PURCHASE_ORDERS ||--o{ PURCHASE_RECEIPTS : recebe
 PURCHASE_RECEIPTS ||--|{ RECEIPT_ITEMS : confere
 PRODUCTS ||--o{ RECEIPT_ITEMS : recebido
 RECEIPT_ITEMS ||--o{ STOCK_LOTS : origina
 STOCK_LOTS ||--o{ STOCK_UNITS : detalha
 PRODUCTS ||--o{ STOCK_MOVEMENTS : movimenta
 STOCK_LOTS ||--o{ STOCK_MOVEMENTS : referencia
 ORDER_ITEMS ||--o{ ORDER_RESERVATIONS : reserva
 STOCK_LOTS ||--o{ ORDER_RESERVATIONS : aloca
 CUSTOMER_ORDERS ||--o{ DELIVERIES : atendido
 DELIVERIES ||--|{ DELIVERY_ITEMS : contem
 DELIVERY_ITEMS }o--|| ORDER_ITEMS : atende
 DELIVERIES ||--o| SALES : fatura
 SALES ||--|{ SALE_ITEMS : possui
 PRODUCTS ||--o{ SALE_ITEMS : vendido
 SALES ||--o| RECEIVABLES : gera
 RECEIVABLES ||--o{ PAYMENT_ALLOCATIONS : recebe
 PAYMENTS ||--o{ PAYMENT_ALLOCATIONS : alocado
 PURCHASE_ORDERS ||--o{ ACCOUNTS_PAYABLE : origina
 ACCOUNTS_PAYABLE ||--|{ PAYABLE_INSTALLMENTS : divide
 PAYABLE_INSTALLMENTS ||--o{ SUPPLIER_PAYMENT_ALLOCATIONS : recebe
 SUPPLIER_PAYMENTS ||--o{ SUPPLIER_PAYMENT_ALLOCATIONS : alocado
 TRIPS ||--o{ TRIP_EXPENSES : possui
 TRIPS ||--o{ TRIP_CUSTOMERS : atende
 TRIPS ||--o{ TRIP_COST_ALLOCATIONS : distribui
 CUSTOMERS ||--o{ TRIP_CUSTOMERS : participa
 CUSTOMERS ||--o{ CUSTOMER_PRICES : possui
 PRODUCTS ||--o{ CUSTOMER_PRICES : precificado
```

## 3. Domínios de tabelas

### Cadastros

- `customers`: cadastro e situação do cliente.
- `suppliers`: cadastro e situação do fornecedor.
- `products`: unidade de compra, estoque, venda, modalidade de venda, base de custo, peso padrão e estoque mínimo. O produto é um cadastro global, independente do fornecedor.
- `categories`: classificação geral dos produtos, separada do catálogo individual de cada fornecedor.
- `product_suppliers`: relação N:N entre produtos e fornecedores, incluindo código externo, nome/descrição usada pelo fornecedor quando diferente, preferência e situação ativa/inativa. Essa relação alimenta a lista de produtos da aba de cada fornecedor.
- `payment_methods`: formas de pagamento editáveis.
- `expense_categories`: categorias de despesas editáveis.

### Preços e custos

- `product_prices`: preço padrão com início e fim de vigência.
- `customer_prices`: preço específico por cliente e produto, com vigência.
- `price_history`: trilha de alterações de preço/custo, autor, data e justificativa.
- `freight_tariffs`: histórico de tarifa por kg e período de vigência.
- `freight_allocations`: distribuição do frete efetivo por item de recebimento.

### Pedidos

- `customer_orders`: cliente, data, situação, observações e totais informativos.
- `order_items`: produto, quantidade solicitada, unidade e preço apenas se a política comercial exigir cotação no pedido.
- `order_status_history`: transições de situação.
- `order_reservations`: quantidade/peso reservados por item do pedido, lote ou peça e estado da reserva.

### Compras e recebimentos

- `purchase_orders`: fornecedor, referência externa, datas, status, condição de pagamento e totais.
- `purchase_items`: produto, quantidade pedida, preço, unidade e saldo ainda não recebido.
- `purchase_receipts`: recebimento parcial ou total, data, frete e conferência.
- `receipt_items`: quantidade recebida, peso, método de pesagem e divergências.
- `purchase_attachments`: referência a comprovantes, notas e imagens.

### Estoque

- `stock_lots`: lote de origem, produto, quantidade de peças e peso agregado.
- `stock_units`: registro de peça individual quando a pesagem individual for escolhida; peso inicial e peso atual.
- `stock_movements`: livro de entradas, saídas, devoluções, perdas, danos, ajustes e reversões.
- `stock_balances`: opcional como projeção/cache reconstruível; nunca será a fonte primária de verdade.

### Entregas e vendas

- `deliveries`: pedido, data, status, rota/observação e confirmação.
- `delivery_items`: vínculo com item do pedido, quantidade e peso efetivamente entregues.
- `sales`: uma venda por entrega confirmada, com snapshots de valores e totais.
- `sale_items`: produto, quantidade, peso, preço unitário, desconto e custo histórico.

### Financeiro

- `receivables`: obrigação a receber vinculada à venda.
- `payments`: lançamentos de recebimentos de clientes.
- `payment_allocations`: distribuição de um recebimento entre uma ou mais contas a receber.
- `accounts_payable`: obrigação com fornecedor vinculada à compra.
- `payable_installments`: vencimentos e valores previstos.
- `supplier_payments`: pagamentos efetivos ao fornecedor.
- `supplier_payment_allocations`: distribuição do pagamento entre parcelas/obrigações.
- `expenses`: despesas operacionais, com data de competência e pagamento.
- `cash_transactions`: projeção/registro consolidado de entradas e saídas efetivas, com vínculo à origem para evitar duplicidade.

### Viagens, administração e importação

- `trips`, `trip_customers`, `trip_expenses`, `trip_cost_allocations`.
- `settings`, `audit_logs`, `attachments`, `backups`.
- `import_batches`, `import_rows`.

### Estrutura lógica de `product_suppliers`

- `id`: chave primária.
- `product_id`: FK obrigatória para `products`.
- `supplier_id`: FK obrigatória para `suppliers`.
- `supplier_product_code`: código/SKU utilizado pelo fornecedor, opcional.
- `supplier_product_name`: nome ou descrição comercial utilizada pelo fornecedor, opcional.
- `is_active`: indica se o produto aparece no catálogo ativo daquele fornecedor.
- `is_preferred`: indica preferência de fornecimento quando houver mais de um fornecedor ativo para o produto.
- `created_at` e `updated_at`: auditoria temporal.
- Restrição única recomendada para o par (`supplier_id`, `product_id`), evitando vínculos duplicados.

A desativação de um vínculo não apaga o produto nem os documentos históricos. Se o mesmo produto estiver vinculado a outro fornecedor, sua disponibilidade nesse outro catálogo não será afetada. A reativação reutiliza o vínculo existente. A criação de categorias não faz parte da tela de catálogo do fornecedor.

## 4. Decisões de modelagem que exigem atenção na implementação

1. `stock_movements` será o livro de eventos do estoque. Saldos materializados, se usados por desempenho, serão reconstruíveis.
2. `stock_units` só será obrigatório para recebimentos pesados individualmente. Recebimentos por lote usarão quantidade de peças e peso total agregados.
3. Uma entrega confirmada e sua venda, baixa de estoque e conta a receber deverão ser gravadas atomicamente.
4. Um pagamento de cliente pode ser alocado em mais de uma conta a receber; uma conta pode receber vários pagamentos.
5. Um pagamento a fornecedor também pode ser alocado entre parcelas/obrigações.
6. Compra e recebimento são entidades distintas: uma compra pode ter vários recebimentos.
7. A obrigação a pagar não é necessariamente idêntica ao momento da entrada física; deverá seguir a condição comercial efetivamente pactuada.
8. O custo médio é mantido por produto e unidade de avaliação. Conversões peça/kg dependem de peso individual ou peso médio documentado.
9. Frete de aquisição compõe custo do estoque; despesa de entrega ao cliente compõe custo de distribuição.
10. Cancelamentos e correções financeiras/estoque devem gerar estornos ou eventos compensatórios auditáveis, nunca apagar lançamentos confirmados.

## 5. Chaves e índices previstos

- Índices por nome/status em clientes, fornecedores e produtos.
- Índices por data e status em pedidos, compras, recebimentos, entregas, vendas e despesas.
- Índices por vencimento/situação em contas a pagar e receber.
- Índice composto em `order_items(order_id, product_id)`.
- Índice composto em `stock_movements(product_id, occurred_at)`.
- Unicidade de códigos internos e referências externas quando aplicável, sem presumir que todo fornecedor forneça identificador único.

Este modelo orientou o schema físico inicial criado na Etapa 2. O DDL está dividido em três migrações SQL versionadas em `backend/database/migrations/`. A implementação funcional das operações e a validação das regras transacionais serão realizadas nas etapas dos respectivos módulos. O banco é criado vazio, sem dados comerciais fictícios.


## Complemento — Etapa 4 (migração 005)

- `product_suppliers.supplier_cost_cents` e `supplier_cost_unit`: custo praticado por fornecedor, independente do custo global do produto.
- `product_replenishment_settings`: estoque adicional por produto/unidade, fixo ou percentual.
- `customer_orders`, `order_items` e `order_status_history`: pedidos e histórico de situação.
- `order_reservations`: reserva de demanda na confirmação e futura alocação física na Etapa 6.
- `order_items.product_name_snapshot` e `product_code_snapshot`: preservam o nome/código exibidos no momento do pedido.
