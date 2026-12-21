# Costs and limits

No service takes a card or a paid plan. Without a card, overage is never charged: the resource stops or the project pauses.

Each block has the six checks: free plan, limits, card, overage, allowed use, what keeps working without an upgrade.

## Supabase

- Free plan: Free.
- Limits: 2 projects, 500 MB DB, 5 GB egress, 1 GB storage, 50k MAUs, 500k Edge Function invocations. Pauses after about 1 week idle. Restorable within 1 year. No automatic backup.
- Card: no.
- Overage: never charged. The project pauses.
- Allowed use: Postgres, Auth, RLS, Edge Functions.
- Without upgrade: same resources, within quota. No automatic backup.

## Cloudflare Pages

- Free plan: Free.
- Limits: static site. No Images, paid Workers or Stream.
- Card: no.
- Overage: never charged. Paid add-ons stay off.
- Allowed use: publish the SPA.
- Without upgrade: the static site keeps running. No paid add-on.

## GitHub Actions

- Free plan: public repository.
- Limits: private repos have a monthly minutes quota. The quote job, when it exists, runs at most once a day and aborts if the internal quota bursts.
- Card: no.
- Overage: never buys minutes.
- Allowed use: typecheck, lint, test, build, Dependabot.
- Without upgrade: public-repo CI keeps running. The daily job stops if the internal quota bursts.

## Codecov

- Free plan: Developer, public repo.
- Limits: unlimited coverage uploads on public repos.
- Card: no. No Team or Pro plan.
- Overage: never charged.
- Allowed use: coverage status on the PR, 80% line target.
- Without upgrade: public upload keeps running. The token lives only in the Actions secret.

## brapi

- Free plan: Free.
- Limits: 1,000 requests/month (renews on the billing-cycle date, not the 1st), 1 ticker per call, **1 simultaneous request**, data refreshed every 30 minutes, daily history up to 3 months. Free key required for almost all tickers (Authorization header). The app's internal cap is 900.
- Card: no.
- Overage: the call is refused at the cap. No quota purchase.
- Allowed use: delayed stock quotes. Dividends, FX, crypto and macro are not on this plan.
- Without upgrade: manual quote and stored cache. Long history only by CSV.

## Central Bank SGS

- Free plan: public API.
- Limits: no key. Series CDI 12, IPCA 433, Selic target 432, PTAX 1. Dates `DD/MM/YYYY`, values as strings. Daily queries require a start date and are capped at 10-year windows. Platform migration Dec 2026 (OData API announced; legacy JSON endpoint status to confirm in the Phase 3 tracer).
- Card: no.
- Overage: no paid plan exists in this design.
- Allowed use: economic series, persisted locally so the series is not re-requested.
- Without upgrade: the same API.

## CoinGecko

- Free plan: Demo (free account/key; attribution required).
- Limits: 100 calls/min, 10k credits/month. The keyless API (~5/min per shared IP) is not production-suitable per CoinGecko. Cache mandatory; key lives only in the Edge Function secret.
- Card: no.
- Overage: never charged. Without cache, manual price.
- Allowed use: crypto price, with cache.
- Without upgrade: manual price and cached price.

## Web Push

- Free plan: the browser's own push service (Chrome, Firefox, Safari).
- Limits: project VAPID keys. No Firebase, no Apple developer account, no OneSignal. Sending fits the Supabase Edge Function quota. On iPhone only after Home Screen install, iOS 16.4 or newer.
- Card: no.
- Overage: stops when the Supabase quota ends.
- Allowed use: already-computed alerts, a few messages a day. No live price alert.
- Without upgrade: the alert stays visible in-app.

## Ollama

- Free plan: on the user's machine.
- Limits: optional. When off, no call.
- Card: no.
- Overage: no paid service involved.
- Allowed use: text over the facts package, `localhost` only.
- Without upgrade: the UI shows the computed facts.
