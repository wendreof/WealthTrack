# Data sources

None of these sources is called in phase 1.

## Stocks

brapi Free plan, Edge Function only (verified 2026-12-21, brapi.dev pricing + auth docs): 1,000 requests/month, 1 asset per request, data refreshed every 30 minutes, no card. Free plan allows **1 simultaneous request account-wide** — calls must be sequential. Quota renews on the account billing-cycle date (not the 1st); responses carry `RateLimit-Limit/Remaining/Reset` headers. The free key is required for almost all tickers and goes in the `Authorization: Bearer` header (never `?token=` in URLs or logs). At most once per symbol every 12 hours when opening the portfolio. The daily job only completes stale symbols and stops at the cap (900/month). History beyond 3 months comes in by CSV. The UI always labels the price delayed with its fetched-at time.

## Economic series

Central Bank SGS, straight from the browser (`access-control-allow-origin: *` on the data host), persisted in `economic_series`. CDI 12, IPCA 433, Selic target 432, PTAX 1. Daily-series queries must carry `dataInicial` and are capped at 10-year windows; fetch only missing ranges (undocumented rate limit). BCB launched a new SGS platform on 2026-12-15 and retires SOAP on 2027-01-15, moving automated integrations to an OData API — the legacy JSON endpoint still answered on 2026-12-21, but its lifespan is unconfirmed, so the ingestion tracer starts with an endpoint spike.

Ibovespa has no equivalent free official JSON. The MVP compares against CDI and IPCA. Ibovespa enters by CSV and the UI never calls it realtime.

## Crypto

CoinGecko Demo plan (free account/key, server-side only), cached in the Edge Function. The keyless public API (~5 calls/min per IP, shared) is not recommended for production by CoinGecko itself and must not be the design assumption. Demo: 100 calls/min, 10k credits/month, attribution required. Without key or cache, manual price.

## Income

The user's ledger. The chosen free plan carries no stock income history.

## Statements

CSV and OFX in the browser. Local parser. No bank credentials. Open Finance stays out.

## Manual

Without cache and provider, the form accepts a manual quote. Fixed income has no market quote: the value is the principal corrected by the contracted indexer.
