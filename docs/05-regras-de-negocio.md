# Regras de negócio consolidadas

## 1. Cadastros e histórico

- RB-001: clientes, fornecedores e produtos com histórico não serão excluídos fisicamente; serão desativados.
- RB-002: alterações de preço e custo devem manter histórico com data de vigência.
- RB-003: venda confirmada preserva snapshot de preço, desconto, custo e unidade utilizados.
- RB-004: o catálogo de cada fornecedor é formado pelos vínculos ativos em `product_suppliers`; um produto pode estar vinculado a vários fornecedores.
- RB-005: adicionar produto à aba de um fornecedor cria ou reativa o vínculo fornecedor-produto; se o produto ainda não existir, deverá ser cadastrado no catálogo global antes ou durante a vinculação.
- RB-006: remover produto da aba de um fornecedor desativa somente o vínculo (`product_suppliers.is_active = false`), sem apagar o produto global nem documentos e movimentos históricos.
- RB-007: desativar um vínculo não altera a situação do mesmo produto em outros fornecedores. A reativação restaura o vínculo existente, sem duplicá-lo.
- RB-008: o gerenciamento de produtos por fornecedor não inclui criação, edição ou remoção de categorias; categorias são classificação geral do cadastro de produtos.
- RB-009: clientes podem ser adicionados, editados, desativados/removidos da lista de seleção e reativados; a desativação não apaga nem desvincula pedidos, vendas, recebimentos ou demais registros históricos.

## 2. Pedidos e consolidação

- RB-010: pedido em rascunho não reserva estoque.
- RB-011: confirmação do pedido aciona reserva automática do saldo disponível.
- RB-012: reserva não reduz estoque físico.
- RB-013: pedido pode ser atendido parcialmente.
- RB-014: consolidação soma somente pedidos elegíveis e compara unidades compatíveis.
- RB-015: quantidade sugerida de compra = demanda confirmada ainda não reservada + estoque adicional - estoque disponível - compras pendentes ainda não recebidas; resultado mínimo zero.
- RB-016: a sugestão precisa ser revisada e aprovada pelo proprietário antes da criação da compra.
- RB-017: compras pendentes não podem ser descontadas duas vezes após recebimento parcial.

## 3. Compra e recebimento

- RB-020: compra e recebimento são documentos distintos.
- RB-021: uma compra pode ter vários recebimentos.
- RB-022: apenas quantidades conferidas e recebidas entram no estoque.
- RB-023: diferença entre pedido e recebido deve ser registrada.
- RB-024: compras Buba e Vila são lançadas manualmente após a compra externa.
- RB-025: pedido Vereda da Serra é gerado no ERP para exportação; o envio ao fornecedor permanece manual.
- RB-026: contas a pagar seguem a condição e os vencimentos efetivamente acordados.

## 4. Peças e peso

- RB-030: o produto pode ter controle por peça, por peso ou ambos.
- RB-031: recebimento admite pesagem individual ou por lote.
- RB-032: no modo individual, cada peça possui peso inicial e peso atual.
- RB-033: no modo lote, o recebimento registra número de peças e peso agregado.
- RB-034: saída parcial em kg reduz peso; não reduz quantidade de peças inteiras até que uma peça seja efetivamente esgotada/retirada.
- RB-035: quando o lote agregado não permitir identificar a peça de origem, a operação deve preservar o controle agregado e não inventar peso individual.
- RB-036: a unidade de avaliação de custo é definida por produto (peça ou peso); conversões exigem peso real ou média documentada.
- RB-037: o estoque disponível é saldo físico menos reservas ativas, por unidade compatível.

## 5. Reserva e entrega

- RB-040: confirmação do pedido reserva automaticamente o disponível.
- RB-041: se o estoque for insuficiente, reserva-se a parcela disponível e o restante fica pendente de reposição.
- RB-042: recebimentos posteriores podem atender reservas pendentes, priorizando confirmação mais antiga; proprietário pode ajustar com registro de auditoria.
- RB-043: entrega confirmada baixa apenas a quantidade/peso efetivamente entregue.
- RB-044: cancelamento de pedido libera reservas não consumidas.
- RB-045: uma entrega confirmada gera uma venda independente (`per_delivery`).
- RB-046: venda, baixa de estoque e conta a receber devem ser atômicas.
- RB-047: cancelamento de entrega/venda confirmada exige processo de estorno auditável, com tratamento de devolução física quando aplicável.

## 6. Custos e frete

- RB-050: custo de entrada inclui aquisição, frete de entrada e outros custos diretamente atribuíveis.
- RB-051: custo médio ponderado é calculado na unidade de avaliação do produto.
- RB-052: frete previsto = peso considerado × tarifa histórica por kg.
- RB-053: se houver divergência, o frete efetivo prevalece para o custo real; diferença e justificativa ficam registradas.
- RB-054: rateio padrão de frete de entrada é proporcional ao peso dos produtos.
- RB-055: peso estimado deve ser identificado como estimado/provisório.
- RB-056: mudança de tarifa não recalcula recebimentos anteriores.
- RB-057: custo de frete de aquisição integra estoque; custo de viagem/entrega é distribuição.

## 7. Recebimentos e pagamentos

- RB-060: cada recebimento de cliente é um lançamento independente.
- RB-061: pagamentos podem ser parciais, integrais ou distribuídos entre várias vendas.
- RB-062: saldo a receber = obrigação - pagamentos alocados.
- RB-063: status: em aberto, parcialmente pago, pago ou em atraso quando houver vencimento.
- RB-064: pagamento não pode ser alocado acima do saldo da obrigação sem tratamento explícito de adiantamento/crédito.
- RB-065: pagamentos a fornecedores também são lançamentos independentes e podem liquidar parcialmente parcelas.
- RB-066: um pagamento não deve substituir nem sobrescrever outro.

## 8. Resultado e caixa

- RB-070: compra de mercadoria para estoque não é despesa operacional integral no momento da compra.
- RB-071: custo da mercadoria vendida é reconhecido na venda/baixa correspondente.
- RB-072: fluxo de caixa considera entradas e saídas efetivamente liquidadas.
- RB-073: resultado econômico considera receita de venda, custo da mercadoria vendida e despesas atribuídas ao período.
- RB-074: uma despesa alocada à viagem não pode ser contabilizada novamente como despesa geral.
- RB-075: rateio de viagem pode ser manual, igual, por peso ou por valor de vendas; soma das alocações deve reconciliar com o total elegível.

## 9. Correções e auditoria

- RB-080: operação confirmada não é apagada; correção ocorre por estorno ou evento compensatório.
- RB-081: transações compostas usam transação SQLite.
- RB-082: alterações de tarifa, preço, custo, estoque, pagamento e status são auditáveis.
- RB-083: valores financeiros são armazenados em centavos inteiros e pesos em gramas inteiras.


## Complemento — Etapa 4

- Pedido começa como rascunho e somente pedido em rascunho pode ser editado.
- Confirmação cria reserva de demanda; não efetua baixa física.
- Cancelamento libera reservas ativas e preserva histórico.
- Consolidação padrão considera pedidos confirmados; rascunhos só entram quando solicitados pelo usuário.
- Sugestão de compra = máximo entre zero e (demanda + estoque adicional - estoque disponível - compras pendentes).
- Estoque adicional é configurado por produto e unidade, em quantidade fixa ou percentual.
- A consolidação é consultiva e não cria compra automaticamente.
