# Custos e limites

Nenhum serviço leva cartão nem plano pago. Sem cartão, o excedente não é cobrado: o recurso para ou o projeto pausa.

Cada bloco tem os seis checks: plano grátis, limites, cartão, excedente, uso permitido, o que continua sem upgrade.

## Supabase

- Plano grátis: Free.
- Limites: 2 projetos, 500 MB de banco, 5 GB de egress, 1 GB de storage, 50 mil MAUs, 500 mil invocações de Edge Function. Pausa após cerca de 1 semana sem uso. Restauração em até 1 ano. Sem backup automático.
- Cartão: não.
- Excedente: não cobra. O projeto pausa.
- Uso permitido: Postgres, Auth, RLS, Edge Functions.
- Sem upgrade: os mesmos recursos, dentro da cota. Sem backup automático.

## Cloudflare Pages

- Plano grátis: Free.
- Limites: site estático. Sem Images, Workers pagos ou Stream.
- Cartão: não.
- Excedente: não cobra. Add-on pago fica desligado.
- Uso permitido: publicar o SPA.
- Sem upgrade: o site estático continua. Sem add-on pago.

## GitHub Actions

- Plano grátis: repositório público.
- Limites: no privado há cota mensal de minutos. O job de cotação, quando existir, roda no máximo 1 vez por dia e aborta se a cota interna estourar.
- Cartão: não.
- Excedente: não compra minutos.
- Uso permitido: typecheck, lint, teste, build, Dependabot.
- Sem upgrade: o CI do repositório público continua. O job diário para se a cota interna estourar.

## Codecov

- Plano grátis: Developer, repositório público.
- Limites: uploads de cobertura ilimitados no público.
- Cartão: não. Sem plano Team ou Pro.
- Excedente: não cobra.
- Uso permitido: status de cobertura no pull request, alvo de 80% de linhas.
- Sem upgrade: o upload público continua. O token fica só no segredo do Actions.

## brapi

- Plano grátis: Gratuito.
- Limites: 1.000 requisições/mês, 1 ticker por chamada, atraso de cerca de 30 minutos, histórico diário de até 3 meses. O teto interno do app é 900.
- Cartão: não.
- Excedente: a chamada é recusada ao chegar no teto. Não compra cota.
- Uso permitido: cotação atrasada de bolsa. Dividendos, câmbio, cripto e macro não entram nesse plano.
- Sem upgrade: cotação manual e cache já gravado. Histórico longo só por CSV.

## Banco Central SGS

- Plano grátis: API pública.
- Limites: sem chave. Séries CDI 12, IPCA 433, Selic meta 432, PTAX 1. Datas `DD/MM/AAAA`, valores em string.
- Cartão: não.
- Excedente: não há plano pago neste desenho.
- Uso permitido: séries econômicas, com persistência local para não repetir o pedido.
- Sem upgrade: a mesma API.

## CoinGecko

- Plano grátis: API pública.
- Limites: cripto, sem chave, limite por minuto. Cache obrigatório.
- Cartão: não.
- Excedente: não compra cota. Sem cache, o preço é manual.
- Uso permitido: preço de cripto atrasado, via cache.
- Sem upgrade: cache e preço manual.

## Web Push

- Plano grátis: o serviço de push do navegador (Chrome, Firefox, Safari).
- Limites: chaves VAPID do projeto. Sem Firebase, sem conta Apple, sem OneSignal. O envio cabe na cota de Edge Function do Supabase. No iPhone só depois de instalar na Tela de Início, iOS 16.4 ou mais novo.
- Cartão: não.
- Excedente: para quando a cota do Supabase acaba.
- Uso permitido: alertas já calculados, poucas mensagens por dia. Sem alerta de preço ao vivo.
- Sem upgrade: o alerta continua visível dentro do app.

## Ollama

- Plano grátis: na máquina do usuário.
- Limites: opcional. Se estiver desligado, não há chamada.
- Cartão: não.
- Excedente: não há serviço pago.
- Uso permitido: texto em cima do pacote de fatos, só em `localhost`.
- Sem upgrade: a UI mostra os fatos calculados.
