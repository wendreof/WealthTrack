# Fórmulas

Regras do MVP. Os testes Vitest nascem na fase 2. A fase 1 não implementa nenhuma delas. Dinheiro e quantidade serão `decimal.js`. `number` nativo não entra no cálculo.

## Preço médio ponderado

Não é FIFO.

- Compra: aumenta quantidade e custo total.
- Venda: baixa quantidade. Custo removido = preço médio × quantidade vendida. Lucro realizado = líquido da venda − esse custo. O preço médio das ações restantes não muda.
- Dividendo, JCP e rendimento de FII: renda. Não mudam quantidade nem preço médio.
- Desdobramento: quantidade sobe pelo fator, preço médio cai pelo mesmo fator.
- Grupamento: o inverso.
- Bonificação: quantidade sobe com custo adicional zero. Se o extrato da corretora for diferente, o usuário lança um ajuste.

## Patrimônio

Valor de mercado dos investimentos + saldos bancários + outros ativos − passivos. Valor investido não é somado de novo.

Transferência entre contas próprias: par com o mesmo id, fora de receita, despesa e de soma dupla.

## Dietz modificada

Rentabilidade do período com aportes e resgates datados. Não apresentar essa conta como TWR.

## CDI

Fator diário acumulado da série 12 na mesma janela: produto de `1 + taxa/100`. Se faltar dia na série, o relatório diz que a comparação está incompleta.

## Renda fixa

Sem cotação de mercado. Valor = principal corrigido pelo indexador contratado (CDI, IPCA ou prefixado) a partir das séries do BCB. Marcação a mercado de título público não entra no MVP.
