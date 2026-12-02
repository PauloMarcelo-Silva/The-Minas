# Etapa 9 — Dashboard gerencial e relatórios

## Objetivo

Transformar o dashboard e o módulo Relatórios em consultas gerenciais funcionais, com filtros por período, comparação com intervalo anterior e exportação CSV. As consultas utilizam exclusivamente os registros persistidos no SQLite.

## Funcionalidades

- Dashboard com seleção de mês/ano.
- Indicadores de faturamento, lucro bruto, resultado líquido, estoque investido e contas a receber.
- Gráfico de faturamento e resultado líquido por dia (períodos de até 45 dias) ou mês.
- Despesas por categoria.
- Produtos mais vendidos e faturamento por fornecedor.
- Atividade recente combinando vendas, compras, despesas e pagamentos.
- Relatórios de vendas, produtos, clientes, fornecedores, despesas e posição atual do estoque.
- Filtros por dia, mês, ano e intervalo personalizado.
- Comparação com intervalo imediatamente anterior de mesma duração.
- Exportação CSV compatível com Excel (UTF-8 BOM e separador `;`).
- Impressão da tela de relatórios pelo navegador, com CSS específico para salvar como PDF.

## Regras de cálculo

- Faturamento: vendas ativas por `sold_at`; cada venda corresponde a uma entrega confirmada.
- Custo das mercadorias: soma dos snapshots de custo em `sale_items`.
- Lucro bruto: faturamento menos custo das mercadorias.
- Despesas: despesas não canceladas pela data de competência; quando ausente, usa `incurred_on`.
- Resultado líquido: lucro bruto menos despesas do período.
- Fluxo de caixa: somente transações efetivas de `cash_transactions` dentro do período.
- Compras por fornecedor: compras não canceladas pela data `ordered_at`; os valores são estimados registrados no pedido de compra.
- Rentabilidade por cliente: receita menos custo das mercadorias e rateio de despesas de viagem atribuído ao cliente.
- Estoque atual: posição das `inventory_balances`.
- Evolução do valor do estoque: reconstrução mensal a partir do saldo atual e dos deltas históricos de entradas, saídas e conversões. Não apresentar posição histórica se não houver trilha completa de movimentações; a posição atual permanece a fonte de verdade.

## Exportações

`GET /api/reports/export/:type.csv?from=AAAA-MM-DD&to=AAAA-MM-DD`

Tipos: `sales`, `products`, `customers`, `suppliers`, `expenses`, `cashflow`, `inventory`.

## API

- `GET /api/reports/overview?from=...&to=...`
- `GET /api/reports/export/:type.csv?from=...&to=...`

## Migração 009

A migração `009_reporting_indexes.sql` é aditiva e cria índices de consulta para vendas, itens vendidos, compras, despesas e movimentações de estoque. Não cria dados comerciais nem altera registros existentes.

## Limites conhecidos

- A posição atual do estoque é sempre consultável. A reconstrução histórica do valor depende do histórico de movimentações disponível desde a abertura/primeira entrada.
- Comparação de períodos utiliza o intervalo imediatamente anterior com a mesma quantidade de dias.
- O PDF é obtido pela impressão do navegador (Salvar como PDF); a exportação de dados tabulares é CSV.
- Não há saldo bancário conciliado nesta etapa; o indicador continua sendo fluxo líquido realizado, conforme a Etapa 8.
