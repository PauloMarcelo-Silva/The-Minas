# Etapa 9.1 — Correção segura de registros

## Objetivo

Disponibilizar uma área administrativa para localizar e corrigir registros lançados por engano sem apagar fisicamente o histórico do ERP.

## Princípio

A operação apresentada na interface como “Excluir / estornar” é uma exclusão lógica com reversão dos efeitos aplicáveis. O registro original, seus vínculos e os dados de auditoria permanecem no SQLite. Toda correção exige justificativa de 5 a 500 caracteres.

## Tipos abrangidos

- Compra: cancela a compra e a obrigação a pagar vinculada. Se houve recebimento, estorna as entradas de estoque somente quando não existem movimentos posteriores para o produto/unidade e o saldo livre/custo permitem a reversão. Pagamentos ativos bloqueiam a operação; pagamentos lançados por engano devem ser estornados primeiro.
- Venda/entrega: uma única operação corrige a entrega e a venda vinculada. Entregas confirmadas exigem confirmação de que a mercadoria retornou ao estoque ou que a baixa foi registrada por engano, e não podem ter recebimentos ativos. O sistema reverte a saída, cancela a conta a receber, marca a venda como estornada, cancela a entrega e restaura a reserva do pedido.
- Pedido de cliente: permite cancelar rascunhos e pedidos confirmados sem entregas confirmadas. As reservas ativas são liberadas. Pedidos com entrega parcial/total exigem estorno prévio das entregas.
- Movimentação manual de estoque: estorna entradas/saídas, perdas e avarias com movimento inverso. Entradas de compra e saídas de venda devem ser corrigidas pelo documento de origem. Estornar uma saída/perda exige confirmar que a mercadoria está fisicamente disponível.
- Conversão peça/kg: desfaz a conversão se houver quantidade livre e custo suficiente na posição em kg; transfere quantidade e custo de volta para peças.
- Despesa: cancela a despesa. Se estiver paga, exige confirmação de que o lançamento foi registrado por engano e que não houve saída real de dinheiro; o movimento de caixa correspondente é marcado como estornado.
- Viagem: cancela a viagem, mas não apaga despesas relacionadas. Cada despesa deve ser corrigida individualmente se também estiver errada.
- Recebimento de cliente e pagamento de fornecedor: permite estornar lançamentos financeiros registrados por engano. Exige confirmação de que não houve movimentação real de dinheiro. Recalcula contas a receber/a pagar e remove o lançamento estornado dos indicadores de caixa, mantendo o registro para auditoria.

## Persistência e auditoria

A migração `010_safe_record_voids.sql` adiciona `voided_at` e `void_reason` em `payments`, `supplier_payments` e `cash_transactions`, e cria `record_voids` com tipo, identificador, motivo, snapshot anterior, efeitos, operador e data.

Estornos de estoque criam movimentos inversos em `inventory_movements`. Os documentos de origem permanecem preservados. A tela inclui consulta do histórico de estornos.

## Restrições deliberadas

- Não há `DELETE` físico de documentos comerciais/financeiros.
- Não se estorna compra recebida se houve movimentação posterior de estoque para o mesmo produto/unidade; a dependência precisa ser corrigida primeiro.
- Não se estorna venda/entrega com recebimento ativo; o lançamento de recebimento incorreto deve ser estornado antes.
- O estorno de recebimento/pagamento/despesa paga é destinado a erro de lançamento sem movimentação financeira real. Não substitui um processo de reembolso ou devolução real de dinheiro.
- As despesas vinculadas a uma viagem não são canceladas automaticamente ao cancelar a viagem.

## API

- `GET /api/record-management?type=all`
- `GET /api/record-management/history?limit=200`
- `POST /api/record-management/:type/:id/void`

O corpo exige `reason`; conforme o tipo, também exige `stock_return_confirmed` e/ou `financial_entry_error_confirmed`.

## Testes

A suíte de serviços/controladores cobre compra recebida e não recebida, bloqueio por movimentos posteriores, estorno de entrega, bloqueio por recebimento ativo, estorno de pagamentos, despesa paga, conversão peça/kg, ajustes de estoque, reserva de pedidos e histórico de estornos.
