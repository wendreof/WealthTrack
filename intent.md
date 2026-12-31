# WealthTrack — technical decisions (before any code)

Define WealthTrack as a personal app in React hosted on Cloudflare Pages, with Postgres, Auth and RLS on Supabase Free, and a financial engine in tested TypeScript locally. No .NET, no paid API and no service that charges overage.

This document is the `intent.md` of the [AI-native SDLC playbook](https://academy.claude.com/courses/ai-native-sdlc-playbook). It says what is wanted, why, and within which limits. The application does not start at this stage.

- **Problem.** Track investments — portfolio, imported statements, results — in one place, at zero monthly cost.
- **Outcome.** Portfolio with average price and Dietz, B3 statement import (Excel), charts and an assistant that only states computed facts.
- **Who uses it.** One person, in the browser and the installed app, pt-BR UI and BRL.
- **Limits.** Free services without a card, data isolated by RLS, delayed quotes when the source delays, line coverage above 80%.
- **Open.** The decisions below close the design. Whatever a phase has not detailed yet becomes an issue, not code.

## Next steps

- The public GitHub repository is created by the project owner. The agent does not create the remote.
- Record in `docs/` the PRD, architecture, cost registry, data sources, Postgres schema and engine formulas.
- After the docs: Vite + Tailwind + shadcn monorepo, local Supabase, Auth, migrations with RLS, installable PWA, `CLAUDE.md`, `AGENTS.md`, `REVIEW.md`, `.mwgrc`, `_headers`, public repository and static deploy on Cloudflare Pages.

## Decisions that close briefing contradictions

- Frontend is **React + TypeScript + Vite + Tailwind + shadcn/ui + Recharts**. A stray mention of Vue is discarded. React stays because shadcn/ui and Recharts already cover the interface and charts. The financial engine is pure TypeScript and does not depend on the framework. SvelteKit or Vue would swap those two libraries without changing the product.
- **There is no ASP.NET Core API.** Financial calculation lives in a pure TypeScript module, tested with Vitest (TDD). No xUnit, EF Core or C# projects.
- There is no hosted traditional backend. The browser talks to Supabase with the `anon` key. The `service_role` key exists only in an Edge Function and in GitHub Actions.
- Allowed hosting: **Cloudflare Pages** (site), **Supabase Free** (data, auth, RLS, Edge Functions), **GitHub Actions** (CI and one short daily job). Vercel stays out: Hobby is personal/non-commercial use only, and a second host adds nothing without .NET.
- Cloudflare Workers do not replace Postgres nor hold a market secret in the MVP. Pages publishes the SPA. Quote proxy, if the key cannot go to the browser, is a Supabase Edge Function.

## Zero cost — limits the design respects

Register no card and enable no paid plan anywhere. Without a card, overage is never charged: the resource stops or the project pauses.

- **Supabase Free:** 2 active projects, 500 MB DB, 5 GB egress, 1 GB storage, 50k MAUs, 500k Edge Function invocations. Project pauses after about 1 week idle and can be restored within 1 year. No automatic backup.
- **Cloudflare Pages:** static site on the free plan. No paid add-on (Images, paid Workers, Stream).
- **GitHub Actions:** private repos have a monthly minutes quota; the quote job runs at most once a day and aborts if the internal quota bursts.
- **Codecov Developer plan:** R$ 0. The GitHub repo is public, so coverage uploads are unlimited. No card and no Team or Pro plan.
- **brapi Free plan:** R$ 0, no card, 1,000 requests/month, 1 ticker per call, about 30 minutes delayed, daily history up to 3 months. Dividends, FX, crypto and macro are **not** on this plan.
- **Central Bank SGS:** free, no key. CDI series 12, IPCA 433, Selic target 432, PTAX 1. Dates `DD/MM/YYYY`, values as strings.
- **Public CoinGecko:** crypto, no key, per-minute limit. Cache mandatory.
- **Ibovespa:** there is no equivalent free official JSON like SGS. The MVP compares against real CDI and IPCA. Ibovespa enters by manual CSV series import. The UI never calls it realtime.
- **Ollama:** optional, on the user's machine. When off, the assistant shows the computed facts package without calling any AI API.
- Open Finance stays out. No free aggregator meets consent and zero cost at once.
- **Web Push with VAPID keys** generated in the project. The push service is the browser's own (Chrome, Firefox, Safari). No Firebase, no Apple developer account and no OneSignal. The closed app receives only what the Edge Function sends within the Supabase quota.

Each provider goes through a registry in `docs/custos-e-limites.md` with the briefing's 6 checks (free plan, limits, card, overage, allowed use, what keeps working without an upgrade).

## Architecture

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

- The financial module imports no Supabase, React or `fetch`. It receives decimal numbers and returns positions, average price, result and Dietz.
- Money and quantity use `decimal.js` (MIT). Native `number` never enters calculation.
- Stock and crypto quotes go through the Edge Function, which stores cache and usage counts. The browser reads only the cache.
- CDI, IPCA, Selic and PTAX are requested by the browser directly from BCB (CORS open) and persisted in Postgres so the series is not re-requested.
- A delayed price is labeled delayed. Without cache and provider, the form accepts a manual quote.

## Installable app and notifications

The site is a PWA. On Android, Chrome offers to install. On iPhone the user adds it to the Home Screen from Safari. There is no Play Store or App Store app.

- `manifest.webmanifest`, icons and service worker land in phase 1. The worker precaches only HTML, CSS and JS. Supabase data is never cached.
- HTTPS comes from Cloudflare Pages, a requirement for install and push.
- Push uses the Web Push protocol and VAPID keys. The public key goes in the frontend. The private one lives only in the Edge Function secret.
- The browser stores the subscription in `push_subscriptions` (endpoint and keys), RLS per user.
- MVP trigger: a daily job (GitHub Actions calls the Edge Function) evaluates alerts already computed by the domain and sends few messages. Examples: account due soon, stale manual quote, concentration above the limit, daily summary. No live price alert. The free brapi cannot sustain it, and the data is delayed.
- On iPhone push works only after Home Screen install with permission granted (iOS 16.4 or newer). On desktop, Chrome, Edge, Firefox and recent Safari receive the same channel.
- Without permission, or without a subscription, the alert stays visible in-app.

## Interface and the web platform

The UI follows [GoogleChrome/modern-web-guidance](https://github.com/googlechrome/modern-web-guidance). Before writing HTML, CSS or screen JavaScript, the agent searches and retrieves the guide for that pattern (`npx modern-web-guidance@latest search` and `retrieve`). The CLI is local, keyless and free. Node.js 22 or newer.

- Browser target: **Baseline Widely available**. iPhone is in the audience, so the project never uses `.mwgrc` with a `newly` or `limited` target, because that drops the fallbacks.
- `.mwgrc` at the root only disables telemetry (`"telemetry": false`). Origin trials and volatile APIs stay off.
- `AGENTS.md` records this policy: Widely available feature without polyfill; newer feature only with the guide's short fallback (under 50 lines) or feature detection. Push and PWA install are detected. Without support, the alert stays in-app.
- The guides are pure HTML, CSS and JS. In React they become the equivalent native element (`dialog`, `popover`, form validation, table) instead of a JS-only widget. Tailwind and shadcn stay, adjusted when the guide asks for the platform.
- Built-in Chrome AI APIs (translation, summarization) stay out of the assistant. They do not work on Firefox or Safari and do not compute net worth. The assistant remains the facts package, with optional Ollama on the user's machine.

## Financial engine (MVP rules)

Brazilian weighted average price, not FIFO.

- Buy: increases quantity and total cost.
- Sell: reduces quantity; cost removed = average price × quantity sold; realized profit = net of the sell − that cost. The average price of the remaining shares does not change.
- Dividend, JCP and FII income: income; they change neither quantity nor average price.
- Split: quantity rises by the factor, average price falls by the same factor.
- Reverse split: the inverse.
- Bonus in the MVP: increases quantity with zero additional cost (dilutes the average price). If the brokerage statement differs, the user books an adjustment.
- Transfer between own accounts: pair with the same id, outside income, expense and double counting in net worth.
- Net worth = market value of investments + bank balances + other assets − liabilities. Invested value is never added again.
- MVP performance: modified Dietz over the period, with dated contributions and withdrawals. Never present this calculation as TWR.
- CDI comparison: accumulated daily factor of series 12 over the same window (`product of 1 + rate/100`). If a day is missing from the series, the report says the comparison is incomplete.
- Fixed income: no market quote. Value = principal corrected by the contracted indexer (CDI, IPCA or fixed) from BCB series. Mark-to-market of government bonds is out of the MVP.

These rules are born as failing Vitest tests before the implementation.

## Postgres model

Everything personal has `user_id uuid references auth.users` and RLS `auth.uid() = user_id`. Shared market data (quotes, series) is read for authenticated users and written only by the Edge Function.

- `profiles` — preferences (locale pt-BR, currency BRL).
- `accounts` — bank or brokerage account: name, institution, currency, type. No full number; at most the optional last 4 digits.
- `assets` — ticker, name, class (`stock_br`, `bdr`, `etf`, `fii`, `fixed_income`, `crypto`, `other`), currency, price mode (`market`, `manual`, `calculated`). Fixed income stores indexer, rate and maturity in dedicated columns.
- `ledger_entries` — ledger: buy, sell, dividend, JCP, FII income, bonus, split, reverse split, fee, adjustment. Quantity, price, fees, date, `asset_id`. `numeric`, never float.
- `bank_transactions` — date, signed amount, description, category, `account_id`, `transfer_pair_id`, unique import hash per user.
- `categories` — income, expense or transfer.
- `other_assets` and `liabilities` — off-portfolio net worth and liabilities, with balance and date.
- `import_batches` — CSV/OFX, source, count, errors.
- `quote_cache` — symbol, instant, price, source, stale flag.
- `price_history` — symbol, day, close, source. Unique `(symbol, day, source)`.
- `economic_series` — SGS code, day, value.
- `provider_usage` — provider, month, count. The Edge Function refuses the call when the month hits the configured cap (brapi: 900, headroom below 1,000).
- `push_subscriptions` — endpoint, p256dh and auth keys, created at. RLS per user. The endpoint never leaves the DB to another user's client.
- `alert_rules` — type (due date, stale quote, concentration, daily summary), threshold and preferred time. The domain evaluates; the Edge Function only sends.
- `assistant_facts` is not a table. The facts package is computed on the fly and never sent to an external service, except Ollama on `localhost` when the user enables it.

Minimum indexes: `(user_id, occurred_on)` on ledger and statement; `(user_id, asset_id)` on the ledger; unique import hash; `(symbol, day)` on history.

Position, average price and net worth are derived. There is no balance table that can diverge from the ledger. The UI may memoize the result in memory.

## Sources and what stays manual

- Quote update: Edge Function + cache, on demand when opening the portfolio, at most once per symbol every 12 hours. The daily job only completes stale symbols, stopping at the cap.
- Long history beyond 3 months: CSV import. The free brapi does not cover it.
- Income received: the user's ledger. Stock income history has no free source on the chosen plan.
- Crypto: CoinGecko with cache. Without cache, manual price.
- Statements: CSV and OFX in the browser (local parser). No bank credentials.

## Interface and navigation

Dark mode by default, black/gray/green, sidebar, pt-BR, BRL.

**Investments-first (owner, 2026-12-31).** The focus is investments. `/contas`, `/contas/:id` and `/patrimonio` stay built but leave the nav and redirect to `/`. `/importar` is the B3 investments import surface: the Excel exports are the supported path (movimentação + negociação), the PDF extrato is a future issue. Bank CSV/OFX input stays hidden for now.

- `/entrar` — Supabase Auth (email).
- `/` — net worth, invested, balance, month/year/all-time result, chart, classes, CDI and IPCA.
- `/carteira` and `/carteira/:id` — position, average price, market, result, weight, chart, asset entries.
- `/operacoes` — ledger with filters.
- `/contas` and `/contas/:id` — balances, statement, categories, simple recurrence (same description and near value across consecutive months). Hidden per investments-first.
- `/patrimonio` — composition and evolution, including liabilities. Hidden per investments-first.
- `/importar` — B3 statement import (Excel).
- `/assistente` — closed questions in the MVP (portfolio, dividends, annual result, classes, largest expenses, CDI, concentration). Answer = computed facts + text only if local Ollama answers. Without a fact, the UI says the data is missing.
- `/ajustes` — request cap, last sync, export data, install the app, notification permission and alert rules.

## Directories

- `apps/web` — Vite, pages, shadcn components, Supabase calls, manifest and service worker. No average-price rule here.
- `packages/domain` — entities, average price, Dietz, allocation, fixed income, tests.
- `packages/imports` — pure CSV and OFX, tested.
- `supabase/migrations` — SQL, RLS, indexes.
- `supabase/functions/quotes` — proxy and cache.
- `supabase/functions/push` — sends Web Push to the user's subscriptions. Computes no financial rule.
- `supabase/seed` — empty of market data; no fake ticker presented as real.
- `docs/` — this PRD, architecture, costs, sources, formula glossary.
- `.github/dependabot.yml` — weekly npm and Actions updates.
- `.github/workflows` — typecheck, lint, Vitest with coverage, `npm audit`, Codecov upload, build, and the issues/Dependabot flow. Actions pinned by SHA. Playwright waits for the login flow.
- `apps/web/public/_headers` — Cloudflare Pages security headers.
- `codecov.yml` — project status on GitHub with an 80% line target. The check is required on the PR.
- `docker-compose` does not bring up an API. Local dev is Supabase CLI + `npm run dev`.

## Security

The code is public. Financial data is not. The implementation guide is [DarkMatterNet/web-security-skills](https://github.com/DarkMatterNet/web-security-skills) (OWASP Top 10:2025 and API Security Top 10:2023). Each feature cites the control that protects it. Open code does not replace RLS.

- **Access.** RLS on every personal table. Test: user A cannot read or change user B's row, even knowing the id. The Edge Function uses `service_role` only server-side and filters by the JWT `sub`.
- **Configuration.** `public/_headers` on Cloudflare Pages: CSP, HSTS, `X-Content-Type-Options: nosniff`, `Referrer-Policy` and `frame-ancestors 'none'`. No wildcard CORS with credentials.
- **Crypto and secrets.** The `anon` key ships in the frontend and is documented as public. `service_role`, the brapi key, the VAPID private key and the Codecov token live in Supabase, Cloudflare or Actions secrets. The build fails if `service_role` appears in `apps/web`. The session stays in the Supabase client because there is no server to set an `httpOnly` cookie. The JWT is short-lived and authorization is the RLS.
- **Injection.** Queries only through the Supabase client or parameterized SQL. Zod at the edge and again before saving. No `dangerouslySetInnerHTML`. CSV and OFX are data, with a size cap, and are never executed.
- **Supply chain.** Actions pinned by SHA. `npm audit` in CI. Dependabot on the public repo, with the flow below. GitHub secret scanning and push protection on. `.env` out of git. `.env.example` with variable names only.
- **Design.** Abuse cases in tests: giant import, bursting the brapi quota, reading another user's entry by id.
- **Authentication.** Supabase Auth only. The app stores no password.
- **Logging.** `import_batches` plus `created_at`/`updated_at`. Logs without statement descriptions, tokens or keys. Per-line logging deferred so as not to burn the 500 MB.
- **Failure.** Without a valid session, the operation stops. Generic on-screen error.
- **LGPD.** Export and account deletion, with cascade of the user's tables. No third-party analytics. Banking data carries no password, token or full number. Supabase TLS.

## MVP in phases (after this document is in the repo)

1. **Foundation** — monorepo, Vite, Tailwind, shadcn, dark theme, local Supabase, Auth, migrations with RLS, installable PWA, `CLAUDE.md`, `AGENTS.md`, `REVIEW.md`, `.mwgrc`, `_headers`, public repo with secret scanning, Pages live with the login screen.
2. **Investments** — asset, ledger, tested average price, portfolio, asset page, dashboard with chart. Quotes still manual.
3. **Market** — Edge Function, cache, brapi cap, BCB, stale label, Dietz versus CDI/IPCA.
4. **Banks and net worth** — CSV, OFX, categories, paired transfers, cash flow, liabilities.
5. **Assistant and push** — question router over the facts package; optional Ollama; domain-computed alerts; Web Push subscription and daily send via Edge Function.

Out of MVP: Open Finance, realtime, live quote alerts, automatic Ibovespa, market income, Treasury mark-to-market, native app (Play Store or App Store), any paid provider plan.

## AI-native cycle

The cycle follows the [AI-native SDLC playbook](https://academy.claude.com/courses/ai-native-sdlc-playbook). The RPI below is each issue's movement inside that cycle. Humans keep judgment. Nothing that calls a paid model enters CI.

- **Plan.** `intent.md` is the product intent. A new idea becomes an issue and, if large, a short `intent.md` on the branch.
- **Design.** With GO, the issue gains `spec.md`: requirements, design and risk points. The security and web-platform skills bound that text.
- **Build.** The session starts in plan mode. The approved plan is committed as `plan.md` before code. `CLAUDE.md` at the root fits one page: commands, conventions, architecture and repeated mistakes. `AGENTS.md` points at it. Policy skills live in `.claude/skills/`. A mistake repeated twice enters `CLAUDE.md`.
- **Test.** The feedback loop is Vitest, 80% coverage, the build and `npm audit`. The session only presents work with those commands green. Model-calling evals stay out. The test suite is the deterministic eval and runs again when `CLAUDE.md`, skills or hooks change.
- **Deploy.** `REVIEW.md` defines three passes: bugs, security and conformance with `spec.md` and `plan.md`. An Important finding breaks behavior, leaks data or breaches policy. At most five nits. A human reviews financial calculation, authentication, RLS and secrets. Merging requires that approval. A deploy hook to Cloudflare or Supabase stops and waits for the human. No auto mode before the accepted `plan.md`.
- **Maintain.** A burst brapi quota, coverage or Actions minutes opens a new issue and the cycle restarts. No paid on-call and no agent fixing production alone.

Local hooks, fast, no network: they block `.env` and `service_role` in the frontend, and run the formatter on the edited file. The full suite stays in CI, not in the hook.

## RPI method on GitHub

The project board is GitHub. Issues, Milestones and a Project on the free plan replace Jira, Trello and any other tracker. None of that charges on the public repo.

Each delivery goes through Research, Plan and Implement, with a human at the gate. A pipeline that calls a paid model alone stays out.

- **Research.** The issue describes the problem, what exists, the risks and the open decisions. No code. The human answers GO or NO-GO on the issue.
- **Plan.** With GO, the issue gains acceptance criteria, expected files and the test that proves the phase. No code. The human applies the `status:ready` label.
- **Implement.** Only one `status:ready` issue at a time. The PR cites `Closes #n`. Each step stays green in Vitest before the next. If a finding changes the plan, go back to Research or Plan instead of widening the diff.
- **Review.** Implemented is not accepted. The human checks the behavior. The merge closes the issue.

Milestones are the five MVP phases. The Project has Research, Plan, Ready, In progress, Review and Done statuses. Minimum labels: `status:research`, `status:plan`, `status:ready`, `type:feature`, `type:bug`, `type:chore`.

`intent.md` remains the product intent. Issues are the sliced work. An issue template carries the Research, Plan, acceptance and test sections.

The board moves on its own, with Actions and native GitHub Project automations. No paid app enters this flow.

- New issue enters the Project as Research and gets `status:research` when no status label came from the template.
- A GO comment moves it to Plan. The `status:ready` label requires the acceptance and test sections filled in. If missing, an Action removes the label and comments what is missing.
- A PR with `Closes #n` moves the issue to In progress. Merge moves it to Done and closes the issue.
- `status:ready` does not trigger a coding agent. The human still asks for the implementation.

Dependabot, once a week, opens grouped PRs for npm and Actions.

- A patch that passes CI, `npm audit` and 80% coverage gets native GitHub auto-merge.
- Minor and major stay open for review. An Action comments the changelog and does not merge.
- Those PRs enter the Project as Review, with `type:chore`. They skip Research.

## Criterion to start coding

Code only starts on an issue with `status:ready`, and only in the current phase. Each financial rule is born red in Vitest, turns green with the minimum, and only then gains a screen.

Line coverage above 80% is mandatory on every PR.

- Vitest measures `packages/domain`, `packages/imports` and `apps/web` logic. Generated files, configuration and shadcn primitives stay out.
- The workflow fails if line coverage drops below 80%, before the upload.
- The report goes up to Codecov. GitHub requires the Codecov status green to merge.
- The Codecov token lives in the Actions secret. It never enters the frontend bundle.
- The financial domain stays covered rule by rule. The 80% floor is the project minimum, not the target for average price or Dietz.
