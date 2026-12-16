# Arquitetura

Fonte: `intent.md`. Sem decisão nova.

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

- Frontend: React, TypeScript, Vite, Tailwind, shadcn/ui, Recharts. Hospedagem: Cloudflare Pages.
- O módulo em `packages/domain` não importa Supabase, React nem `fetch`. Dinheiro e quantidade usam `decimal.js`. `number` nativo não entra em cálculo.
- O browser fala com o Supabase usando a chave `anon`. `service_role` só existe em Edge Function e em GitHub Actions.
- Cotações de bolsa e cripto passam pela Edge Function, que grava cache e a contagem de uso. O browser só lê o cache.
- CDI, IPCA, Selic e PTAX o browser pede direto ao BCB e persiste no Postgres.
- Preço atrasado é rotulado como atrasado. Sem cache e sem provedor, o formulário aceita cotação manual.
- Posição, preço médio e patrimônio são derivados. Não há tabela de saldo.
- O assistente mostra o pacote de fatos. Ollama em `localhost` é opcional. Sem Ollama, não há chamada de IA.

## Fase 1 entrega

`apps/web` com login, `packages/domain` com um teste de fumaça, config do Supabase CLI, migration de `profiles` com RLS, PWA que só pré-cacheia estáticos, `_headers`, CI.

## Fase 1 não entrega

Ativos, razão, gráficos, Edge Functions, CSV/OFX, push, assistente, `decimal.js`.
