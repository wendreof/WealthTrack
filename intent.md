# WealthTrack — decisões técnicas (antes do código)

Definir o WealthTrack como um app pessoal em React hospedado na Cloudflare Pages, com Postgres, Auth e RLS no Supabase Free, e um motor financeiro em TypeScript testado localmente. Sem .NET, sem API paga e sem serviço que cobre excedente.

Este documento é o `intent.md` do [AI-native SDLC playbook](https://academy.claude.com/courses/ai-native-sdlc-playbook). Diz o que se quer, por quê e sob quais limites. A aplicação não começa nesta etapa.

- **Problema.** Acompanhar patrimônio, carteira, extrato e resultado num só lugar, com custo mensal zero.
- **Resultado.** Carteira com preço médio e Dietz, extrato importado, patrimônio consolidado, gráficos e um assistente que só fala de fatos calculados.
- **Quem usa.** Uma pessoa, no navegador e no app instalado, em pt-BR e BRL.
- **Limites.** Serviços gratuitos sem cartão, dados isolados por RLS, cotações atrasadas quando a fonte atrasar, cobertura de linhas acima de 80%.
- **Em aberto.** As decisões abaixo fecham o desenho. O que uma fase ainda não detalhou vira issue, não código.

## Próximos passos

- O repositório público no GitHub é criado pela pessoa dona do projeto. O agente não cria o remoto.
- Gravar em `docs/` o PRD, a arquitetura, o registro de custos, as fontes de dados, o esquema Postgres e as fórmulas do motor.
- Depois dos docs: monorepo Vite + Tailwind + shadcn, Supabase local, Auth, migrations com RLS, PWA instalável, `CLAUDE.md`, `AGENTS.md`, `REVIEW.md`, `.mwgrc`, `_headers`, repositório público e deploy estático na Cloudflare Pages.

## Decisões que fecham contradições do briefing

- Frontend é **React + TypeScript + Vite + Tailwind + shadcn/ui + Recharts**. A frase solta sobre Vue é descartada. React fica porque o shadcn/ui e o Recharts já cobrem a interface e os gráficos. O motor financeiro é TypeScript puro e não depende do framework. SvelteKit ou Vue trocariam essas duas bibliotecas sem mudar o produto.
- **Não há API ASP.NET Core.** Cálculo financeiro fica num módulo TypeScript puro, testado com Vitest (TDD). Sem xUnit, EF Core ou projetos C#.
- Não existe backend tradicional hospedado. O browser fala com o Supabase usando a chave `anon`. A chave `service_role` só existe em Edge Function e em GitHub Actions.
- Hospedagem permitida: **Cloudflare Pages** (site), **Supabase Free** (dados, auth, RLS, Edge Functions), **GitHub Actions** (CI e um job diário curto). Vercel não entra: o Hobby é só uso pessoal/não comercial, e um segundo host não acrescenta nada sem .NET.
- Cloudflare Workers não substituem o Postgres nem guardam segredo de mercado no MVP. Pages publica o SPA. Proxy de cotação, se a chave não puder ir para o browser, é Supabase Edge Function.

## Custo zero — limites que o desenho respeita

Não cadastrar cartão e não ativar plano pago em nenhum serviço. Sem cartão, o excedente não é cobrado: o recurso para ou o projeto é pausado.

- **Supabase Free:** 2 projetos ativos, 500 MB de banco, 5 GB de egress, 1 GB de storage, 50 mil MAUs, 500 mil invocações de Edge Function. Projeto pausa após cerca de 1 semana sem uso e pode ser restaurado em até 1 ano. Sem backup automático.
- **Cloudflare Pages:** site estático no plano free. Sem add-on pago (Images, Workers pagos, Stream).
- **GitHub Actions:** repositório privado tem cota mensal de minutos; o job de cotação roda no máximo 1 vez por dia e aborta se a cota interna estourar.
- **Codecov plano Developer:** R$ 0. O repositório no GitHub é público, então os uploads de cobertura são ilimitados. Sem cartão e sem plano Team ou Pro.
- **brapi plano Gratuito:** R$ 0, sem cartão, 1.000 requisições/mês, 1 ticker por chamada, atraso de cerca de 30 minutos, histórico diário de até 3 meses. Dividendos, câmbio, cripto e macro **não** entram nesse plano.
- **Banco Central SGS:** grátis, sem chave. CDI série 12, IPCA 433, Selic meta 432, PTAX 1. Datas `DD/MM/AAAA`, valores em string.
- **CoinGecko público:** cripto, sem chave, com limite por minuto. Cache obrigatório.
- **Ibovespa:** não há JSON oficial gratuito equivalente ao SGS. MVP compara com CDI e IPCA de verdade. Ibovespa entra por importação manual de série (CSV). A UI não chama isso de tempo real.
- **Ollama:** opcional, na máquina do usuário. Se não estiver ligado, o assistente mostra o pacote de fatos calculado, sem chamar API de IA.
- Open Finance fica de fora. Nenhum agregador gratuito atende consentimento e custo zero ao mesmo tempo.
- **Web Push com chaves VAPID** geradas no projeto. O serviço de push é o do próprio navegador (Chrome, Firefox, Safari). Sem Firebase, sem conta de desenvolvedor Apple e sem OneSignal. O app fechado só recebe o que a Edge Function enviar dentro da cota do Supabase.

Cada provedor passa por um registro em `docs/custos-e-limites.md` com os 6 checks do briefing (plano grátis, limites, cartão, excedente, uso permitido, o que continua funcionando sem upgrade).

## Arquitetura

```mermaid
flowchart LR
  user[Usuario]
  pages[CloudflarePages_SPA]
  domain[ModuloFinanceiro_TS]
  sb[Supabase_Postgres_Auth_RLS]
  edge[EdgeFunction_cotacoes]
  bcb[BCB_SGS]
  brapi[brapi_free]
  gecko[CoinGecko]
  ollama[Ollama_local_opcional]
  user --> pages
  pages --> domain
  pages --> sb
  domain --> pages
  pages --> edge
  edge --> brapi
  edge --> gecko
  pages --> bcb
  pages -.-> ollama
  edge --> sb
```

- O módulo financeiro não importa Supabase, React nem `fetch`. Recebe números decimais e devolve posições, preço médio, resultado e Dietz.
- Dinheiro e quantidade usam `decimal.js` (MIT). `number` nativo não entra em cálculo.
- Cotações de bolsa e cripto passam pela Edge Function, que grava cache e a contagem de uso. O browser só lê o cache.
- CDI, IPCA, Selic e PTAX o browser pede direto ao BCB (CORS liberado) e persiste no Postgres para não repetir a série.
- Preço atrasado é rotulado como atrasado. Sem cache e sem provedor, o formulário aceita cotação manual.

## Aplicativo instalável e notificações

O site é uma PWA. No Android o Chrome oferece instalar. No iPhone o usuário adiciona à Tela de Início pelo Safari. Não há app na Play Store nem na App Store.

- `manifest.webmanifest`, ícones e service worker entram na fase 1. O worker só pré-cacheia HTML, CSS e JS. Dados do Supabase não ficam em cache.
- HTTPS vem da Cloudflare Pages, exigência para instalar e para push.
- Push usa o protocolo Web Push e chaves VAPID. A chave pública vai no frontend. A privada fica só no segredo da Edge Function.
- O browser guarda a inscrição em `push_subscriptions` (endpoint e chaves), com RLS por usuário.
- Disparo no MVP: um job diário (GitHub Actions chama a Edge Function) avalia alertas já calculados pelo domínio e manda poucas mensagens. Exemplos: conta a vencer, cotação manual vencida, concentração acima do limite, resumo do dia. Sem alerta de preço ao vivo. A brapi free não sustenta isso, e o dado é atrasado.
- No iPhone o push só funciona depois de instalado na Tela de Início e com permissão concedida (iOS 16.4 ou mais novo). No desktop, Chrome, Edge, Firefox e Safari recente recebem o mesmo canal.
- Sem permissão, ou sem inscrição, o alerta continua visível dentro do app.

## Interface e a plataforma web

A UI segue [GoogleChrome/modern-web-guidance](https://github.com/googlechrome/modern-web-guidance). Antes de escrever HTML, CSS ou JavaScript de tela, o agente busca e recupera o guia daquele padrão (`npx modern-web-guidance@latest search` e `retrieve`). O CLI é local, sem chave e sem custo. Node.js 22 ou mais novo.

- Alvo de navegador: **Baseline Widely available**. O iPhone entra no público, então o projeto não usa `.mwgrc` com alvo `newly` ou `limited`, porque isso apaga os fallbacks.
- `.mwgrc` na raiz só desliga telemetria (`"telemetry": false`). Origin trials e APIs voláteis ficam desligadas.
- `AGENTS.md` registra essa política: recurso Widely available sem polyfill; recurso mais novo só com o fallback curto do guia (menos de 50 linhas) ou detecção de recurso. Push e instalação da PWA são detectados. Sem suporte, o alerta continua dentro do app.
- Os guias são HTML, CSS e JS puros. No React eles viram o elemento nativo equivalente (`dialog`, `popover`, validação de formulário, tabela) em vez de um widget só em JavaScript. Tailwind e shadcn permanecem, ajustados quando o guia pede a plataforma.
- APIs de IA embutidas no Chrome (tradução, resumo) não entram no assistente. Não funcionam no Firefox nem no Safari e não calculam patrimônio. O assistente continua sendo o pacote de fatos, com Ollama opcional na máquina do usuário.

## Motor financeiro (regras do MVP)

Preço médio ponderado brasileiro, não FIFO.

- Compra: aumenta quantidade e custo total.
- Venda: baixa quantidade; custo removido = preço médio vezes quantidade vendida; lucro realizado = líquido da venda menos esse custo. O preço médio das ações restantes não muda.
- Dividendo, JCP e rendimento de FII: entram como renda; não mudam quantidade nem preço médio.
- Desdobramento: quantidade sobe pelo fator, preço médio cai pelo mesmo fator.
- Grupamento: o inverso.
- Bonificação no MVP: aumenta quantidade com custo adicional zero (dilui o preço médio). Se o extrato da corretora for diferente, o usuário lança um ajuste.
- Transferência entre contas próprias: par com o mesmo id, fora de receita, despesa e de soma dupla no patrimônio.
- Patrimônio = valor de mercado dos investimentos + saldos bancários + outros ativos − passivos. Valor investido não é somado de novo.
- Rentabilidade do MVP: Dietz modificada no período, com aportes e resgates datados. Não apresentar essa conta como TWR.
- Comparação com CDI: fator diário acumulado da série 12 na mesma janela (`produto de 1 + taxa/100`). Se faltar dia na série, o relatório diz que a comparação está incompleta.
- Renda fixa: sem cotação de mercado. Valor = principal corrigido pelo indexador contratado (CDI, IPCA ou prefixado) a partir das séries do BCB. Marcação a mercado de título público não entra no MVP.

Essas regras nascem como testes Vitest que falham antes da implementação.

## Modelo PostgreSQL

Tudo que é do usuário tem `user_id uuid references auth.users` e RLS `auth.uid() = user_id`. Mercado compartilhado (cotações, séries) é leitura para autenticados e escrita só pela Edge Function.

- `profiles` — preferências (locale pt-BR, moeda BRL).
- `accounts` — conta bancária ou corretora: nome, instituição, moeda, tipo. Sem número completo; no máximo 4 últimos dígitos opcionais.
- `assets` — ticker, nome, classe (`stock_br`, `bdr`, `etf`, `fii`, `fixed_income`, `crypto`, `other`), moeda, modo de preço (`market`, `manual`, `calculated`). Renda fixa guarda indexador, taxa e vencimento em colunas próprias.
- `ledger_entries` — livro-razão: compra, venda, dividendo, JCP, rendimento FII, bonificação, desdobramento, grupamento, taxa, ajuste. Quantidade, preço, taxas, data, `asset_id`. `numeric`, nunca float.
- `bank_transactions` — data, valor com sinal, descrição, categoria, `account_id`, `transfer_pair_id`, hash de importação único por usuário.
- `categories` — receita, despesa ou transferência.
- `other_assets` e `liabilities` — patrimônio fora da carteira e passivos, com saldo e data.
- `import_batches` — CSV/OFX, origem, contagem, erros.
- `quote_cache` — símbolo, instante, preço, fonte, flag de atraso.
- `price_history` — símbolo, dia, fechamento, fonte. Único `(symbol, day, source)`.
- `economic_series` — código SGS, dia, valor.
- `provider_usage` — provedor, mês, contagem. A Edge Function recusa chamada se o mês já chegou no teto configurado (brapi: 900, folga abaixo de 1.000).
- `push_subscriptions` — endpoint, chaves p256dh e auth, criado em. RLS por usuário. O endpoint não sai do banco para o cliente de outro usuário.
- `alert_rules` — tipo (vencimento, cotação vencida, concentração, resumo diário), limite e horário preferido. O domínio avalia; a Edge Function só envia.
- `assistant_facts` não é tabela. O pacote de fatos é calculado na hora e não é enviado a serviço externo, salvo Ollama em `localhost` se o usuário ligar.

Índices mínimos: `(user_id, occurred_on)` no razão e no extrato; `(user_id, asset_id)` no razão; único do hash de importação; `(symbol, day)` no histórico.

Posição, preço médio e patrimônio são derivados. Não há tabela de saldo que possa divergir do razão. A UI pode memorizar o resultado em memória.

## Fontes e o que fica manual

- Atualização de cotação: Edge Function + cache, sob demanda ao abrir a carteira, no máximo uma vez por símbolo a cada 12 horas. Job diário só completa símbolos vencidos, parando no teto.
- Histórico longo além de 3 meses: importação CSV. A brapi free não cobre.
- Proventos recebidos: o razão do usuário. Histórico de proventos da bolsa não tem fonte grátis no plano escolhido.
- Cripto: CoinGecko com cache. Sem cache, preço manual.
- Extratos: CSV e OFX no browser (parser local). Nada de credencial bancária.

## Interface e navegação

Dark mode padrão, preto/cinza/verde, sidebar, pt-BR, BRL.

- `/entrar` — Supabase Auth (e-mail).
- `/` — patrimônio, investido, saldo, resultado do mês/ano/acumulado, gráfico, classes, CDI e IPCA.
- `/carteira` e `/carteira/:id` — posição, preço médio, mercado, resultado, participação, gráfico, lançamentos do ativo.
- `/operacoes` — razão com filtros.
- `/contas` e `/contas/:id` — saldos, extrato, categorias, recorrência simples (mesma descrição e valor próximo em meses seguidos).
- `/patrimonio` — composição e evolução, incluindo passivos.
- `/importar` — CSV e OFX.
- `/assistente` — perguntas fechadas no MVP (carteira, dividendos, resultado anual, classes, maiores despesas, CDI, concentração). Resposta = fatos calculados + texto só se Ollama local responder. Sem fato, a UI diz que o dado falta.
- `/ajustes` — teto de requisições, última sync, exportar dados, instalar o app, permissão de notificação e regras de alerta.

## Diretórios

- `apps/web` — Vite, páginas, componentes shadcn, chamadas Supabase, manifest e service worker. Sem regra de preço médio aqui.
- `packages/domain` — entidades, preço médio, Dietz, alocação, renda fixa, testes.
- `packages/imports` — CSV e OFX puros, testados.
- `supabase/migrations` — SQL, RLS, índices.
- `supabase/functions/quotes` — proxy e cache.
- `supabase/functions/push` — envia Web Push para as inscrições do usuário. Não calcula regra financeira.
- `supabase/seed` — vazio de mercado; sem ticker falso apresentado como real.
- `docs/` — este PRD, arquitetura, custos, fontes, glossário das fórmulas.
- `.github/dependabot.yml` — atualizações semanais de npm e de Actions.
- `.github/workflows` — typecheck, lint, Vitest com cobertura, `npm audit`, upload para o Codecov, build, e o fluxo de issues e Dependabot. Actions fixadas em SHA. Playwright fica para quando o fluxo de login existir.
- `apps/web/public/_headers` — cabeçalhos de segurança da Cloudflare Pages.
- `codecov.yml` — status de projeto no GitHub com alvo de 80% de linhas. O check é obrigatório no pull request.
- `docker-compose` não sobe API. Dev local é Supabase CLI + `npm run dev`.

## Segurança

O código é público. Os dados financeiros não são. O guia de implementação é [DarkMatterNet/web-security-skills](https://github.com/DarkMatterNet/web-security-skills) (OWASP Top 10:2025 e API Security Top 10:2023). Cada feature cita o controle que a protege. O código aberto não substitui RLS.

- **Acesso.** RLS em toda tabela pessoal. Teste: usuário A não lê nem altera linha do usuário B, mesmo conhecendo o id. A Edge Function usa `service_role` só no servidor e filtra pelo `sub` do JWT.
- **Configuração.** `public/_headers` na Cloudflare Pages: CSP, HSTS, `X-Content-Type-Options: nosniff`, `Referrer-Policy` e `frame-ancestors 'none'`. CORS não usa curinga com credencial.
- **Criptografia e segredos.** A chave `anon` vai no frontend e está documentada como pública. `service_role`, chave da brapi, VAPID privada e token do Codecov ficam em segredo do Supabase, da Cloudflare ou do Actions. O build falha se `service_role` aparecer em `apps/web`. A sessão fica no cliente do Supabase porque não há servidor para gravar cookie `httpOnly`. O JWT é curto e a autorização é a RLS.
- **Injeção.** Consulta só pelo cliente do Supabase ou por SQL parametrizado. Zod na borda e de novo antes de gravar. Sem `dangerouslySetInnerHTML`. CSV e OFX são dados, com teto de tamanho, e não são executados.
- **Cadeia de suprimentos.** Actions fixadas em SHA. `npm audit` no CI. Dependabot no repositório público, com o fluxo abaixo. Secret scanning e push protection do GitHub ligados. `.env` fora do git. `.env.example` só com nomes vazios.
- **Desenho.** Casos de abuso no teste: importação gigante, estourar a cota da brapi, ler lançamento de outro usuário pelo id.
- **Autenticação.** Só Supabase Auth. Senha não é armazenada pelo app.
- **Registro.** `import_batches` mais `created_at`/`updated_at`. Log sem descrição de extrato, sem token e sem chave. Log de cada linha é adiado para não queimar os 500 MB.
- **Falha.** Sem sessão válida, a operação para. Erro genérico na tela.
- **LGPD.** Exportar e apagar a conta, com cascade das tabelas do usuário. Sem analytics de terceiros. Dados bancários não incluem senha, token ou número completo. TLS do Supabase.

## MVP em fases (depois que este documento estiver no repositório)

1. **Fundação** — monorepo, Vite, Tailwind, shadcn, tema escuro, Supabase local, Auth, migrations com RLS, PWA instalável, `CLAUDE.md`, `AGENTS.md`, `REVIEW.md`, `.mwgrc`, `_headers`, repositório público com secret scanning, Pages no ar com tela de login.
2. **Investimentos** — ativo, razão, preço médio testado, carteira, página do ativo, dashboard com gráfico. Cotação ainda manual.
3. **Mercado** — Edge Function, cache, teto brapi, BCB, rótulo de atraso, Dietz versus CDI/IPCA.
4. **Bancos e patrimônio** — CSV, OFX, categorias, transferência pareada, fluxo de caixa, passivos.
5. **Assistente e push** — roteador de perguntas sobre o pacote de fatos; Ollama opcional; alertas calculados no domínio; inscrição Web Push e envio diário pela Edge Function.

Fora do MVP: Open Finance, tempo real, alerta de cotação ao vivo, Ibovespa automático, proventos de mercado, marcação a mercado de Tesouro, app nativo (Play Store ou App Store), plano pago de qualquer fornecedor.

## Ciclo AI-native

O ciclo segue o [AI-native SDLC playbook](https://academy.claude.com/courses/ai-native-sdlc-playbook). O RPI abaixo é o movimento de cada issue dentro desse ciclo. Pessoas continuam responsáveis pelo julgamento. Nada que chame um modelo pago entra no CI.

- **Plan.** `intent.md` é a intenção do produto. Uma ideia nova vira issue e, se for grande, um `intent.md` curto na branch.
- **Design.** Com GO, a issue ganha `spec.md`: requisitos, desenho e pontos de risco. As skills de segurança e de plataforma web limitam esse texto.
- **Build.** A sessão começa em plan mode. O plano aprovado é commitado como `plan.md` antes do código. `CLAUDE.md` na raiz cabe em uma página: comandos, convenções, arquitetura e erros que se repetiram. `AGENTS.md` aponta para ele. Skills de política ficam em `.claude/skills/`. Um erro repetido duas vezes entra no `CLAUDE.md`.
- **Test.** O laço de feedback é o Vitest, a cobertura de 80%, o build e o `npm audit`. A sessão só apresenta o trabalho com esses comandos verdes. Evals que chamam modelo ficam de fora. A suíte de testes é o eval determinístico e roda de novo quando `CLAUDE.md`, skills ou hooks mudam.
- **Deploy.** `REVIEW.md` define três passagens: bugs, segurança e conformidade com `spec.md` e `plan.md`. Achado Important quebra comportamento, vaza dado ou fura política. No máximo cinco nits. A pessoa revisa cálculo financeiro, autenticação, RLS e segredos. O merge pede essa aprovação. Hook de deploy para a Cloudflare ou para o Supabase para e espera a pessoa. Sem auto mode antes do `plan.md` aceito.
- **Maintain.** Estouro da cota da brapi, da cobertura ou dos minutos do Actions abre uma issue nova e o ciclo recomeça. Sem plantão pago e sem agente corrigindo produção sozinho.

Hooks locais, rápidos, sem rede: bloqueiam `.env` e `service_role` no frontend, e rodam o formatador no arquivo editado. A suíte inteira fica no CI, não no hook.

## Método RPI no GitHub

O quadro do projeto é o GitHub. Issues, Milestones e um Project no plano gratuito substituem Jira, Trello e qualquer outro rastreador. Nada disso cobra no repositório público.

Cada entrega passa por Research, Plan e Implement, com uma pessoa no portão. Um pipeline que chama modelo pago sozinho fica de fora.

- **Research.** A issue descreve o problema, o que já existe, os riscos e as decisões em aberto. Sem código. A pessoa responde GO ou NO-GO na issue.
- **Plan.** Com GO, a issue ganha critérios de aceite, arquivos previstos e o teste que prova a fase. Sem código. A pessoa aplica o rótulo `status:ready`.
- **Implement.** Só uma issue `status:ready` por vez. O pull request cita `Closes #n`. Cada passo fica verde no Vitest antes do próximo. Se o achado mudar o plano, volta para Research ou Plan em vez de alargar o diff.
- **Review.** Implementado não é aceito. A pessoa confere o comportamento. O merge fecha a issue.

Milestones são as cinco fases do MVP. O Project tem os status Research, Plan, Ready, In progress, Review e Done. Rótulos mínimos: `status:research`, `status:plan`, `status:ready`, `type:feature`, `type:bug`, `type:chore`.

`intent.md` continua sendo a intenção do produto. As issues são o trabalho fatiado. Um template de issue traz as seções Research, Plan, aceite e teste.

O quadro se move sozinho, com Actions e com as automações nativas do GitHub Project. Nenhum app pago entra nesse fluxo.

- Issue nova entra no Project como Research e recebe `status:research` quando nenhum rótulo de status veio no template.
- Comentário GO troca para Plan. O rótulo `status:ready` exige as seções de aceite e de teste preenchidas. Se faltarem, a Action tira o rótulo e comenta o que falta.
- Pull request com `Closes #n` move a issue para In progress. Merge move para Done e fecha a issue.
- `status:ready` não dispara agente de código. A pessoa ainda pede a implementação.

Dependabot, uma vez por semana, abre pull requests agrupados para npm e para Actions.

- Patch que passa no CI, no `npm audit` e na cobertura de 80% recebe auto-merge nativo do GitHub.
- Minor e major ficam abertos para review. A Action comenta o changelog e não mescla.
- Esses pull requests entram no Project como Review, com `type:chore`. Não passam por Research.

## Critério para começar a codar

Código só começa numa issue com `status:ready`, e só na fase em curso. Cada regra financeira nasce vermelha no Vitest, fica verde com o mínimo, e só então ganha tela.

Cobertura de linhas acima de 80% é obrigatória em todo pull request.

- Vitest mede `packages/domain`, `packages/imports` e a lógica de `apps/web`. Ficam de fora arquivos gerados, configuração e os primitivos do shadcn.
- O workflow falha se a cobertura de linhas cair abaixo de 80%, antes mesmo do upload.
- O relatório sobe para o Codecov. O GitHub exige o status do Codecov verde para mesclar.
- O token do Codecov fica no segredo do Actions. Não entra no bundle do frontend.
- O domínio financeiro permanece coberto regra a regra. O piso de 80% é o mínimo do projeto, não a meta do preço médio nem do Dietz.
