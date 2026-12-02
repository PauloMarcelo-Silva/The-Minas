# De Minas ERP — Etapa 9.3 (v0.9.3)

Sistema local de gestão da De Minas, executado com Node.js, Express e SQLite nativo (`node:sqlite`). A Etapa 9.3 mantém os módulos anteriores, amplia a correção lógica de compras/vendas/entregas e acrescenta o cadastro genérico **Diversos** e o registro de vendas avulsas/históricas sem compra ou movimentação de estoque.

## Requisitos

- Windows 10/11, Linux ou macOS.
- Node.js 24.15.0 ou superior da linha 24.x.
- Visual Studio Code recomendado.
- Não exige PostgreSQL, `better-sqlite3`, Visual Studio Build Tools ou extensão de banco no VS Code.

## Instalação e execução

Na pasta que contém `package.json`:

```powershell
npm install
npm run dev
```

Acesse `http://localhost:3000`. Para encerrar, pressione `Ctrl + C`. Nas próximas execuções, basta `npm run dev`.

## Atualizar da Etapa 9.2 para a Etapa 9.3 sem perder dados

O ZIP contém código, documentação, testes e a migração 012. **Não contém um banco SQLite com os dados da empresa.**

1. Pare o servidor da Etapa 9.2 com `Ctrl + C`.
2. Na pasta da Etapa 9.2, execute:

```powershell
npm run db:check
npm run db:backup
```

3. Prossiga somente se a integridade estiver `ok` e o backup tiver sido concluído.
4. Crie a pasta `de-minas-erp-etapa-9-3` ao lado da Etapa 9.2 e extraia nela o ZIP. O `package.json` deve ficar diretamente nessa pasta.
5. Entre na nova pasta:

```powershell
cd "C:\Users\paulo\UNIPE\Projeto The Minas\de-minas-erp-etapa-9-3"
```

6. **Antes de iniciar o servidor ou executar `db:check` pela primeira vez**, importe o banco da Etapa 9.2:

```powershell
npm run db:import:stage9
```

O importador procura por padrão `../de-minas-erp-etapa-9-2/database/de-minas.sqlite`, usa `VACUUM INTO`, valida integridade e chaves estrangeiras, confere as tabelas comerciais, preserva a origem e se recusa a sobrescrever um banco já existente no destino. Se a pasta da versão anterior tiver outro nome, informe o caminho completo do arquivo antes de executar:

```powershell
$env:DB_STAGE9_PATH = "C:\caminho\da\etapa-9-2\database\de-minas.sqlite"
npm run db:import:stage9
```

7. Instale e valide:

```powershell
npm install
npm run db:check
npm test
npm run dev
```

Acesse `http://localhost:3000`. Banco oficial: `database/de-minas.sqlite`. A migração esperada após a primeira inicialização é **012**, com integridade `ok` e chaves estrangeiras `ok`.

> Se você estiver atualizando a pasta 9.2 diretamente, faça backup e extraia os arquivos de código por cima, preservando `database/de-minas.sqlite`. Nesse cenário, **não execute `db:import:stage9`**, pois o banco já está no destino. A migração 012 será aplicada automaticamente na próxima inicialização ou em `npm run db:check`.

## O que foi implementado na Etapa 9.3

### 1. Correção de compras, vendas e entregas de teste

A tela **Sistema → Correções de registros** agora também apresenta compras e entregas que já estejam canceladas, permitindo removê-las logicamente do histórico operacional com motivo obrigatório.

- Compras canceladas sem pagamentos ou dependências físicas podem ser removidas logicamente.
- Entregas canceladas sem uma venda ativa vinculada podem ser removidas logicamente.
- Vendas normais são vinculadas à entrega confirmada e são corrigidas junto com a entrega de origem, evitando venda órfã.
- Vendas avulsas/históricas também aparecem na lista de correções como uma venda/entrega de origem manual.
- Compras recebidas e entregas confirmadas continuam exigindo validação de dependências e estornos de estoque.
- Recebimentos/pagamentos reais impedem o estorno da venda/compra até que seja corrigido o lançamento financeiro indevido. Não se deve estornar movimentação real de dinheiro.
- A exclusão é lógica: registros originais, itens, vínculos e auditoria permanecem preservados.

### 2. Produto Diversos sem controle de estoque

A migração 012 cria o produto **Diversos** (ou `Diversos (venda avulsa)` se já existir um produto Diversos com histórico que não deve ser alterado), sem vínculo com fornecedor e com `tracks_inventory=0`.

- Preço padrão inicial: **R$ 62,20/kg**, conforme informado pelo proprietário. É um preço de venda padrão editável, não é custo de aquisição.
- Pode ser vendido em kg ou peças. Para peças, informe o preço por peça manualmente se não houver preço cadastrado.
- Não aparece na posição do estoque, não recebe reservas, não entra em compras e não participa da consolidação mensal de reposição.
- O cadastro de produtos também passou a exibir a opção **Controlar estoque deste produto** para outros produtos genéricos. A mudança de um produto com histórico/saldo/vínculo ativo para sem estoque é bloqueada para não ocultar movimentos existentes.
- Produtos sem controle de estoque não podem ser vinculados a compras de fornecedores nem incluídos em compras ou pedidos operacionais comuns.

### 3. Registrar venda avulsa/histórica

Na aba **Vendas faturadas**, use **Registrar venda avulsa/histórica**.

Campos:

- Cliente.
- Data real da venda (pode ser uma data passada, como outubro de 2026).
- Vencimento opcional.
- Produto genérico sem controle de estoque, como Diversos.
- Descrição livre do item (ex.: queijos variados Vereda da Serra).
- Unidade e quantidade em peças ou kg.
- Preço de venda por unidade, sugerindo R$ 62,20/kg para Diversos.
- Custo de aquisição por unidade, opcional.
- Desconto e observações.

O ERP registra a venda, cria a conta a receber e inclui a operação nos relatórios, dashboard, faturamento por cliente e resultado do período. **Não cria compra, entrada no estoque, baixa de estoque ou pedido operacional de fornecedor.** Os vínculos técnicos internos da venda avulsa ficam identificados como `manual_sale` e não aparecem nas listas normais de pedidos e entregas.

#### Como tratar o custo e o lucro

- Se você souber o custo real por kg/peça, informe no lançamento. O ERP calcula o custo total e o lucro bruto.
- Se ainda não souber, deixe em branco. O faturamento será registrado, mas o custo das mercadorias, lucro bruto e resultado líquido do período serão exibidos como pendentes, sem inventar lucro.
- Depois, abra os detalhes da venda e use **Informar / corrigir custo**. Os relatórios serão recalculados.
- O custo deve ser o custo de aquisição correspondente ao produto vendido, incluindo frete de aquisição quando aplicável. Não use o preço de venda de R$ 62,20 como custo.
- Para registrar o dinheiro efetivamente recebido, lance os recebimentos parciais ou integrais no módulo Financeiro, com as datas e formas de pagamento reais.

### 4. Auditoria e compatibilidade

- Nova migração aditiva 012: origem dos pedidos/entregas/vendas, indicador de controle de estoque e identificação de custo conhecido por item.
- Vendas avulsas preservam snapshots de preço, custo, descrição e data.
- Se houver custo desconhecido em uma venda ativa, o ERP informa quantos itens estão pendentes e não apresenta lucro bruto/líquido como se o custo fosse zero.
- A atualização preserva os dados e as datas de previsão de entrega da Etapa 9.2.
- Corrigido o registro de auditoria ao alterar a situação de uma compra (a ação utiliza os valores aceitos pelo banco).

## Testes

```powershell
npm test
npm run db:check
```

A nova suíte `tests/stage93.test.js` valida: produto Diversos sem estoque e preço inicial; venda histórica em outubro sem compra/estoque; faturamento e lucro com custo informado; pendência de lucratividade quando o custo não foi informado e posterior correção; estorno de venda avulsa sem retorno físico ao estoque; remoção lógica de compra cancelada; e remoção lógica de entrega cancelada.

Foram aprovados 73 testes de serviços, banco, controladores e regras de negócio. Os quatro arquivos de testes que carregam a aplicação HTTP (`api.test.js`, `catalog.test.js`, `finance.api.test.js` e `manual-sales.api.test.js`) precisam ser executados no computador após `npm install` instalar o Express; a instalação dessa dependência excedeu o tempo disponível no ambiente de preparação, portanto esses testes HTTP não foram declarados como aprovados aqui.

## Etapa 10 — próxima etapa

- Importação assistida do Excel/CSV, com mapeamento e validação.
- Backup automático configurável e histórico.
- Restauração validada.
- Testes integrados finais, consistência e documentação de operação.
