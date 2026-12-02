# Correção 0.3.1 — Histórico de preços

## Problema corrigido

Quando o preço de um produto era alterado no mesmo dia em que a versão atual havia sido criada, o sistema atualizava a linha existente em `product_prices`. Isso impedia a preservação da versão anterior na lista de vigências.

## Comportamento novo

- Cada alteração de preço cria uma nova versão em `product_prices`, inclusive quando ocorre no mesmo dia.
- A versão anterior é encerrada na data da alteração.
- A nova versão permanece como preço atual.
- `price_history` registra valor anterior, novo valor, motivo e instante da alteração.
- Alterações de custo continuam registradas no histórico.

## Compatibilidade

Não é necessária migração adicional do SQLite. A correção é aplicada na camada de serviço e preserva o banco existente.

## Validação

Foi executado um teste direto com SQLite nativo: quatro versões de preço (duas unidades, cada uma com versão anterior e atual), três eventos de alteração (preço por peça, preço por kg e custo) e conferência dos preços atuais. O teste passou. A suíte completa de API deve ser executada no computador de desenvolvimento com `npm test`.
