# Etapa 9.2 — Pedidos, consolidação mensal e ordenação

## Objetivo

Aprimorar o registro de pedidos dos clientes, separar a data de cadastro da previsão de entrega, permitir escolha de unidade por item e consolidar demanda e faturamento estimado por mês e fornecedor.

## Datas do pedido

- `created_at`: data/hora automática do cadastro.
- `expected_delivery_date`: data editável e referência oficial da consolidação mensal.
- `ordered_at`: mantido como espelho legado da previsão de entrega para compatibilidade com rotinas antigas.
- Migração `011_monthly_order_planning.sql`: adiciona `expected_delivery_date`, preenche os registros antigos com `ordered_at` e cria índices.

A migração não altera nem apaga `created_at`, itens, preços, status ou histórico. Pedidos existentes com `ordered_at = 2026-12-09` passam a ter `expected_delivery_date = 2026-12-09`.

## Unidade escolhida no pedido

Cada linha aceita `piece` ou `kg`, sem restringir a unidade pela modalidade padrão de venda do produto. O preço de referência é consultado primeiro na unidade solicitada; se não existir, o sistema tenta converter o preço da outra unidade pelo peso médio cadastrado. A conversão é sugestão, pode ser alterada pelo usuário e fica congelada no item do pedido.

## Consolidação mensal

Endpoint: `GET /api/consolidation/monthly?month=MM&year=AAAA`.

- Inclui rascunhos, confirmados, parcialmente entregues e entregues.
- Exclui cancelados e pedidos com registro de exclusão lógica.
- Agrupa por produto e unidade, preservando peça e kg separadamente.
- Calcula solicitado, entregue, saldo do cliente, estoque livre, compras pendentes e sugestão de compra.
- Estima faturamento bruto a partir dos preços dos itens dos pedidos, não do preço atual do cadastro.
- Marca linhas sem preço de referência.
- Resolve fornecedor por vínculo preferencial ou por vínculo ativo único; ambiguidades são exibidas para correção cadastral.
- Permite copiar texto, baixar PDF e gerar PNG por fornecedor.

## Exclusão lógica de pedido cancelado

Pedidos cancelados sem entrega em rascunho/preparação ou entrega confirmada podem ser marcados como excluídos por `record_voids`. O motivo é obrigatório. O pedido e seus itens permanecem no banco e na auditoria, mas saem da listagem operacional e da consolidação.

## Ordenação

As listas de clientes, produtos, fornecedores, pedidos, compras, estoque, vendas e entregas oferecem ordenações específicas. A ordenação é apenas de apresentação e não modifica a ordem persistida nem os dados do banco.

## Testes adicionados

- Migração 011 preenche previsão de entrega para pedidos legados.
- Data do cadastro permanece automática e independente da previsão.
- Produto configurado para venda por kg aceita pedido por peça.
- Preço por kg é convertido para preço sugerido por peça usando peso médio.
- Consolidação mensal separa unidades e calcula faturamento por preços congelados.
- Pedido cancelado pode ser excluído logicamente sem apagar o histórico.
