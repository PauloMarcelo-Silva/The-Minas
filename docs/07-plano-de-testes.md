# Plano de testes e critérios de aceitação

## 1. Estratégia

Os cenários de negócio serão implementados junto aos módulos nas etapas correspondentes. Na Etapa 2, já existem testes automatizados de inicialização/migrações SQLite, integridade referencial, unicidade do vínculo produto-fornecedor, desativação lógica do vínculo e resposta vazia do dashboard. Os testes comerciais permanecem especificados para as etapas futuras.

## 2. Cenários críticos

| ID | Cenário | Resultado esperado |
|---|---|---|
| T-001 | Somar itens iguais de vários pedidos | Consolidar por produto e unidade compatível |
| T-002 | Subtrair estoque disponível e compra pendente | Sugerir quantidade correta, sem dupla subtração |
| T-003 | Confirmar pedido com estoque parcial | Reservar somente o disponível e manter saldo pendente |
| T-004 | Cancelar pedido confirmado | Liberar reservas não consumidas |
| T-005 | Receber parte de uma compra | Entrar somente quantidade recebida no estoque |
| T-006 | Receber por pesagem individual | Criar registro de peça com peso inicial/atual |
| T-007 | Receber por lote | Registrar peças e peso agregado sem inventar pesos individuais |
| T-008 | Vender parte de uma peça | Reduzir gramas e preservar a peça física enquanto houver saldo |
| T-009 | Entregar parcialmente | Baixar somente quantidade/peso efetivamente entregue |
| T-010 | Confirmar entrega | Gerar uma venda para a entrega e conta a receber |
| T-011 | Repetir confirmação da mesma entrega | Impedir venda duplicada (idempotência) |
| T-012 | Registrar pagamentos parciais | Manter cada pagamento e recalcular saldo/status |
| T-013 | Alocar um pagamento em várias vendas | Respeitar total do pagamento e saldo de cada obrigação |
| T-014 | Pagar fornecedor parcialmente | Manter saldo da parcela/obrigação |
| T-015 | Alterar preço atual | Não modificar venda histórica |
| T-016 | Alterar tarifa de frete | Não recalcular compras antigas |
| T-017 | Ratear frete por peso | Soma alocada igual ao frete efetivo em centavos |
| T-018 | Ratear custo de viagem | Soma das parcelas igual ao total elegível |
| T-019 | Cancelar operação confirmada | Criar estorno auditável, sem apagar histórico |
| T-020 | Restaurar backup | Recuperar banco e passar verificação de integridade |
| T-021 | Importar lote com duplicidade | Exibir duplicidade e exigir decisão |
| T-022 | Repetir importação do mesmo lote | Evitar duplicação silenciosa |
| T-023 | Adicionar produto já cadastrado a um fornecedor | Criar vínculo ativo em `product_suppliers` sem duplicar o produto global |
| T-024 | Adicionar produto novo pela aba do fornecedor | Criar produto global e vínculo com o fornecedor na mesma operação lógica |
| T-025 | Remover produto da aba de um fornecedor | Desativar somente o vínculo; preservar produto e histórico |
| T-026 | Produto vinculado a dois fornecedores; desativar em um | Manter o vínculo e a disponibilidade no outro fornecedor |
| T-027 | Reativar vínculo anteriormente desativado | Reativar o vínculo existente sem criar duplicidade |
| T-028 | Tentar criar vínculo fornecedor-produto duplicado | Bloquear duplicidade pela validação e restrição única |
| T-029 | Adicionar novo cliente | Criar cadastro e disponibilizá-lo para novos pedidos |
| T-030 | Desativar cliente com histórico | Remover das seleções de novos pedidos e preservar todo o histórico |
| T-031 | Reativar cliente | Tornar o cadastro novamente disponível sem duplicar o registro |

## 3. Critérios de aceitação transversais

- Operações que alteram mais de uma tabela devem ser atômicas.
- Não pode haver saldo de estoque negativo sem permissão explícita e trilha de auditoria.
- Reservas não podem ultrapassar estoque elegível disponível.
- Soma das alocações de pagamento não pode ultrapassar o valor do pagamento.
- Soma das alocações de custo não pode divergir do total rateado, exceto ajuste residual documentado.
- Toda venda deve apontar para a entrega que a originou.
- Toda entrada de estoque deve apontar para recebimento ou ajuste autorizado.
- Toda baixa deve possuir origem documental.
- A lista de produtos de um fornecedor deve exibir somente vínculos ativos.
- Desativar um vínculo fornecedor-produto não pode excluir nem desativar automaticamente o produto global.

## 4. Testes da prévia visual da Etapa 1

- `npm install` instala as dependências.
- `npm run dev` inicia o servidor em `127.0.0.1:3000`.
- `GET /api/health` retorna status online e modo visual-preview.
- `GET /` entrega a página inicial.
- Menu alterna entre as páginas planejadas.
- Layout adapta-se a viewport móvel.
- Não existem botões de operação comercial simulados.

## 5. Testes automatizados implementados na Etapa 2

Executar `npm test`. Os testes atuais verificam a aplicação das três migrações, integridade do banco, chaves estrangeiras, criação de 47 tabelas (incluindo `schema_migrations`), unicidade do par fornecedor-produto, desativação lógica do vínculo sem desativar o produto global e ausência de indicadores financeiros fictícios no dashboard.
