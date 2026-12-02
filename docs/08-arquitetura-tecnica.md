# Arquitetura técnica

## 1. Arquitetura implementada na Etapa 2

Requisito de runtime: Node.js 24.15.0 ou superior da linha 24.x. O módulo `node:sqlite` está disponível no runtime; na versão 24.15, a documentação oficial o classifica como Release Candidate.

- Frontend: HTML5, CSS3 e JavaScript puro.
- Backend: Node.js e Express.
- API: REST, JSON e validação no servidor.
- Persistência: SQLite em arquivo local (`database/de-minas.sqlite`), por meio do módulo integrado `node:sqlite` (`DatabaseSync`), sem driver SQLite externo.
- Migrações: scripts SQL versionados em `backend/database/migrations/`.
- Planilhas: ExcelJS.
- Gráficos: Chart.js.
- Documentos: geração de PDF e PNG a partir de modelos consistentes.
- Testes: Node.js Test Runner (`node:test`).

## 2. Execução local

- Endereço padrão: `http://localhost:3000`.
- Desenvolvimento: `npm run dev`.
- Inicialização: `npm install` uma vez após obter/atualizar dependências.
- O servidor deve escutar em loopback por padrão, sem exposição à rede externa.

## 3. Estrutura implementada e planejada para evolução

```text
de-minas-erp/
├── backend/
│   ├── config/
│   ├── controllers/
│   ├── database/
│   │   └── migrations/
│   ├── repositories/
│   ├── routes/
│   └── services/
├── database/
├── public/
│   ├── css/
│   ├── js/
│   └── index.html
├── scripts/
├── storage/
│   ├── attachments/
│   └── backups/
├── tests/
├── docs/
├── package.json
└── server.js
```

Na Etapa 2, a separação de backend, rotas, controllers, serviços, repositórios e migrações foi introduzida. A interface permanece em `public/`.

## 4. API disponível na Etapa 2

- `GET /api/health`: verifica servidor, conexão SQLite, `quick_check`, chaves estrangeiras e migrações aplicadas.
- `GET /api/dashboard/summary`: consulta contagens reais de clientes, fornecedores e produtos ativos; indicadores comerciais permanecem `null` até a implementação dos módulos correspondentes.
- Rotas desconhecidas em `/api` retornam JSON 404.

## 5. Persistência implementada

SQLite é criado em `database/de-minas.sqlite`, fora da pasta pública. O acesso é feito pelo módulo nativo `node:sqlite` do Node.js 24.15 ou superior. Um adaptador interno implementa a interface de conveniência usada pelo projeto, incluindo `pragma` e transações. As migrações são versionadas, registradas com checksum SHA-256 em `schema_migrations` e não podem ser alteradas depois de aplicadas. Chaves estrangeiras são habilitadas; o banco em arquivo utiliza WAL, `busy_timeout` e `synchronous = NORMAL`. O script `npm run db:check` executa `quick_check` e `foreign_key_check`.

O schema inicial cria as tabelas previstas para a evolução dos módulos, mas elas permanecem vazias. Não existem ainda endpoints CRUD nem operações comerciais. `localStorage` não é usado como banco de dados.

## 6. Segurança e operação

- Escutar em `127.0.0.1` por padrão.
- Não disponibilizar diretório do banco ou anexos como arquivos estáticos públicos.
- Validar entradas no servidor.
- Parametrizar comandos SQL.
- Implementar autenticação local antes de liberar operações com dados reais de clientes/financeiros (etapa própria).
- Proteger rotas e operações administrativas.
- Registrar eventos críticos em auditoria.
- Backup consistente usando API/rotina apropriada do SQLite.

## 7. Verificações e testes

- `npm test`: testes automatizados do schema, integridade, catálogo por fornecedor, rollback transacional e persistência em arquivo.
- `npm run db:check`: diagnóstico do banco local.
- O processo escuta em `127.0.0.1` por padrão.
