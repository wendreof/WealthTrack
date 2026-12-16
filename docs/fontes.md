# Fontes de dados

Nenhuma destas fontes é chamada na fase 1.

## Bolsa

brapi plano Gratuito, só pela Edge Function. No máximo uma vez por símbolo a cada 12 horas ao abrir a carteira. O job diário só completa símbolos vencidos e para no teto (900 no mês). Histórico além de 3 meses entra por CSV. Atraso de cerca de 30 minutos, rotulado na UI.

## Séries econômicas

Banco Central SGS, direto do browser (CORS liberado), persistido em `economic_series`. CDI 12, IPCA 433, Selic meta 432, PTAX 1.

Ibovespa não tem JSON oficial gratuito equivalente. O MVP compara com CDI e IPCA. Ibovespa entra por CSV e a UI não chama isso de tempo real.

## Cripto

CoinGecko público, com cache na Edge Function. Sem cache, preço manual.

## Proventos

O razão do usuário. O plano grátis escolhido não traz histórico de proventos da bolsa.

## Extrato

CSV e OFX no browser. Parser local. Sem credencial bancária. Open Finance fica de fora.

## Manual

Sem cache e sem provedor, o formulário aceita cotação manual. Renda fixa não tem cotação de mercado: o valor é o principal corrigido pelo indexador contratado.
