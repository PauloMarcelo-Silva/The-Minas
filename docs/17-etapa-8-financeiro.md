# Etapa 8 — Financeiro, despesas e viagens

## Objetivo

Conectar o faturamento por entrega confirmado na Etapa 7 às contas a receber, controlar obrigações com fornecedores, registrar despesas operacionais, administrar viagens de entrega e separar fluxo de caixa de resultado econômico.

## Regras de negócio

### Contas a receber

1. Cada venda ativa mantém uma conta a receber vinculada à venda e ao cliente.
2. Cada recebimento é um registro independente em `payments`.
3. O recebimento é alocado em `payment_allocations`; o valor alocado não pode superar o saldo da conta.
4. Um pagamento pode ser dividido entre contas do mesmo cliente; uma mesma conta não pode aparecer duas vezes no mesmo lançamento.
5. Saldo = valor total da conta menos a soma das alocações.
6. Status calculado: `paid` quando saldo zero; `partial` quando há pagamento e saldo; `overdue` quando há saldo e vencimento anterior à data atual; caso contrário `open`.
7. Alterar vencimento não altera valor da venda nem pagamentos existentes.
8. Cada recebimento cria exatamente uma entrada em `cash_transactions`.

### Contas a pagar

1. A obrigação é criada a partir de uma compra, mas exige confirmação do valor e do primeiro vencimento real.
2. O valor pode ser ajustado em relação ao total estimado da compra, para refletir a cobrança efetiva.
3. O parcelamento é dividido em centavos; eventual resto é incorporado à última parcela.
4. Cada pagamento é um registro independente em `supplier_payments` e é alocado a uma ou mais parcelas.
5. Não é permitido pagar acima do saldo da parcela, alocar a mesma parcela duas vezes no mesmo lançamento ou associar parcelas de fornecedores diferentes no mesmo pagamento.
6. Cada pagamento de fornecedor cria exatamente uma saída em `cash_transactions`.
7. A quitação de fornecedor não gera nova despesa econômica: a compra é aquisição de estoque; o custo será reconhecido na venda.

### Despesas

1. Uma despesa guarda data de ocorrência, competência opcional, vencimento opcional, categoria e valor.
2. Despesa pendente entra no resultado econômico por competência, mas não no fluxo de caixa.
3. Ao pagar uma despesa pendente, o status muda para `paid` e é criada uma saída única em caixa.
4. Despesa paga não pode ser cancelada diretamente; estorno exige processo próprio futuro.
5. Categorias são desativadas logicamente; históricos permanecem.

### Viagens

1. Viagem pode vincular clientes e entregas confirmadas.
2. Uma entrega só pode ser vinculada a uma viagem.
3. Despesa vinculada à viagem permanece uma despesa única; o rateio é apenas atribuição analítica por cliente.
4. Métodos: `manual`, `equal`, `by_weight`, `by_sales_value`.
5. Rateio manual deve totalizar exatamente o valor da despesa e cobrir todos os clientes da viagem.
6. Rateio igual distribui o valor em centavos e atribui eventual resto ao último cliente.
7. Rateio por peso usa kg real; para venda em peças, usa peso padrão do produto. Sem base de peso, bloqueia.
8. Rateio por valor utiliza o valor líquido dos itens vendidos em entregas confirmadas vinculadas à viagem.
9. Rateio já gravado não é sobrescrito; a distribuição fica registrada em `trip_cost_allocation_audit`.

### Fluxo de caixa e resultado

- `cash_transactions` é a fonte do fluxo de caixa efetivo.
- Entradas: recebimentos de clientes.
- Saídas: pagamentos a fornecedores e despesas efetivamente pagas.
- Contas a pagar/receber em aberto não alteram o caixa.
- Receita econômica é venda ativa por `sold_at`.
- Custo da mercadoria vendida é soma dos `sale_items.cost_snapshot_cents`.
- Despesas econômicas usam `competence_date`; se ausente, `incurred_on`.
- Compras de estoque não são despesa operacional.
- Rateios de viagem não duplicam a despesa total; servem para atribuição por cliente.

## Migração 008

- Adiciona `expenses.due_date`.
- Cria `trip_deliveries` para associar entregas confirmadas a viagens sem duplicar vínculo.
- Cria `trip_cost_allocation_audit` para preservar o histórico das distribuições.
- Insere formas de pagamento e categorias padrão somente quando ainda não existem.
- Não remove nem reescreve registros das migrações 001 a 007.

## Testes automatizados

- Pagamentos parciais em duas datas, status e saldo, excesso de pagamento bloqueado e entradas de caixa.
- Conta a pagar com duas parcelas, pagamento parcial e saída de caixa.
- Despesa pendente sem saída de caixa, pagamento posterior e bloqueio de pagamento duplicado.
- Viagem com entrega, cliente, despesa e rateio; bloqueio de rateio duplicado.
- Resultado econômico separando receita, custo de mercadoria, despesas e fluxo de caixa.
- API de resumo, recebimentos, formas de pagamento e caixa.
