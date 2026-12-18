# Data sources

None of these sources is called in phase 1.

## Stocks

brapi Free plan, Edge Function only. At most once per symbol every 12 hours when opening the portfolio. The daily job only completes stale symbols and stops at the cap (900/month). History beyond 3 months comes in by CSV. About 30 minutes delayed, labeled in the UI.

## Economic series

Central Bank SGS, straight from the browser (CORS open), persisted in `economic_series`. CDI 12, IPCA 433, Selic target 432, PTAX 1.

Ibovespa has no equivalent free official JSON. The MVP compares against CDI and IPCA. Ibovespa enters by CSV and the UI never calls it realtime.

## Crypto

Public CoinGecko, cached in the Edge Function. Without cache, manual price.

## Income

The user's ledger. The chosen free plan carries no stock income history.

## Statements

CSV and OFX in the browser. Local parser. No bank credentials. Open Finance stays out.

## Manual

Without cache and provider, the form accepts a manual quote. Fixed income has no market quote: the value is the principal corrected by the contracted indexer.
