# Postgres schema

Everything personal has `user_id uuid references auth.users` and RLS `auth.uid() = user_id`. Shared market data is read for authenticated users and written only by the Edge Function. Money is `numeric`, never float.

Phase 1 migrates only `profiles`. The rest is documented for later phases.

## profiles (phase 1)

Preferences: `locale` pt-BR, `currency` BRL. One row per user.

## Personal (later phases)

- `accounts` — name, institution, currency, type. At most the last 4 digits.
- `assets` — ticker, name, class (`stock_br`, `bdr`, `etf`, `fii`, `fixed_income`, `crypto`, `other`), currency, price mode (`market`, `manual`, `calculated`). Fixed income stores indexer, rate and maturity. Crypto stores `coingecko_id` (Phase 3).
- `ledger_entries` — buy, sell, dividend, JCP, FII income, bonus, split, reverse split, fee, adjustment. Quantity, price, fees, date, `asset_id`.
- `bank_transactions` — date, signed amount, description, category, `account_id`, `transfer_pair_id`, unique import hash per user.
- `categories` — income, expense or transfer.
- `other_assets` and `liabilities` — balance and date.
- `import_batches` — source, count, errors, `created_at`.
- `push_subscriptions` — endpoint, p256dh, auth. The endpoint never leaves to another user.
- `alert_rules` — type, threshold, schedule. The domain evaluates. The Edge Function only sends.

## Market (phase 3, migrated)

- `quote_cache` — symbol, source, price numeric, `fetched_at`. Primary key `(symbol, source)`. Staleness is derived from `fetched_at` at read time, never stored.
- `price_history` — symbol, day, close numeric, source. Unique `(symbol, day, source)`.
- `economic_series` — SGS code, day, value numeric. Primary key `(code, day)`.
- `provider_usage` — provider, `cycle_start` (provider billing-cycle first day; brapi does not renew on the 1st), count. Primary key `(provider, cycle_start)`.

All four: RLS enabled, SELECT for authenticated. Writes only from Edge Functions via the service role key — **except** `economic_series`, which additionally allows authenticated INSERT/UPDATE for browser-direct BCB ingestion (official public data, idempotent upserts; Phase 3 #19 exception).

`assistant_facts` is not a table. The package is computed on the fly.

## Minimum indexes

`(user_id, occurred_on)` on the ledger and the statement. `(user_id, asset_id)` on the ledger. Unique import hash. `(symbol, day)` on history.

## Derived

Position, average price and net worth have no balance table. The UI may memoize the result in memory.

## Deleting the account

Cascade of the user's tables. Export of the person's own data. No third-party analytics.
