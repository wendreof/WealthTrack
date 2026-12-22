-- Phase 3 (#19): deliberate exception to the #18 function-only writes model.
-- BCB SGS ingestion is browser-direct by design (CORS * on the data host);
-- the browser upserts official public series that this app then reads.
-- Idempotent by primary key (code, day); worst case is refetchable bad rows
-- in a single-user app. quote_cache / price_history / provider_usage stay
-- function-only (service role) with no authenticated write policies.

create policy economic_series_insert_authenticated
  on public.economic_series for insert to authenticated
  with check (true);
create policy economic_series_update_authenticated
  on public.economic_series for update to authenticated
  using (true)
  with check (true);
