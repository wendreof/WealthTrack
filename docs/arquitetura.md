# Architecture

Source: `intent.md`. No new decisions.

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

- Frontend: React, TypeScript, Vite, Tailwind, shadcn/ui, Recharts. Hosting: Cloudflare Pages.
- The module in `packages/domain` imports no Supabase, React or `fetch`. Money and quantity use `decimal.js`. Native `number` never enters calculation.
- The browser talks to Supabase with the `anon` key. `service_role` exists only in an Edge Function and in GitHub Actions.
- Stock and crypto quotes go through the Edge Function, which stores cache and usage counts. The browser reads only the cache.
- CDI, IPCA, Selic and PTAX are requested by the browser directly from BCB and persisted in Postgres.
- A delayed price is labeled delayed. Without cache and provider, the form accepts a manual quote.
- Position, average price and net worth are derived. There is no balance table.
- The assistant shows the facts package. Ollama on `localhost` is optional. Without Ollama, there is no AI call.

## Phase 1 delivers

`apps/web` with login, `packages/domain` with one smoke test, Supabase CLI config, `profiles` migration with RLS, PWA that precaches only static assets, `_headers`, CI.

## Phase 1 does not deliver

Assets, ledger, charts, Edge Functions, CSV/OFX, push, assistant, `decimal.js`.
