# Plano de teste funcional — Etapa 6

Esta etapa inclui o refinamento dos pedidos dos clientes para texto/PDF/PNG e as operações de estoque. Os testes das Etapas 3–5 já foram executados; apenas faça testes de regressão básicos.

## Documentos dos pedidos

- [ ] Abrir Pedidos e confirmar que há botões Copiar texto, PDF e PNG em cada pedido.
- [ ] Copiar texto de um pedido existente; colar no WhatsApp. Conferir cliente, data, itens e preços.
- [ ] Gerar PDF, abrir o arquivo, verificar caracteres acentuados, paginação e total.
- [ ] Gerar PNG, abrir a imagem, conferir logo, textos, produtos e total.
- [ ] Testar pedido em kg com peso padrão; conferir a estimativa de peças.
- [ ] Testar pedido com preço incompleto; conferir advertência no documento.
- [ ] Verificar se pedidos antigos são exportados sem necessidade de recriá-los.

## Estoque e recebimentos

- [ ] Conferir se produtos cadastrados aparecem no Estoque com unidades separadas.
- [ ] Registrar saldo inicial de 10 peças a R$ 20 cada; confirmar R$ 200 no saldo.
- [ ] Realizar ajuste de entrada de 10 peças a R$ 30; confirmar custo médio de R$ 25/peça.
- [ ] Registrar perda de 4 peças; verificar saldo de 16 e valor de R$ 400.
- [ ] Tentar retirar mais que o saldo; operação deve ser recusada.
- [ ] Criar compra e receber parcialmente; conferir aumento do saldo no Estoque.
- [ ] Completar recebimento; conferir entradas únicas e custo incluindo frete.
- [ ] Confirmar um pedido; conferir que há reserva sem saída física.
- [ ] Cancelar pedido de teste; conferir liberação da reserva.
- [ ] Conferir consolidação com estoque e compras pendentes após recebimento parcial.
- [ ] Conferir indicadores de estoque e alertas de mínimo no Dashboard.
- [ ] Escolher pesagem individual, registrar pesos `0.480;0.520` para 1 kg, conferir Pesagens.
- [ ] Tentar soma de pesos individuais divergente; operação deve ser bloqueada.
- [ ] Reabrir o sistema; estoque e históricos devem permanecer idênticos.
- [ ] Rodar `npm run db:check`, observar 6 migrações, integridade ok e FK ok.

## Critérios de aceitação

- A migração não exclui clientes, produtos, fornecedores, pedidos ou compras da Etapa 5.
- Cada recebimento gera entrada uma única vez; não há dupla contabilização de peças e kg.
- Nenhuma saída pode gerar saldo negativo.
- Todos os movimentos manuais exigem justificativa.
- A migração é idempotente e o banco antigo permanece em sua pasta original.
- A baixa por entrega não é executada na Etapa 6; esta operação depende da Etapa 7.
