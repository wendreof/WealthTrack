-- Phase 3 (#21): CoinGecko id for crypto assets (e.g. BTC -> "bitcoin").
-- Set once at asset creation; the quotes Edge Function batches ids per call.
alter table public.assets
  add column coingecko_id text
    constraint assets_coingecko_id_check check (
      coingecko_id is null or (length(coingecko_id) > 0 and length(coingecko_id) <= 80)
    );
