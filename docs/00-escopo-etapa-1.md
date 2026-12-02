# De Minas ERP — Etapa 1: escopo fechado

## Objetivo

Concluir a especificação técnica e entregar uma primeira versão visual executável localmente, para que o proprietário possa acompanhar a identidade visual e a navegação do sistema antes da implementação dos módulos de negócio.

## Entregas incluídas

1. Requisitos funcionais e não funcionais.
2. Mapeamento dos processos operacionais.
3. Modelo conceitual e lógico inicial do banco relacional.
4. Dicionário de dados preliminar.
5. Regras de negócio consolidadas.
6. Estratégia de importação do CSV/XLSX.
7. Plano de testes e critérios de aceitação.
8. Arquitetura técnica e estrutura de pastas.
9. Aplicação web visual inicial com Node.js e Express.
10. Navegação visual entre os módulos planejados.
11. Instruções para `npm install` e `npm run dev`.

## Decisões consolidadas

| Tema | Decisão |
|---|---|
| Estoque | Peças e peso simultaneamente (`peca_peso`) |
| Pesagem no recebimento | Individual ou por lote (`both`) |
| Reserva | Automática quando o pedido for confirmado (`confirmed`) |
| Entregas | Integrais ou parciais (`both`) |
| Faturamento | Uma venda para cada entrega confirmada (`per_delivery`) |
| Pagamento de fornecedores | A prazo |
| Recebimento de clientes | Flexível, com pagamentos parciais sem parcelas obrigatórias prévias |
| Importação Excel | Posterior, após envio do arquivo XLSX original |
| Catálogo por fornecedor | Gerenciamento individual de produtos em cada fornecedor; sem gerenciamento de categorias nessa tela |
| Frontend | HTML5, CSS3 e JavaScript puro |
| Backend | Node.js e Express |
| Banco planejado | SQLite |
| Execução | Local, `http://localhost:3000` |

## Regra adicional aprovada — produtos por fornecedor

O cadastro de cada fornecedor deverá apresentar sua própria lista de produtos vinculados. Na etapa funcional de cadastros, será possível adicionar produtos existentes ou cadastrar um novo produto e vinculá-lo ao fornecedor, editar os dados do vínculo e desativar/reativar a associação. A remoção da lista ativa será lógica: não apagará o produto global nem seu histórico. Um mesmo produto poderá estar vinculado a vários fornecedores. O gerenciamento de categorias não fará parte das abas individuais dos fornecedores; categorias permanecem como classificação geral do cadastro de produtos.

## Limites desta etapa

- Não criar nem conectar o banco SQLite nesta entrega.
- Não implementar cadastros persistentes, inclusive o catálogo de produtos por fornecedor.
- Não implementar pedidos, compras, estoque, vendas ou financeiro.
- Não realizar importação de dados.
- Não integrar com sites de fornecedores.
- Não criar dados fictícios como se fossem dados reais.
- Não implementar autenticação de produção nesta prévia.

A navegação visual e a rota `/api/health` são recursos técnicos da prévia, não funcionalidades comerciais.

## Critérios de conclusão

- Documentos técnicos entregues.
- Decisões registradas sem contradição entre documentos.
- Aplicação servida por Express.
- Menu de navegação funcional entre as telas de prévia.
- Interface responsiva em desktop e celular.
- `npm install` e `npm run dev` documentados.
- Endpoint de saúde disponível.
- Nenhuma operação de negócio simulada.

## Dependência externa de informação

A importação completa depende do arquivo original XLSX, que será fornecido posteriormente. A análise anterior do CSV é preliminar e não substitui a conferência de abas, fórmulas, formatação e blocos do Excel original.
