# Etapa 7 — De Minas ERP v0.7.0

## Correções solicitadas

1. Na tela **Compras**, a unidade de aquisição pode ser **peça ou kg**, mesmo que o produto tenha modalidade de VENDA exclusiva em kg. O bloqueio anterior foi removido do formulário. O backend já aceitava ambas e continua validando unidades.
2. O custo do fornecedor é apresentado na unidade correta. Ao usar custo por kg em compra por peça (ou o contrário), o sistema usa o peso padrão cadastrado para sugerir a conversão. Se não houver peso padrão, exige que o operador informe o custo na unidade escolhida.
3. O arquivo PDF ou PNG do pedido de cliente é nomeado como `AAAA-MM-DD_Nome-do-Cliente_PED-AAAAMM-NNNN.pdf` (ou `.png`). A data é a do pedido, e o nome é normalizado para caracteres compatíveis com Windows. O número do pedido evita colisões.
4. **Peça comprada para revenda por kg:** no módulo Estoque, o botão **Converter em kg** permite transferir peças para a posição kg com **pesagem real**; o custo é transferido, não duplicado. A conversão não é automática nem estimada silenciosamente.

## Fluxo de Vendas e Entregas

1. O cliente faz um pedido, que precisa ser **confirmado**.
2. Em **Vendas e entregas**, clique **Nova entrega**, escolha o pedido e a quantidade que será entregue por produto. É possível deixar alguns itens com zero para entregas parciais.
3. Informe o preço real de venda na unidade do pedido e descontos por item.
4. **Salvar separação** cria um rascunho sem baixa de estoque nem faturamento.
5. **Confirmar entrega** exige estoque físico disponível, respeita reservas de outros clientes, baixa o estoque ao custo médio, reduz a reserva do pedido, registra uma venda e gera a conta a receber na mesma transação SQLite. Uma falha reverte tudo.
6. O pedido fica **parcialmente entregue** ou **entregue**, conforme as quantidades restantes.
7. A aba **Vendas faturadas** mostra cada venda, seus valores e custo de estoque. O dashboard passa a exibir faturamento, lucro bruto e valores a receber.

## Regras de integridade

- Uma venda por entrega confirmada (`sales.delivery_id UNIQUE`).
- Cada item de venda tem um item de entrega único (`sale_items.delivery_item_id UNIQUE`).
- A baixa física tem registro único por item de entrega (`inventory_delivery_outflows.delivery_item_id UNIQUE`).
- Entregas já confirmadas não podem ser confirmadas outra vez ou canceladas nesta etapa.
- Uma única entrega aberta (rascunho/em separação) por pedido, evitando duplicar a separação.
- Nunca entregar mais que o saldo do pedido, nunca reduzir estoque abaixo de zero.
- Reservas de outros pedidos são respeitadas.
- Sem alterar as migrações anteriores. A migração 007 é aditiva.
- O financeiro registra a **conta a receber**, mas a quitação/pagamentos será tratada na Etapa 8.
- Despesas e lucro líquido serão tratados na Etapa 8; o lucro bruto já considera o custo de estoque.

## API

- `GET /api/deliveries/eligible-orders`
- `GET /api/deliveries/orders/:id/remaining`
- `GET /api/deliveries`
- `POST /api/deliveries`
- `GET /api/deliveries/:id`
- `PATCH /api/deliveries/:id/confirm`
- `PATCH /api/deliveries/:id/cancel`
- `GET /api/sales`
- `GET /api/sales/:id`
- `POST /api/inventory/conversions`

## Testes cruciais

- [ ] Comprar 3 peças de produto vendido por kg; confirmar custo convertido e recebimento em peças.
- [ ] Conferir a função Estoque → Converter em kg, usando peso real total; validar que o estoque em peças cai e o estoque em kg sobe sem aumentar o valor do estoque.
- [ ] Criar pedido de 6 peças; entregar 2, confirmar venda; depois entregar as outras 4. Verificar duas vendas, duas contas a receber e nenhuma baixa duplicada.
- [ ] Confirmar entrega maior que saldo/estoque: deve bloquear sem faturar.
- [ ] Conferir nomes de PDF e PNG com data e nome do cliente.
- [ ] Verificar faturamento, lucro bruto e valores a receber no dashboard.
- [ ] `npm test` e `npm run db:check` (migrações 007, integridade e FK `ok`).
