# Etapa 3 — Cadastros funcionais

## Objetivo

Implementar os cadastros persistentes de clientes, fornecedores e produtos, além do catálogo individual de produtos por fornecedor. Todas as operações são realizadas pela API REST e gravadas no SQLite.

## Funcionalidades disponíveis

### Clientes

- Listagem com pesquisa por nome, telefone, WhatsApp e cidade.
- Filtros de ativos, inativos e todos.
- Inclusão e edição de dados cadastrais.
- Desativação e reativação lógica.
- Histórico de operações cadastrais.
- Não existe exclusão física de clientes.

Campos: nome (obrigatório), telefone, WhatsApp, endereço, cidade, UF e observações.

### Fornecedores

- Listagem com pesquisa por nome, contato e cidade.
- Filtros de situação.
- Inclusão e edição dos dados do fornecedor.
- Desativação e reativação lógica.
- Contagem de produtos vinculados ativos.
- Histórico de operações cadastrais.
- Não existe exclusão física de fornecedores.

A migração 004 pré-cadastra os três fornecedores informados no planejamento: Buba, Vila e Vereda da Serra. Apenas os nomes e observações de origem são incluídos; contatos e endereços não são presumidos.

### Produtos

- Listagem com pesquisa por nome e código.
- Inclusão, edição, desativação e reativação.
- Código opcional e único quando informado.
- Unidades de compra, estoque e venda.
- Modalidade de venda: peça, kg ou ambas.
- Base de custo: peça ou kg.
- Peso padrão por peça, em gramas no banco.
- Custo padrão e preços padrão por peça e por kg.
- Estoques mínimos por peças e por gramas.
- Observações.
- Histórico de preço e alterações cadastrais.

Valores monetários são persistidos em centavos inteiros; pesos em gramas inteiras. Os preços por peça e por kg são mantidos separadamente na tabela `product_prices`, com vigência.

### Catálogo por fornecedor

- Acesso ao catálogo individual de cada fornecedor.
- Vincular produto já cadastrado.
- Criar um produto novo e vinculá-lo ao fornecedor na mesma transação.
- Guardar código e nome usados pelo fornecedor.
- Marcar o fornecedor preferencial para o produto.
- Remover (desativar) ou reativar um vínculo.
- Impedir vínculo duplicado ativo.
- Preservar o cadastro global do produto ao remover um vínculo.
- Um produto pode estar relacionado a vários fornecedores.
- Ao marcar um fornecedor como preferencial, os demais vínculos daquele produto deixam de ser preferenciais.

## Regras de integridade

1. Clientes, fornecedores, produtos e vínculos não são apagados fisicamente pela interface.
2. Desativação lógica preserva IDs e referências históricas.
3. Um fornecedor desativado não recebe novos vínculos de produtos.
4. Um produto desativado não pode ser vinculado a um fornecedor.
5. Produto já vinculado ao fornecedor não pode ser duplicado.
6. O vínculo produto-fornecedor pode ser desativado sem desativar o produto global.
7. Código de produto, quando preenchido, deve ser único.
8. UF deve possuir duas letras.
9. Preços e custos são opcionais; não é obrigatório preencher todos os dados na criação.
10. Alterações de preço geram uma nova versão em `product_prices`, inclusive quando ocorrem no mesmo dia, e uma trilha em `price_history` com valor anterior, novo valor, motivo e instante da alteração.
11. Cada criação, edição, desativação e reativação gera registro em `audit_logs`.
12. Operações que envolvem múltiplas gravações utilizam transação SQLite.

## API REST

### Clientes

- `GET /api/customers?status=active|inactive|all&q=...`
- `POST /api/customers`
- `GET /api/customers/:id`
- `PUT /api/customers/:id`
- `PATCH /api/customers/:id/status` com `{ "active": true|false }`

### Fornecedores

- `GET /api/suppliers?status=active|inactive|all&q=...`
- `POST /api/suppliers`
- `GET /api/suppliers/:id`
- `PUT /api/suppliers/:id`
- `PATCH /api/suppliers/:id/status`
- `GET /api/suppliers/:id/products?status=active|inactive|all&q=...`
- `POST /api/suppliers/:id/products` com `{ "productId": 1 }` ou `{ "newProduct": { ... } }`
- `PUT /api/suppliers/:id/products/:productId`
- `PATCH /api/suppliers/:id/products/:productId/status`

### Produtos

- `GET /api/products?status=active|inactive|all&q=...`
- `POST /api/products`
- `GET /api/products/:id`
- `PUT /api/products/:id`
- `PATCH /api/products/:id/status`

### Auditoria

- `GET /api/audit/:entityType/:entityId`

Tipos de entidade: `customer`, `supplier`, `product` e `product_supplier`.

## Interface

- Menu Clientes: formulário, pesquisa, filtros, edição, histórico e ativação/desativação.
- Menu Produtos: catálogo global, preços por unidade, custo, modalidade e histórico.
- Menu Fornecedores: cadastros e acesso ao catálogo individual.
- Catálogo do fornecedor: vincular produto existente, criar produto novo e remover/reativar vínculo.

## Fora do escopo da Etapa 3

Pedidos, compras, recebimentos, movimentações de estoque, reservas, vendas, entregas, pagamentos, despesas, viagens, importação do Excel e relatórios comerciais continuam nas etapas previstas. As tabelas estruturais desses módulos já existentes no banco não significam que suas operações estejam liberadas.

## Como validar

Na raiz do projeto:

```bash
npm install
npm test
npm run db:check
npm run dev
```

A interface deve permitir cadastrar clientes, fornecedores e produtos; gerenciar o catálogo por fornecedor; pesquisar; editar; desativar e reativar registros. A API deve responder com JSON e gravar os dados no arquivo `database/de-minas.sqlite`.
