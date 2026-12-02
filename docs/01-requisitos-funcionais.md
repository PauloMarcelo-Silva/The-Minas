# Requisitos funcionais e não funcionais

## 1. Contexto

A De Minas comercializa queijos e derivados de fornecedores de Minas Gerais. O ERP deverá integrar a demanda dos clientes, consolidação, compras, recebimentos, estoque, entregas, vendas e financeiro, substituindo gradualmente controles em planilhas.

Fornecedores iniciais: Buba, Vila e Vereda da Serra. Buba e Vila serão registrados manualmente após o pedido realizado nos respectivos sites. O pedido da Vereda da Serra será montado no ERP e exportado em PDF e PNG para compartilhamento.

## 2. Requisitos funcionais

### RF-01 — Clientes

Adicionar/cadastrar, consultar, editar, desativar/remover da lista ativa e reativar clientes. Armazenar nome, telefone, WhatsApp, endereço, cidade, estado, observações e situação cadastral. A desativação impede a seleção em novos pedidos, mas preserva pedidos, vendas, pagamentos e todo o histórico comercial e financeiro.

### RF-02 — Produtos

Cadastrar código, nome, categoria, fornecedores relacionados, unidade de compra, unidade de estoque, unidade de venda, peso, base de custo, custo de aquisição, custo de frete, preço padrão, estoque mínimo e situação. Permitir produto vendido por peça, kg ou ambos.

### RF-03 — Preços

Manter preço padrão, preço diferenciado por cliente e preço excepcional por venda. Registrar histórico de vigência. Alterações atuais não modificam vendas anteriores.

### RF-04 — Pedidos de clientes

Registrar pedidos com cliente, data, itens, quantidades, unidade, observações e status. Permitir vários pedidos por cliente e consulta histórica.

### RF-05 — Consolidação

Somar automaticamente itens de pedidos elegíveis por produto e unidade compatível. Permitir estoque adicional fixo ou percentual por produto. Considerar estoque disponível e compras pendentes não recebidas. Exigir validação do proprietário antes de transformar sugestão em compra.

### RF-06 — Fornecedores

Cadastrar, editar, desativar e consultar fornecedores. Não excluir definitivamente fornecedores com histórico. Cada fornecedor terá uma aba de catálogo com os produtos vinculados a ele.

### RF-06A — Produtos por fornecedor

Na aba de cada fornecedor, permitir adicionar produtos individualmente, vincular um produto já cadastrado ou iniciar o cadastro de um novo produto e vinculá-lo ao fornecedor, editar os dados específicos da relação, desativar/remover da lista ativa e reativar a relação. Um produto poderá estar relacionado a vários fornecedores, com situação independente em cada relação. A remoção deverá desativar somente o vínculo fornecedor-produto, preservando o produto global, compras, vendas, custos e movimentações históricas. A aba do fornecedor não terá gerenciamento de categorias; categorias são uma classificação geral do cadastro de produtos.

### RF-07 — Compras Buba e Vila

Registrar manualmente fornecedor, data, referência externa, itens, quantidades, preços, frete, total, previsão de recebimento, status, anexos e condições de pagamento.

### RF-08 — Pedido Vereda da Serra

Montar pedido por produto e quantidade. Calcular total de peças e peso quando informado. Gerar PDF e PNG a partir de um mesmo modelo documental.

### RF-09 — Recebimento

Permitir recebimentos parciais ou totais vinculados à compra. Conferir quantidade, peso, custo e frete efetivo. Apenas quantidades recebidas entram no estoque.

### RF-10 — Estoque

Registrar estoque inicial, entradas, saídas, devoluções, perdas, danos, ajustes e reservas. Controlar peças e peso. Manter histórico imutável de movimentações, com estornos identificados para correções.

### RF-11 — Custo médio

Calcular custo médio ponderado por produto na unidade de avaliação configurada. Incorporar frete de entrada e custos diretamente atribuíveis. Preservar custo aplicado em cada venda.

### RF-12 — Frete de aquisição

Manter tarifa histórica por kg. Calcular frete estimado, registrar valor efetivo e distribuir por produto proporcionalmente ao peso, com possibilidade de ajuste justificado.

### RF-13 — Reserva

Ao confirmar pedido, reservar automaticamente o estoque disponível. Manter saldo não atendido como pendência de reposição. Reserva não reduz estoque físico.

### RF-14 — Entregas e vendas

Permitir entregas integrais ou parciais. Cada entrega confirmada gera uma venda independente, vinculada ao pedido. Registrar peso efetivo, quantidade, preço, desconto e forma de pagamento.

### RF-15 — Contas a receber

Cada venda gera obrigação a receber. Aceitar pagamentos parciais ou integrais em lançamentos independentes. Permitir um pagamento ser alocado a uma ou mais vendas, mantendo trilha de alocação.

### RF-16 — Contas a pagar

Registrar obrigações com fornecedores, vencimentos e condições a prazo. Permitir pagamentos parciais, quitação, parcelas e alocação dos pagamentos às obrigações.

### RF-17 — Despesas e viagens

Registrar despesas por categoria. Registrar viagens, clientes atendidos, vendas relacionadas e gastos. Ratear custos manualmente, igualmente, por peso ou por valor das vendas.

### RF-18 — Financeiro

Apresentar fluxo de caixa por entradas e saídas efetivas e resultado econômico por competência operacional, sem tratar compra de estoque como despesa integral no ato da aquisição.

### RF-19 — Relatórios

Filtrar por dia, mês, ano e período personalizado. Consultar vendas, compras, despesas, recebimentos, estoque, resultado por produto, cliente e período.

### RF-20 — Backup e auditoria

Permitir backup manual e automático configurável, histórico, verificação de integridade e restauração controlada. Registrar operações críticas.

### RF-21 — Importação

Importar CSV/XLSX por fluxo de pré-visualização, mapeamento, validação, duplicidade e confirmação. Preservar originais e registrar lote de importação.

## 3. Requisitos não funcionais

- RNF-01: funcionamento local sem internet após instalação das dependências.
- RNF-02: interface em HTML, CSS e JavaScript puro.
- RNF-03: backend Node.js com Express e API REST.
- RNF-04: SQLite como banco persistente em arquivo local.
- RNF-05: não utilizar `localStorage` como banco principal.
- RNF-06: operações compostas devem usar transações de banco.
- RNF-07: valores monetários transacionais devem ter representação exata em centavos inteiros.
- RNF-08: pesos devem ser armazenados em gramas inteiras.
- RNF-09: histórico comercial, financeiro e de estoque não pode ser apagado por edição cadastral.
- RNF-10: testes automatizados para regras críticas.
- RNF-11: backups devem ser verificáveis e restauráveis.
- RNF-12: arquivos anexos devem ficar em armazenamento local controlado.
- RNF-13: interface responsiva para desktop e telas menores.

## 4. Perfis e acesso

A primeira implantação será local e orientada ao proprietário. Autenticação e permissões detalhadas serão especificadas na Etapa 2, antes de persistir dados reais. Não expor o servidor à rede externa por padrão.
