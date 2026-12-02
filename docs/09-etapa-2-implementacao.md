# Etapa 2 — Estrutura executável, API-base e SQLite

## Objetivo

Transformar a prévia visual da Etapa 1 em uma aplicação local com backend Express, persistência SQLite, migrações versionadas, API técnica e dashboard conectado. Os módulos comerciais continuam sem operações CRUD nesta etapa.

## Entregas implementadas

- Express organizado em aplicação, rotas, controllers, services e repositories.
- SQLite em arquivo local `database/de-minas.sqlite`, fora da pasta pública.
- Módulo integrado `node:sqlite` (`DatabaseSync`), sem dependência nativa instalada pelo npm.
- Migrações SQL versionadas, com checksum SHA-256 e execução automática na inicialização; alterações em migrações já aplicadas são bloqueadas.
- `PRAGMA foreign_keys = ON`, `busy_timeout`, `synchronous = NORMAL` e WAL para arquivo persistente.
- API `GET /api/health` com verificação de integridade e chaves estrangeiras.
- API `GET /api/dashboard/summary` com contagens reais de cadastros e indicadores ainda indisponíveis explicitamente como `null`.
- Dashboard consulta as APIs e apresenta o estado da conexão com SQLite.
- Script `npm run db:check` para diagnóstico local.
- Testes automatizados de inicialização, integridade, vínculo produto-fornecedor, rollback de transações, persistência em arquivo e resumo vazio do dashboard.

## Migrações do banco

| Migração | Conteúdo |
|---|---|
| `001_core_and_catalog.sql` | Configurações, auditoria, clientes, fornecedores, categorias, produtos, vínculo produto-fornecedor, preços, formas de pagamento, categorias de despesas e tarifas de frete |
| `002_orders_purchases_stock.sql` | Pedidos, itens, compras, recebimentos, lotes, peças, movimentações, reservas e rateios de frete |
| `003_sales_finance_admin.sql` | Entregas, vendas, contas a receber/pagar, pagamentos, despesas, viagens, caixa, anexos, backups e importação |

As tabelas são criadas vazias. Não há carga de clientes, fornecedores, produtos ou valores fictícios. O schema cria 47 tabelas (incluindo `schema_migrations`) e prepara a persistência futura, mas não disponibiliza ainda operações comerciais.

## Endpoints disponíveis

### `GET /api/health`

Retorna estado do servidor, conexão SQLite, versão do sistema, migrações aplicadas, `quick_check` e verificação de chaves estrangeiras.

### `GET /api/dashboard/summary`

Retorna contagens efetivamente consultadas no banco para clientes, fornecedores e produtos ativos. Indicadores financeiros e de estoque permanecem `null` até que os módulos correspondentes sejam implementados; a interface os mantém como `—`.

## Estrutura principal

```text
backend/
  app.js
  config/env.js
  controllers/
  database/
    index.js
    migrate.js
    migrations/
  repositories/
  routes/
  services/
database/
public/
scripts/
storage/
tests/
docs/
server.js
```

## Instalação e execução

Requisitos: Node.js 24.15.0 ou superior da linha 24.x.

```bash
npm install
npm run dev
```

A aplicação ficará disponível em `http://localhost:3000`.

Diagnóstico e testes:

```bash
npm run db:check
npm test
```

## Limites desta etapa

- Não há cadastro funcional de clientes, fornecedores ou produtos.
- Não há criação/edição de pedidos ou compras.
- Não há movimentação de estoque, reserva, entrega ou faturamento.
- Não há pagamentos, despesas ou cálculos de lucratividade operacionais.
- Não há importação do CSV/XLSX.
- Não há backup/restauração automatizados ainda.
- Não há autenticação de produção; a aplicação escuta somente em `127.0.0.1` por padrão.

## Critérios de aceite

- O servidor inicia em loopback na porta 3000.
- O banco é criado automaticamente se não existir.
- Migrações são aplicadas uma única vez e ficam registradas em `schema_migrations`.
- Reiniciar o servidor preserva o arquivo SQLite.
- `GET /api/health` informa integridade do banco.
- `GET /api/dashboard/summary` responde com dados do banco sem inventar indicadores comerciais.
- O frontend identifica conexão ou falha de conexão.
- `npm test` verifica migrações, integridade e restrição de vínculo produto-fornecedor.
