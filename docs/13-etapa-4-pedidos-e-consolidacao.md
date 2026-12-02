# Etapa 4 — Pedidos dos clientes e consolidação da demanda

## Objetivo

Registrar pedidos individuais dos clientes, preservar seu histórico e consolidar a demanda por produto e unidade para apoiar o planejamento das compras.

## Funcionalidades

- Criar pedidos em rascunho para clientes ativos.
- Selecionar produtos ativos já cadastrados.
- Registrar itens vendidos por peça ou por quilograma.
- Registrar data, observações e preço de referência por item.
- Capturar nome e código do produto no momento do pedido, preservando o documento histórico caso o cadastro seja renomeado.
- Consultar, pesquisar e filtrar pedidos.
- Consultar os pedidos associados a um cliente.
- Editar somente pedidos em rascunho.
- Confirmar pedidos e registrar histórico de situação.
- Cancelar pedidos em rascunho ou confirmados, preservando o histórico.
- Liberar reservas de demanda quando um pedido confirmado for cancelado.
- Consolidar pedidos confirmados por produto e unidade.
- Opcionalmente incluir rascunhos na visão de consolidação, sem tratá-los como demanda confirmada.
- Configurar estoque adicional por produto/unidade, por quantidade fixa ou percentual da demanda.
- Calcular quantidade sugerida de compra usando demanda, estoque disponível, adicional desejado e compras pendentes.

## Regras de negócio

1. Um pedido novo é criado como `draft`.
2. Somente cliente ativo e produto ativo podem ser utilizados em novos pedidos.
3. A unidade do item deve respeitar a modalidade de venda do produto.
4. Quantidades em peças são inteiras; quantidades em kg são armazenadas em gramas inteiras, com precisão de até três casas decimais na interface.
5. O preço de referência é capturado no item do pedido. Se não for informado, o sistema utiliza o preço padrão vigente, quando existir. A ausência de preço não impede o registro, mas impede a apresentação de um total estimado completo.
6. A confirmação de um pedido cria registros de reserva de demanda em `order_reservations` com estado `pending_stock`. Isso registra o compromisso comercial sem fingir que houve baixa física ou alocação em lote.
7. A alocação física das reservas aos lotes/peças será concluída na Etapa 6, quando o controle de estoque estiver operacional.
8. O cancelamento de pedido confirmado libera as reservas ainda ativas e mantém os registros históricos.
9. Pedidos confirmados alimentam a consolidação padrão. Rascunhos só entram quando o usuário ativa expressamente o filtro de inclusão.
10. Estoque disponível é obtido das quantidades atuais dos lotes, descontando reservas já alocadas fisicamente a lotes. Reservas ainda pendentes de alocação não são descontadas do estoque físico.
11. Compras pendentes são calculadas a partir da quantidade comprada menos a quantidade já recebida, para compras nos estados planejado, pedido realizado, em transporte ou parcialmente recebido.
12. O estoque adicional é configurado separadamente por produto e unidade (`piece` ou `kg`). No banco, kg é armazenado em gramas e percentuais em pontos-base (100 = 1%).
13. A quantidade sugerida de compra nunca fica negativa: `max(0, demanda + adicional - estoque disponível - compras pendentes)`.
14. A consolidação é uma recomendação. Ela não cria pedido de compra automaticamente; exige validação do proprietário.
15. Cada entrega e faturamento continuam reservados à Etapa 7. A Etapa 4 não gera venda nem conta a receber.

## Integração com as etapas seguintes

- Etapa 5: compras pendentes passarão a ser alimentadas pelos registros reais de compras.
- Etapa 6: estoque disponível e alocação física das reservas passarão a refletir lotes, peças, pesos e movimentações reais.
- Etapa 7: entregas parciais gerarão uma venda por entrega confirmada, conforme decisão aprovada.
- Etapa 8: recebimentos e contas a receber serão originados das vendas, não do simples pedido.

## Endpoints

- `GET /api/orders`
- `POST /api/orders`
- `GET /api/orders/:id`
- `PUT /api/orders/:id` (somente rascunho)
- `PATCH /api/orders/:id/status` (`confirmed` ou `cancelled`)
- `GET /api/customers/:id/orders`
- `GET /api/consolidation`
- `PUT /api/products/:productId/replenishment-settings`

## Migração de banco

A migração `005_stage4_supplier_costs_and_replenishment.sql` é aditiva. Ela acrescenta campos de custo específico por fornecedor, dados de alocação de reservas, snapshots de produto nos itens do pedido e a tabela de configuração de estoque adicional. Não remove nem recria tabelas existentes e não contém banco SQLite de demonstração.
