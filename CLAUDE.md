# WealthTrack

Fonte de produto: `intent.md`. Fase 1 só. Sem cotação, razão, CSV ou assistente.

## Comandos

Na raiz, com Corepack (`pnpm` não está no PATH global):

- `corepack pnpm install`
- `corepack pnpm dev` — Vite em `apps/web`
- `corepack pnpm test` — Vitest do domínio, cobertura de linhas 80
- `corepack pnpm typecheck`
- `corepack pnpm lint`
- `corepack pnpm build`

Supabase local: CLI + `supabase start`. Não há `docker-compose` de API. O projeto hospedado é `uubmlbtvsqjxmapaihju`. A migration de `profiles` está no repo e só entra no banco com `supabase db push`.

## Convenções

- `packages/domain` não importa React, Supabase nem `fetch`. Dinheiro futuro usa `decimal.js`. Sem `number` em cálculo.
- A chave de cliente é a publishable (`sb_publishable_`). Vai em `apps/web/.env.local` como `VITE_SUPABASE_ANON_KEY`. Não commitar esse arquivo.
- `service_role` e `sb_secret_` não entram em `apps/web`. O CI falha se aparecerem.
- RLS: `auth.uid() = user_id`. Erro de auth na tela é genérico.
- Tema escuro fixo, pt-BR. Baseline Widely available. `.mwgrc` só desliga telemetria.
- `HANDOFF.md` fica de fora do git.

## Arquitetura

O browser fala com o Supabase usando a chave publishable. A sessão fica no cliente. `profiles` nasce no signup. O service worker só pré-cacheia HTML, CSS e JS.

## Erros que se repetiram

Nenhum ainda.
