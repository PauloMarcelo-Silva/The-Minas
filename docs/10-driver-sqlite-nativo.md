# Driver SQLite nativo do Node.js

## Motivo da alteração

A versão anterior utilizava `better-sqlite3`, que pode exigir binário pré-compilado ou ferramentas C/C++ no Windows. No computador de desenvolvimento foi observado o erro `No prebuilt binaries found` seguido de falha na detecção do Visual Studio Build Tools.

## Solução adotada

A Etapa 2 foi adaptada para utilizar `DatabaseSync` do módulo integrado `node:sqlite`, disponível no Node.js 24.15.0 utilizado no ambiente do projeto. Isso elimina a dependência npm `better-sqlite3` e a etapa de compilação nativa durante `npm install`.

## Compatibilidade e API

O restante da aplicação utiliza um adaptador interno em `backend/database/index.js`, que expõe `prepare`, `exec`, `pragma`, `transaction`, `close` e o indicador `open`. As transações usam `BEGIN IMMEDIATE`, `COMMIT`, `ROLLBACK` e savepoints para operações aninhadas.

## Persistência

O banco continua sendo um arquivo SQLite em `database/de-minas.sqlite`. As migrações existentes permanecem em SQL e são aplicadas com checksum. O arquivo persiste após reiniciar o servidor.

## Requisitos

- Node.js 24.15.0 ou superior.
- npm.
- Não requer extensão PostgreSQL no VS Code.
- Não requer servidor PostgreSQL.
- Não requer Visual Studio Build Tools ou compilador C/C++.

## Estado de validação

Os testes do banco foram executados com o módulo `node:sqlite`: inicialização das três migrações, integridade, chaves estrangeiras, catálogo de produtos por fornecedor, rollback de transação e persistência após fechar/reabrir arquivo. O teste HTTP completo depende da instalação de `express` e não foi executado neste ambiente porque a instalação de dependências expirou por timeout de rede.

Na documentação oficial do Node.js 24.15.0, `node:sqlite` está classificado como Release Candidate. Por isso, a integração deve continuar coberta por testes ao longo das próximas etapas.
