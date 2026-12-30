# WealthTrack

> Personal finance PWA for one person — net worth, portfolio, bank statements and results in one place, at **zero monthly cost**. pt-BR UI, BRL, dark theme, installable on Android and iPhone.

[![CI](https://github.com/wendreof/WealthTrack/actions/workflows/ci.yml/badge.svg)](https://github.com/wendreof/WealthTrack/actions/workflows/ci.yml)
[![Coverage](https://codecov.io/gh/wendreof/WealthTrack/branch/main/graph/badge.svg)](https://codecov.io/gh/wendreof/WealthTrack)
[![MVP phases](https://img.shields.io/badge/MVP%20phases-5%20of%205-brightgreen)](#status)
[![Tests](https://img.shields.io/badge/tests-313%20passed-brightgreen)](#testing-and-quality-gates)
[![Coverage target](https://img.shields.io/badge/line%20coverage-%E2%89%A5%2080%25-blue)](#testing-and-quality-gates)
[![PWA](https://img.shields.io/badge/installable-PWA-indigo)](#pwa-and-notifications)
[![Cost](https://img.shields.io/badge/monthly%20cost-%E2%82%A10%20no%20card-success)](#zero-cost-providers)

**Product source:** [`intent.md`](intent.md) — the decisions below live there first; this README explains the system as built.

---

## Contents

- [Overview](#overview)
- [Status](#status)
- [Features and routes](#features-and-routes)
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [Repository layout](#repository-layout)
- [Financial engine](#financial-engine)
- [Data model](#data-model)
- [Key flows](#key-flows)
- [Key decisions](#key-decisions)
- [Zero-cost providers](#zero-cost-providers)
- [Security and LGPD](#security-and-lgpd)
- [Getting started](#getting-started)
- [Commands](#commands)
- [Testing and quality gates](#testing-and-quality-gates)
- [CI/CD](#cicd)
- [PWA and notifications](#pwa-and-notifications)
- [Development workflow](#development-workflow)
- [Documentation](#documentation)
- [Out of MVP](#out-of-mvp)

---

## Overview

WealthTrack answers one problem: **track net worth, portfolio, statements and results in one place, at zero monthly cost.**

- **Who uses it.** A single person, in the browser and as an installed app.
- **What it computes.** Portfolio with weighted average price and modified Dietz, imported bank statements, consolidated net worth, charts versus CDI/IPCA, and an assistant that only states computed facts.
- **How it runs for free.** Static SPA on Cloudflare Pages, Postgres/Auth/RLS/Edge Functions on Supabase Free, CI and two short daily jobs on GitHub Actions, coverage on Codecov, quotes on brapi/CoinGecko/BCB free tiers. No service takes a card, so overage can never be billed — the resource stops or the project pauses.
- **What it never does.** No .NET/API server, no paid provider, no bank credentials, no third-party analytics, no cloud AI (optional local Ollama only).

## Status

All five MVP phases are **complete and merged**. Every tracer issue (#13–#57) is closed; `main` and `develop` point at the same merge commit.

| Phase | Scope | Result |
|---|---|---|
| 1 — Foundation | Monorepo, Vite, Tailwind, shadcn, dark theme, Supabase Auth, RLS, PWA, agent docs, CI, login | ✅ merged |
| 2 — Investments | Accounts, assets, ledger, tested average price, portfolio, asset page, dashboard (manual quotes) | ✅ merged |
| 3 — Market | Edge Functions, quote cache, brapi cap, BCB series, stale labels, Dietz vs CDI/IPCA | ✅ merged |
| 4 — Banks and net worth | CSV/OFX import, categories, paired transfers, cash flow, other assets, liabilities | ✅ merged |
| 5 — Assistant and push | Closed-question assistant, optional Ollama, alert rules, Web Push, daily send, settings, LGPD deletion | ✅ merged |

## Features and routes

| Route | What it does |
|---|---|
| `/entrar` | Supabase Auth (email) — sign in / sign up |
| `/` | Dashboard: net worth, invested, balance, month/year/all-time result, chart, classes, CDI and IPCA comparison |
| `/carteira`, `/carteira/:id` | Positions: quantity, average price, market value, result, weight, chart, per-asset entries |
| `/operacoes` | Ledger with filters (buy, sell, dividend, JCP, FII income, bonus, split, fee, transfer…) |
| `/contas`, `/contas/:id` | Bank/brokerage accounts: derived balances, statement, categories, recurrence suggestions |
| `/patrimonio` | Net worth composition and evolution, including other assets and liabilities |
| `/importar` | CSV and OFX statement import — parsed in the browser, no bank credentials |
| `/assistente` | Closed questions over the computed facts package; optional local Ollama for text |
| `/ajustes` | Request cap, last sync, data export, app install, notification permission, alert rules, **account deletion (LGPD)** |

## Tech stack

| Layer | Choice |
|---|---|
| UI | React 19 + TypeScript + Vite + Tailwind CSS + shadcn/ui + Recharts |
| Financial engine | Pure TypeScript in `packages/domain`, `decimal.js` for money/quantity, Vitest (TDD) |
| Parsers | Pure TypeScript in `packages/imports` (CSV, OFX) |
| Backend | Supabase — Postgres, Auth, Row Level Security, Edge Functions (Deno) |
| Quote providers | brapi (stocks), CoinGecko (crypto), Central Bank SGS (CDI/IPCA/Selic/PTAX) |
| Push | Web Push + VAPID keys via the `push` Edge Function — no Firebase/OneSignal |
| Assistant | Computed facts package; optional Ollama on `localhost` (off by default) |
| Hosting | Cloudflare Pages (static SPA, `_headers` security headers) |
| CI/CD | GitHub Actions (pinned by SHA), Codecov (80% line gate), Dependabot |
| Web platform policy | [Modern Web Guidance](https://github.com/googlechrome/modern-web-guidance) — Baseline Widely available, no polyfills, short fallbacks only (`.mwgrc` disables telemetry only) |

## Architecture

```mermaid
flowchart LR
  user[User]
  pages[Cloudflare Pages SPA]
  domain["packages/domain (financial engine)"]
  sb[(Supabase: Postgres + Auth + RLS)]
  quotesEdge["Edge Function: quotes"]
  pushEdge["Edge Function: push"]
  bcb[BCB SGS]
  brapi[brapi free]
  gecko[CoinGecko]
  ollama[Ollama local optional]
  actions[GitHub Actions cron]

  user --> pages
  pages --> domain
  domain --> pages
  pages --> sb
  pages --> quotesEdge
  quotesEdge --> brapi
  quotesEdge --> gecko
  quotesEdge --> sb
  pages --> bcb
  pages -.-> ollama
  actions --> quotesEdge
  actions --> pushEdge
  pushEdge --> sb
  pushEdge -->|Web Push| user
```

Rules that keep this honest:

- The browser talks to Supabase with the **publishable (`anon`) key only**. `service_role` / `sb_secret_` exist exclusively in Edge Functions and GitHub Actions — CI fails the build if they appear under `apps/web`.
- `packages/domain` imports **no** React, Supabase or `fetch`. It receives decimals and returns positions, average price, results and Dietz.
- Stock/crypto quotes are fetched only by the Edge Function, cached in Postgres; the browser reads the cache. Economic series (CDI, IPCA…) come from BCB directly (open CORS) and are persisted once.
- Position, average price and net worth are **derived** — there is no balance table that can diverge from the ledger.

## Repository layout

```
WealthTrack/
├── apps/
│   └── web/                  # Vite SPA: pages, shadcn components, Supabase client,
│                             #   manifest, service worker, Playwright e2e (e2e/)
├── packages/
│   ├── domain/               # Financial engine: average price, Dietz, allocation,
│   │                         #   accrual, alerts facts — pure TS + Vitest
│   └── imports/              # CSV/OFX parsers — pure TS + Vitest
├── supabase/
│   ├── migrations/           # SQL: tables, RLS, indexes, RPCs (delete_account, …)
│   └── functions/            # Edge Functions: quotes, quotes-daily, push
├── scripts/
│   └── rls-check.mjs         # Behavioral RLS proof against a live project
├── docs/                     # prd, arquitetura, esquema, formulas, fontes, custos-e-limites
├── .github/
│   ├── workflows/            # ci.yml, daily-quotes.yml, daily-push.yml
│   └── dependabot.yml
├── intent.md                 # Product intent — source of truth for decisions
├── CLAUDE.md / AGENTS.md     # Agent instructions: commands, conventions, MWG policy
└── REVIEW.md                 # Review pass definition (bugs, security, conformance)
```

## Financial engine

Brazilian **weighted average price** (not FIFO). Every rule is born as a failing Vitest test before the implementation exists.

| Rule | Behavior |
|---|---|
| Buy | Quantity and total cost increase |
| Sell | Quantity decreases; cost removed = average price × quantity sold; realized profit = net sell − cost; remaining average price unchanged |
| Dividend / JCP / FII income | Income only — neither quantity nor average price changes |
| Split / reverse split | Quantity × factor, average price ÷ factor (inverse for reverse) |
| Bonus | Quantity increases with zero cost (dilutes average price); brokerage differences are booked as adjustments |
| Transfer between own accounts | Paired by `transfer_pair_id` — outside income, expense and net-worth double counting |
| Net worth | Investments (market when quoted, otherwise cost + accrual — never both) + derived cash balances + other assets − liabilities. An investment account linked to the ledger counts **once** (`linkedAccountIds` guard) |
| Performance | **Modified Dietz** with dated flows, on cost basis — labeled an estimate, never presented as TWR |
| CDI comparison | Accumulated daily factor of BCB series 12 over the same window; missing days ⇒ the report says the comparison is incomplete |
| Fixed income | No market quote: value = principal corrected by the contracted indexer (CDI/IPCA/fixed) from BCB series. Government-bond mark-to-market is out of the MVP |

## Data model

Everything personal carries `user_id uuid references auth.users (id) on delete cascade` and RLS `auth.uid() = user_id`. Money is `numeric`, never float.

```mermaid
erDiagram
  auth_users ||--|| profiles : "preferences"
  auth_users ||--o{ accounts : "bank / brokerage"
  auth_users ||--o{ assets : "tickers, classes"
  auth_users ||--o{ ledger_entries : "buys, sells, income"
  auth_users ||--o{ bank_transactions : "statement rows"
  auth_users ||--o{ categories : "income / expense / transfer"
  auth_users ||--o{ other_assets : "property, vehicle"
  auth_users ||--o{ liabilities : "loans, mortgage, card"
  auth_users ||--o{ import_batches : "CSV / OFX runs"
  auth_users ||--o{ push_subscriptions : "VAPID endpoints"
  auth_users ||--o{ alert_rules : "daily, stale, concentration, due"

  accounts ||--o{ bank_transactions : "statement"
  accounts ||--o{ ledger_entries : "cash movement"
  assets ||--o{ ledger_entries : "positions from"
  categories ||--o{ bank_transactions : "categorize"
  import_batches ||--o{ bank_transactions : "imported rows"
  bank_transactions ||--o{ bank_transactions : "transfer_pair_id"
  ledger_entries ||--o{ ledger_entries : "transfer_pair_id"
```

Shared market tables (no `user_id`, read for authenticated, written only by Edge Functions except the documented BCB exception): `quote_cache`, `price_history`, `economic_series`, `provider_usage`.

Full schema notes: [`docs/esquema.md`](docs/esquema.md).

## Key flows

### Quote refresh (on demand + daily)

```mermaid
sequenceDiagram
  participant B as Browser (portfolio)
  participant Q as Edge Function quotes
  participant P as brapi / CoinGecko
  participant DB as quote_cache + provider_usage

  B->>Q: request symbols (JWT)
  Q->>DB: read cache (fresh ≤ 12h per symbol?)
  alt cache fresh
    Q-->>B: cached price (labeled delayed, fetched-at)
  else stale and under monthly cap (900)
    Q->>P: fetch (sequential — brapi free allows 1 call at a time)
    P-->>Q: price
    Q->>DB: upsert cache + increment provider_usage
    Q-->>B: price (labeled delayed, fetched-at)
  else over cap
    Q-->>B: cache only / manual-quote fallback
  end
```

Daily job (`daily-quotes.yml`, Mon–Fri 21:00 UTC) calls `quotes-daily` to complete stale symbols with whatever monthly budget remains.

### Daily alerts and Web Push

```mermaid
sequenceDiagram
  participant GH as GitHub Actions (cron 12:00 UTC)
  participant PF as Edge Function push
  participant DB as alert_rules + personal data
  participant S as push_subscriptions
  participant U as Browser (service worker)

  GH->>PF: invoke (secret key)
  PF->>DB: load enabled rules (daily_summary, stale_quote, concentration, due_soon)
  PF->>DB: compute facts from personal rows
  PF->>PF: evaluate each rule (one send per rule per day via last_sent_at)
  PF->>S: owner's subscriptions
  PF-->>U: one aggregated Web Push per user
  Note over U: No permission or no subscription?<br/>The alert stays visible in-app
```

The domain computes *what* to say; the Edge Function only sends. Dead endpoints (404/410) are deleted on send.

### Statement import (CSV / OFX)

```mermaid
flowchart LR
  A[User picks file] --> B[Parse in the browser<br/>local parser, size cap]
  B --> C[Map columns / detect OFX]
  C --> D{import_hash exists<br/>for this user?}
  D -->|no| E[Insert bank_transactions<br/>+ import_batch row]
  D -->|yes| F[Skip duplicate]
  E --> G[Derived balance updates<br/>opening_balance + Σ signed amounts]
```

No bank credentials ever leave the machine. Duplicate imports are impossible by the unique `(user_id, import_hash)` constraint.

### Account deletion (LGPD)

```mermaid
flowchart LR
  A["/ajustes → Excluir conta"] --> B[Type EXCLUIR to confirm<br/>validated on submit, focus first invalid]
  B --> C["rpc delete_account()<br/>security definer, auth.uid() only"]
  C --> D[DELETE auth.users row]
  D --> E[CASCADE: all 11 personal tables<br/>zero orphans]
  E --> F[signOut → /entrar]
```

Proven by `scripts/rls-check.mjs`: a seeded user is deleted across all 11 tables with zero residue, the stale JWT cannot recreate rows, and the password no longer signs in (58/58 checks against the hosted project).

## Key decisions

Every decision was closed in [`intent.md`](intent.md) **before any code**. The load-bearing ones:

| Decision | Why |
|---|---|
| React + Vite + shadcn + Recharts | Already covers UI and charts; a stray Vue mention was discarded. The engine is framework-agnostic, so swapping UI libs would not change the product |
| **No .NET / no API server** | Financial calculation is a pure TypeScript module under Vitest. No xUnit, EF Core or C# anywhere |
| No hosted backend | The browser talks to Supabase with the `anon` key; authorization **is** RLS |
| `decimal.js`, native `number` never in calculations | Money must not float. Ratio/threshold helpers are the only documented exceptions |
| Weighted average price, not FIFO | The Brazilian retail convention; matches brokerage statements |
| Modified Dietz on cost basis, never called TWR | Honest labeling while historical prices don't exist yet |
| Derived balances, no balance table | A balance table can diverge from the ledger; the ledger is the truth |
| Quotes only through Edge Functions | The brapi key never reaches the browser; cache + monthly cap (900) enforce the free tier |
| Manual-quote fallback | Without cache or provider, the form accepts a manual price — the app never blocks on a provider |
| Ibovespa by CSV only | No free official JSON exists; the MVP compares against real CDI and IPCA |
| PWA, not native app | Chrome install on Android, Home Screen on iPhone; no Play Store/App Store accounts |
| Web Push with project VAPID keys | The browser's own push service — no Firebase, no Apple developer account, no OneSignal |
| Assistant = computed facts, optional local Ollama | No cloud AI, no API keys; without Ollama the UI shows the facts package. Chrome-only built-in AI APIs stay out (no Firefox/Safari) |
| Zero cost, no card anywhere | Without a card, overage is never charged: the resource stops or the project pauses |
| MWG Baseline Widely available | iPhone is in the audience; no `.mwgrc` `newly`/`limited` targets, no polyfills, short fallbacks only |
| RPI on GitHub | Research → Plan → Implement → Review with a human at every gate; one `status:ready` issue at a time; no paid model in CI |
| LGPD export + cascade deletion | One `delete from auth.users` cascades every personal table; export is in `/ajustes` |

## Zero-cost providers

Full registry with the six checks (plan, limits, card, overage, allowed use, what survives without an upgrade): [`docs/custos-e-limites.md`](docs/custos-e-limites.md).

| Provider | Free tier | App's guardrail |
|---|---|---|
| Supabase | 500 MB DB, 500k edge invocations, pauses when idle | Quota-aware functions; project pauses, never bills |
| Cloudflare Pages | Static SPA | No paid add-ons |
| GitHub Actions | Public-repo minutes | Daily jobs are cron-limited; abort if internal quota bursts |
| Codecov | Developer, public repo | 80% line gate on every PR |
| brapi | 1,000 req/month, 1 ticker/call, ~30 min delayed | Internal cap **900**, 12 h per symbol, sequential calls |
| BCB SGS | Keyless: CDI 12, IPCA 433, Selic 432, PTAX 1 | Fetch missing ranges only, persist once |
| CoinGecko | Demo key, 100 req/min | Server-side key + mandatory cache |
| Web Push | Browser's own service + VAPID | A few messages/day, computed alerts only |
| Ollama | On the user's machine | Optional, `localhost` only, off by default |

## Security and LGPD

- **RLS everywhere.** Every personal table is owner-only; `scripts/rls-check.mjs` proves it behaviorally (cross-user reads blocked, anon blocked, RPCs guarded, cascade deletion verified) against a live project.
- **Secrets.** `service_role` / `sb_secret_`, the brapi key, the VAPID private key and the Codecov token live only in Supabase/Actions secrets. CI greps `apps/web` and fails on any literal.
- **Headers.** `apps/web/public/_headers` sets CSP, HSTS, `nosniff`, `Referrer-Policy`, `frame-ancestors 'none'`.
- **Supply chain.** Actions pinned by SHA, `npm audit` in CI, Dependabot weekly, secret scanning + push protection on, `.env` never committed.
- **Auth.** Supabase Auth only; the app stores no password; generic on-screen errors.
- **LGPD.** Data export and account deletion with full cascade; no third-party analytics; statements carry no passwords, tokens or full account numbers (last 4 digits at most).

## Getting started

**Prerequisites:** Node.js ≥ 22, [Corepack](https://nodejs.org/api/corepack.html) (for `pnpm`), the [Supabase CLI](https://supabase.com/docs/guides/cli), git.

```bash
# 1. Clone
git clone https://github.com/wendreof/WealthTrack.git
cd WealthTrack

# 2. Install dependencies (pnpm comes via Corepack — it is not on PATH globally)
corepack pnpm install

# 3. Environment — copy the template and fill in your Supabase project
cp apps/web/.env.example apps/web/.env.local
#    VITE_SUPABASE_URL=https://<project>.supabase.co
#    VITE_SUPABASE_ANON_KEY=sb_publishable_...   (publishable key — safe in the browser)

# 4. Database — either
#    a) hosted: supabase db push --remote --yes   (applies supabase/migrations/)
#    b) local:  supabase start && supabase db push

# 5. Run the app
corepack pnpm dev            # Vite dev server (apps/web)

# 6. Verify everything
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm test           # 313 tests, 80% line-coverage floor
corepack pnpm build
```

Local development needs no `docker-compose` API — Supabase CLI + Vite is the whole loop.

## Commands

Run from the repository root with Corepack:

| Command | What it does |
|---|---|
| `corepack pnpm install` | Install all workspace dependencies |
| `corepack pnpm dev` | Vite dev server for `apps/web` |
| `corepack pnpm test` | domain + imports + web Vitest suites (coverage floor 80%) |
| `corepack pnpm typecheck` | `tsc --noEmit` across the workspace |
| `corepack pnpm lint` | ESLint across the workspace |
| `corepack pnpm build` | Production build of the SPA |
| `corepack pnpm exec playwright test` | E2E smoke tests (run inside `apps/web`, preview on port **4174**) |
| `node scripts/rls-check.mjs` | Behavioral RLS proof against a live Supabase project |

## Testing and quality gates

| Gate | Tool | Rule |
|---|---|---|
| Unit + integration | Vitest (`packages/domain`, `packages/imports`, `apps/web`) | Every financial rule born red first; **line coverage ≥ 80%** enforced before upload; Codecov status required to merge |
| E2E | Playwright | Unauthenticated redirect smoke on every route; authenticated flow runs only when `E2E_USER_EMAIL`/`E2E_USER_PASSWORD` are set (locally), port 4174 |
| RLS behavior | `scripts/rls-check.mjs` | 58 checks: owner-only reads, anon denied, integrity triggers, seeded cross-table cascade deletion, ghost-insert rejection |
| Secrets | CI grep step | Fails if `service_role`, `sb_secret_`, `BRAPI_API_KEY` or `COINGECKO_API_KEY` appear in `apps/web` |
| Static analysis | `pnpm typecheck` + `pnpm lint` | 0 errors; pre-existing warnings tracked |
| Web platform | Modern Web Guidance | Search + retrieve before any HTML/CSS/screen JS; volatile APIs gated off (`.mwgrc` = telemetry only) |

## CI/CD

```mermaid
flowchart TB
  subgraph triggers [Triggers]
    PR[pull_request]
    PUSH[push to main / develop]
    D1[schedule: daily-quotes<br/>Mon–Fri 21:00 UTC]
    D2[schedule: daily-push<br/>daily 12:00 UTC]
  end

  subgraph ci [ci.yml — check job]
    I[pnpm install --frozen-lockfile] --> TC[typecheck]
    TC --> L[lint]
    L --> T[test + coverage]
    T --> S[secrets grep gate]
    S --> B[build]
    B --> PW[Playwright smoke]
    PW --> E["evidence branch push<br/>(retry ×3 on ref lock)"]
    E --> C[Codecov ≥ 80%]
  end

  PR --> I
  PUSH --> I
  D1 -->|curl with SUPABASE_SECRET_KEY| Q[quotes-daily edge function]
  D2 -->|curl with SUPABASE_SECRET_KEY| P[push edge function]
```

- **PR flow:** `develop` → PR → `main`; merge with a merge commit; `develop` fast-forwards to the merge commit. Evidence comments (test results, screenshots) are posted on issues and PRs.
- **Deploy:** a merge to `main` that passes every gate runs a final `deploy` job — builds the SPA and runs `wrangler pages deploy` into the existing Cloudflare Pages project. Without `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID` secrets it warns and skips (same pattern as the daily jobs).
- **Daily jobs** are quota guards by construction: they run at most once/day and warn-and-skip when `SUPABASE_SECRET_KEY` is absent.
- **Dependabot:** weekly grouped npm + Actions PRs; patches that pass CI, audit and coverage may auto-merge; minors/majors wait for a human.

## PWA and notifications

- `manifest.webmanifest`, icons and a service worker land with the app; the worker **precaches only HTML/CSS/JS** — Supabase data is never cached.
- Install: Chrome prompt on Android; Share → *Add to Home Screen* on iPhone. HTTPS comes from Cloudflare Pages.
- Push: Web Push protocol with project VAPID keys (public key in the frontend, private key only in the Edge Function secret). iOS 16.4+ requires the Home Screen install first.
- Without permission or a subscription, alerts stay visible in-app — nothing is lost.

## Development workflow

The RPI cycle (Research → Plan → Implement → Review) runs on GitHub Issues with a human at every gate:

```mermaid
flowchart LR
  R[Research<br/>problem, risks, GO/NO-GO] -->|human GO| P[Plan<br/>acceptance + files + test]
  P -->|human: status:ready| I[Implement<br/>one ready issue at a time<br/>PR cites Closes #n]
  I --> V[Review<br/>human checks behavior]
  V -->|merge| D[Done<br/>issue closed, develop ff'd]
  D -.->|finding changes the plan| R
```

- Code only starts on an issue with `status:ready`, in the current phase.
- Each step stays green in Vitest before the next; a finding that changes the plan goes back to Research/Plan instead of widening the diff.
- Labels: `status:research|plan|ready`, `type:feature|bug|chore`. Milestones = the five MVP phases.

## Documentation

| Document | Contents |
|---|---|
| [`intent.md`](intent.md) | Product intent, closed decisions, MVP phases, RPI method |
| [`docs/prd.md`](docs/prd.md) | Problem, outcome, users, limits, routes, phases |
| [`docs/arquitetura.md`](docs/arquitetura.md) | Architecture diagram and delivery boundaries |
| [`docs/esquema.md`](docs/esquema.md) | Postgres schema, RLS, indexes, derived values |
| [`docs/formulas.md`](docs/formulas.md) | Average price, net worth, Dietz, CDI, fixed income |
| [`docs/fontes.md`](docs/fontes.md) | Data sources and their free-tier limits |
| [`docs/custos-e-limites.md`](docs/custos-e-limites.md) | Cost registry — six checks per provider |
| [`CLAUDE.md`](CLAUDE.md) / [`AGENTS.md`](AGENTS.md) | Agent conventions, commands, MWG policy |
| [`REVIEW.md`](REVIEW.md) | Review passes: bugs, security, conformance |

## Out of MVP

Explicitly out of scope (by decision, not oversight): Open Finance, realtime quotes, live price alerts, automatic Ibovespa, market income history, Treasury mark-to-market, native store apps, any paid provider plan.

---

*Built with the [AI-native SDLC playbook](https://academy.claude.com/courses/ai-native-sdlc-playbook) — humans keep judgment; nothing that calls a paid model runs in CI.*
