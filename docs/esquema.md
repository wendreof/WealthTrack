# Postgres schema

Everything personal has `user_id uuid references auth.users` and RLS `auth.uid() = user_id`. Shared market data is read for authenticated users and written only by the Edge Function. Money is `numeric`, never float.

Phase 1 migrates `profiles`; phases 2–4 add the tables below. Future phases are noted where they live.

## profiles (phase 1)

Preferences: `locale` pt-BR, `currency` BRL. One row per user.

## Investments (phase 2, migrated)

- `accounts` — name, institution, currency, type (`bank`, `brokerage`, `other`). At most the last 4 digits.
- `assets` — ticker, name, class (`stock_br`, `bdr`, `etf`, `fii`, `fixed_income`, `crypto`, `other`), institution (nullable, e.g. broker), currency, price mode (`market`, `manual`, `calculated`). Fixed income stores indexer, rate and maturity. Crypto stores `coingecko_id` (Phase 3).
- `ledger_entries` — buy, sell, dividend, JCP, FII income, bonus, split, reverse split, fee, adjustment, transfer, application (B3, ≡ buy), redemption (B3, ≡ sell). Quantity, price, fees, date, `asset_id`, `transfer_pair_id`.

## Push (phase 5, migrated)

- `push_subscriptions` — `endpoint` (globally unique; it is a credential), `p256dh`, `auth`, `user_id`. Readable only by its owner: an endpoint never reaches another user. Dead endpoints are deleted when the sender gets 404/410.
- `alert_rules` — `type` (`daily_summary`, `stale_quote`, `concentration`, `due_soon`), `threshold` numeric nullable, `enabled`, `last_sent_at` (dedup anchor: one send per rule per day). Unique `(user_id, type)`. The domain evaluates. The Edge Function only sends.
- `assets` gained `manual_price_at timestamptz` — set whenever `manual_price` is written; staleness of manual quotes is derived from it at read time.

## Bank (phase 4, migrated)

- `accounts` gained `opening_balance numeric(18,2) not null default 0`. Balances stay **derived**: opening + sum(signed `bank_transactions.amount`) — never stored per account.
- `bank_transactions` — `posted_date`, signed `amount` (holder's side; income/expense derived by app from sign + account type), `description`, `category_id`, `transfer_pair_id`, `fitid`, `import_hash`, `import_batch_id`. Unique `(user_id, import_hash)` — the duplicate-import defense. Index `(user_id, account_id, posted_date)`.
- `categories` — `kind` in (`income`, `expense`, `transfer`), unique `(user_id, name)`. pt-BR defaults seeded per user by RPC `ensure_default_categories()` (security invoker, called by the app on first load).
- `other_assets` — name, `value` numeric, `kind` (`property`, `vehicle`, `other`), `updated_at`.
- `liabilities` — name, `principal` numeric, `kind` (`loan`, `mortgage`, `card`, `other`), `updated_at`.
- `import_batches` — `format` (`ofx`/`csv`/`b3_xlsx`), `file_name`, `file_hash`, row counts, `errors` jsonb (reason + row number only, never statement descriptions).
- Integrity: trigger `bank_transactions_transfer_category` rejects any row with `transfer_pair_id` whose category is missing or not `kind = transfer` (check violation, mirrors the Phase 2 ledger rule).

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

Net worth (`/patrimonio` and the dashboard line) = investments basis (market when quoted, otherwise cost including Phase 3 accrual — never both) + derived balances of cash accounts + `other_assets` Σ − `liabilities` Σ. **Double-count guard:** an `accounts` row linked to `ledger_entries.account_id` is an investment account — it counts once through the investments component and its derived balance is excluded from the bank component (`linkedAccountIds` in `apps/web/src/lib/patrimonio.ts`). Evolution uses cost basis at each month end and labels the chart an approximation (no historical prices or snapshots).

## Deleting the account

Cascade of the user's tables. Export of the person's own data. No third-party analytics.
