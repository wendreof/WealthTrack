# PRD

Source: `intent.md`. No new decisions.

## Problem

Track net worth, portfolio, statements and results in one place, at zero monthly cost.

## Outcome

Portfolio with average price and Dietz, imported statements, consolidated net worth, charts and an assistant that only states computed facts.

## Who uses it

One person, in the browser and the installed app, pt-BR UI and BRL.

## Limits

Free services without a card. Data isolated by RLS. Delayed quotes when the source delays. Line coverage above 80%.

## Routes

- `/entrar` — Supabase Auth (email)
- `/` — net worth, invested, balance, result, chart, classes, CDI and IPCA
- `/carteira` and `/carteira/:id` — position and asset entries
- `/operacoes` — ledger with filters
- `/contas` and `/contas/:id` — balances, statements, categories
- `/patrimonio` — composition, evolution, liabilities
- `/importar` — CSV and OFX
- `/assistente` — closed questions over computed facts
- `/ajustes` — cap, sync, export, install, notifications, alerts

## Phases

1. Foundation — monorepo, dark theme, local Supabase, Auth, RLS, PWA, agent docs, CI, login screen.
2. Investments — ledger, average price, portfolio, dashboard. Manual quotes.
3. Market — Edge Function, cache, brapi, BCB, Dietz versus CDI/IPCA.
4. Banks and net worth — CSV, OFX, categories, transfers, liabilities.
5. Assistant and push — facts, optional Ollama, daily Web Push.

Out of MVP: Open Finance, realtime, live quote alerts, automatic Ibovespa, market income history, Treasury mark-to-market, native app, paid plans.
