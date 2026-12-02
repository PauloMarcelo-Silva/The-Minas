# Processos operacionais

## 1. Pedido do cliente até entrega

```mermaid
flowchart TD
 A[Cliente solicita produtos] --> B[Registrar pedido]
 B --> C{Pedido confirmado?}
 C -- Não --> D[Manter em rascunho]
 C -- Sim --> E[Reservar estoque disponível]
 E --> F{Estoque atende tudo?}
 F -- Sim --> G[Preparar entrega]
 F -- Não --> H[Marcar saldo para reposição]
 H --> I[Planejar compra]
 I --> J[Receber mercadoria]
 J --> K[Atualizar estoque e reservas]
 K --> G
 G --> L[Confirmar entrega]
 L --> M[Gerar venda da entrega]
 M --> N[Gerar conta a receber]
 N --> O[Registrar pagamentos]
```

## 2. Consolidação e compra

```mermaid
flowchart TD
 A[Pedidos confirmados elegíveis] --> B[Somar demanda por produto]
 B --> C[Calcular estoque adicional]
 C --> D[Consultar estoque disponível]
 D --> E[Consultar compras pendentes]
 E --> F[Calcular sugestão de compra]
 F --> G[Revisão pelo proprietário]
 G --> H{Aprovada?}
 H -- Não --> I[Revisar quantidades]
 I --> G
 H -- Sim --> J[Gerar registro de compra]
 J --> K[Enviar pedido no site ou documento]
```

Fórmula de referência, em unidade compatível:

`quantidade_sugerida = max(0, demanda_confirmada_nao_reservada + estoque_adicional - estoque_disponivel - compras_pendentes_nao_recebidas)`

Compras pendentes devem ser consideradas apenas na parcela ainda não recebida e não cancelada. Quantidades já recebidas não podem ser descontadas novamente.

## 3. Compra e recebimento

- Buba e Vila: o proprietário finaliza a compra no site externo e registra os dados no ERP.
- Vereda da Serra: o proprietário monta o pedido no ERP e exporta PDF/PNG para compartilhar.
- A compra pode ter vários recebimentos.
- Cada recebimento registra quantidade efetivamente conferida, peso individual ou agregado, custo, frete e divergências.
- Somente o recebimento confirmado cria entrada de estoque.
- A obrigação financeira é registrada conforme a condição acordada com o fornecedor, vinculada à compra.

## 4. Controle de estoque

O saldo físico deriva do livro de movimentações e dos registros de peças/lotes. Reserva é compromisso de disponibilidade, não saída física.

`disponivel = saldo_fisico - reservas_ativas`

A fórmula é aplicada separadamente às unidades relevantes, respeitando conversões válidas do produto.

## 5. Entrega e faturamento

- Um pedido pode originar várias entregas.
- Uma entrega pode conter vários itens.
- Ao confirmar uma entrega, o sistema gera uma venda referente somente às quantidades efetivamente entregues.
- Cada venda registra preço e custo históricos.
- O pedido permanece parcialmente atendido enquanto houver saldo a entregar.
- A baixa de estoque, a venda e a conta a receber devem ocorrer em uma única transação.

## 6. Recebimento de cliente

Um lançamento de pagamento pode liquidar parte de uma venda ou ser distribuído entre várias contas a receber. A distribuição é registrada em tabela de alocação. O total alocado não pode ultrapassar o valor recebido nem o saldo das obrigações, salvo tratamento explícito de crédito/adiantamento aprovado.

## 7. Viagem

Uma viagem agrupa despesas e entregas relacionadas. O custo da viagem pode ser distribuído entre clientes por método escolhido. O custo alocado deve totalizar exatamente o custo elegível da viagem, respeitando arredondamento em centavos e ajuste residual documentado.


## 8. Gerenciamento de produtos por fornecedor

1. O proprietário acessa a aba de um fornecedor (Buba, Vila, Vereda da Serra ou outro cadastrado).
2. O sistema lista os produtos com vínculo ativo para aquele fornecedor.
3. Para adicionar, o proprietário seleciona um produto global existente ou cadastra um novo produto e cria o vínculo com o fornecedor.
4. Os dados específicos do vínculo (por exemplo, código ou nome utilizado pelo fornecedor) podem ser editados sem alterar o cadastro global do produto.
5. Para remover da lista, o proprietário desativa o vínculo fornecedor-produto.
6. O produto permanece no cadastro geral e em todos os documentos históricos; vínculos com outros fornecedores não são alterados.
7. Um vínculo desativado pode ser reativado, preservando sua identidade e histórico.

A aba do fornecedor gerencia produtos individualmente. Não oferece operações de criação ou remoção de categorias.
