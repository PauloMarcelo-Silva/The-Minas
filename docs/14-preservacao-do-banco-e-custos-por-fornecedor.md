# Preservação do banco e catálogo por fornecedor — versão 0.4.0

## Preservação do SQLite

- O pacote de atualização não inclui `database/de-minas.sqlite`.
- A migração 005 acrescenta colunas e uma tabela sem apagar registros existentes.
- Antes de iniciar a nova versão, executar `npm run db:backup`.
- O backup usa `VACUUM INTO` para produzir um snapshot consistente, mesmo quando o banco utiliza WAL, e verifica a integridade do arquivo gerado.
- Se o banco de origem falhar no `integrity_check`, o backup interrompe a operação. Não iniciar a atualização até diagnosticar o banco.

## Custo e código específicos por fornecedor

A tabela `product_suppliers` passa a armazenar:

- `supplier_product_code`: código usado pelo fornecedor.
- `supplier_product_name`: nome usado pelo fornecedor.
- `supplier_cost_cents`: custo informado por esse fornecedor.
- `supplier_cost_unit`: unidade do custo (`piece` ou `kg`).
- `is_preferred`: fornecedor preferencial do produto.

O custo global do produto não é sobrescrito. Um mesmo produto pode possuir custos e códigos diferentes em cada fornecedor.

Alterações de custo são registradas em `price_history` com `entity_type='product_supplier'`. Inclusões, edições, desativações e reativações de vínculos são registradas em `audit_logs`.

## Estoque mínimo opcional

Os campos `minimum_stock_pieces` e `minimum_stock_grams` continuam armazenados como inteiros não negativos. Valor `0` representa ausência de limite configurado. A interface apresenta os campos vazios quando o valor é zero e não preenche limites fictícios.
