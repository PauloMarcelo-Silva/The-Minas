# Etapa 9.3 — Vendas avulsas/históricas e correção ampliada de registros

## Objetivo

Permitir que a De Minas registre vendas históricas ou genéricas sem criar compras ou movimentações de estoque e ampliar a correção lógica de compras, vendas e entregas de teste, sem apagar trilhas de auditoria nem produzir resultados financeiros fictícios.

## Decisões incorporadas

1. Compras canceladas sem dependências financeiras/físicas podem ser removidas logicamente do histórico operacional.
2. Entregas canceladas sem venda ativa vinculada podem ser removidas logicamente do histórico operacional.
3. Vendas faturadas por entrega são corrigidas junto com a entrega de origem.
4. Vendas avulsas/históricas utilizam um produto sem controle de estoque, como `Diversos`.
5. O produto `Diversos` não é vinculado a Buba, Vila ou Vereda da Serra e não participa de compras, reservas ou reposição.
6. O preço de venda padrão inicial de `Diversos` é R$ 62,20/kg, informado pelo proprietário e editável. Esse valor não representa o custo.
7. O custo de aquisição de cada linha da venda avulsa pode ser informado manualmente. Se não for conhecido, o sistema marca o custo como pendente.
8. Vendas avulsas geram faturamento e conta a receber e são consideradas em relatórios, sem criar entrada ou saída de estoque.
9. Recebimentos reais impedem estorno da venda até que se corrija a movimentação financeira de origem, quando ela tiver sido lançada por engano.

## Fluxo da venda avulsa

1. Abrir `Vendas e entregas → Vendas faturadas → Registrar venda avulsa/histórica`.
2. Selecionar cliente e informar a data real da venda, inclusive uma data passada.
3. Selecionar `Diversos`, informar descrição livre, unidade, quantidade e preço de venda.
4. Informar o custo por unidade se conhecido; caso contrário, deixar em branco.
5. Salvar. O ERP registra a venda, cria a conta a receber e mantém snapshots do preço, custo e descrição.
6. Registrar pagamentos reais no módulo Financeiro, utilizando as datas e formas de pagamento efetivas.
7. Se o custo ficou pendente, abrir os detalhes da venda e informar/corrigir o custo posteriormente.

## Tratamento de custo desconhecido

`cost_is_known=0` identifica custo ainda não informado. O valor de custo armazenado como zero é apenas um marcador técnico e não pode ser interpretado como custo real zero.

- O faturamento continua reconhecido normalmente.
- O custo das mercadorias vendidas, lucro bruto e resultado líquido do período ficam pendentes quando houver ao menos um item ativo sem custo conhecido.
- Os relatórios informam a quantidade de itens pendentes.
- Ao informar o custo, `cost_snapshot_cents` é recalculado e os relatórios passam a apresentar a lucratividade correspondente.

## Correção de registros

### Compras

- Compras canceladas sem pagamentos ou recebimentos ficam disponíveis para remoção lógica.
- Compras com recebimento físico exigem avaliação do plano de reversão de estoque.
- Pagamentos ativos vinculados bloqueiam o estorno até que a movimentação financeira indevida seja corrigida.

### Vendas e entregas

- Vendas normais são vinculadas à entrega confirmada e devem ser corrigidas pela entrega de origem.
- Para produtos controlados por estoque, o retorno físico ou a confirmação de baixa registrada por engano é obrigatório.
- Vendas avulsas com produto sem estoque não exigem retorno físico, pois não houve baixa de estoque.
- Pagamentos/recebimentos ativos vinculados bloqueiam o estorno.
- Entregas canceladas sem venda ativa podem ser removidas logicamente.

### Auditoria

Toda operação exige motivo e cria registro em `record_voids`/`audit_logs`, conforme o tipo. Os registros originais e relacionamentos são preservados. Não há exclusão física em cascata.

## Migração 012

- `products.tracks_inventory`: identifica produtos com/sem controle de estoque.
- `customer_orders.origin`, `deliveries.origin`, `sales.origin`: distinguem fluxo operacional de venda avulsa.
- `delivery_items.cost_is_known` e `sale_items.cost_is_known`: identificam custo informado ou pendente.
- `sale_items.description`: guarda descrição livre de itens genéricos.
- Cadastro inicial de `Diversos` sem estoque e sem fornecedor, com preço padrão de R$ 62,20/kg.

Todas as alterações são aditivas; não apagam clientes, produtos, pedidos, compras, vendas, pagamentos ou estoque existentes.

## Critérios de aceite

- [x] `Diversos` é criado sem controle de estoque e sem fornecedor.
- [x] O preço inicial de venda por kg é R$ 62,20 e pode ser alterado.
- [x] Venda histórica permite data anterior à data de cadastro.
- [x] Venda avulsa cria conta a receber e entra no faturamento.
- [x] Venda avulsa não gera compra, entrada, saída ou reserva de estoque.
- [x] Custo informado permite calcular custo e lucro bruto.
- [x] Custo em branco não é tratado como custo zero para lucratividade.
- [x] Custo pendente pode ser completado depois.
- [x] Venda avulsa pode ser estornada sem confirmação de retorno ao estoque.
- [x] Recebimento real bloqueia estorno da venda.
- [x] Compras e entregas canceladas aparecem na correção de registros.
- [x] Compras/entregas canceladas podem ser removidas logicamente quando não houver dependências.
- [x] Histórico e auditoria permanecem preservados.
- [x] Desativação do controle de estoque é bloqueada para produtos com histórico.

## Testes automatizados

`tests/stage93.test.js` cobre a migração, venda histórica com custo conhecido, custo desconhecido e posterior correção, ausência de movimentação de estoque, estorno de venda avulsa, remoção de compra cancelada, remoção de entrega cancelada, bloqueio de compras/pedidos com Diversos e proteção do histórico de produtos controlados.
