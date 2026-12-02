# Estratégia de importação de dados

## 1. Fonte disponível e limitação

Foi analisado anteriormente o arquivo `De Minas-2024(Pedido)(1).csv`. A leitura preliminar identificou uma matriz de pedidos por cliente, listas auxiliares, um bloco associado à Vereda da Serra e outros blocos de produtos/quantidades. O CSV não preserva necessariamente todas as abas, fórmulas, formatação, células mescladas ou estrutura do Excel original.

A importação oficial fica para etapa posterior, quando o arquivo XLSX original for disponibilizado.

## 2. Pontos de conferência preliminar

A análise anterior apontou diferenças que precisam ser verificadas no arquivo original:

- Matriz de pedidos: total informado anteriormente de 767 peças.
- Outro bloco consolidado: total informado anteriormente de 792 peças, diferença de 25 em relação à matriz.
- Bloco Vereda da Serra: totalizador indicado de 79, enquanto a soma das linhas identificadas foi reportada como 82, além de uma linha adicional de 10.
- Valor isolado `536,4`: unidade e significado não confirmados.

Esses valores são alertas de reconciliação, não dados oficiais nem regras de negócio. Não atribuir diferença a estoque de segurança, perda ou fornecedor sem confirmação do proprietário.

## 3. Fluxo de importação futuro

1. Selecionar arquivo original.
2. Detectar abas, cabeçalhos e regiões com dados.
3. Exibir prévia de cada aba/bloco.
4. Permitir mapeamento de campos.
5. Identificar clientes e produtos candidatos a duplicidade.
6. Normalizar nomes sem sobrescrever o valor original.
7. Validar quantidades, unidades e totalizadores.
8. Exibir inconsistências e exigir decisão para ambiguidades.
9. Gerar relatório de pré-importação.
10. Confirmar importação em transação, registrando lote.
11. Permitir rastrear cada registro importado à aba/linha de origem.

## 4. Regras de segurança

- O arquivo original não será alterado.
- A importação não deve criar registros silenciosamente quando houver ambiguidade.
- Duplicidades serão apresentadas para revisão.
- A confirmação deve ser transacional e idempotente por lote/identificador de origem, quando possível.
- Erros não podem deixar importação parcialmente aplicada sem registro de estado.
- Dados históricos sem data confiável não serão tratados como atuais sem confirmação.

## 5. Mapeamento inicial esperado

- Clientes: nomes presentes na matriz de pedidos.
- Produtos: cabeçalhos e linhas de produtos, após normalização revisada.
- Pedidos: associação cliente-produto-quantidade somente quando o bloco e período estiverem identificados.
- Vereda da Serra: bloco separado, com conferência do totalizador.
- Outros blocos: manter como regiões não classificadas até confirmação.

## 6. Associação de produtos a fornecedores

Durante a importação, vínculos entre produto e fornecedor (`product_suppliers`) somente serão criados quando a origem permitir identificar claramente ambos. Não inferir que um produto pertence à Buba, Vila ou Vereda da Serra apenas pelo nome ou pela posição em um bloco não identificado. Associações ambíguas serão apresentadas para validação do proprietário. A importação deverá evitar vínculos duplicados e preservar o cadastro global do produto.

## 7. Critério de aceite

Nenhum dado será importado para o banco oficial antes de o proprietário aprovar o mapeamento, as regras de duplicidade e o relatório de divergências.
