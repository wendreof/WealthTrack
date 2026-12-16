-- Phase 2: manual price for assets without a market feed yet (phase 3 adds quotes).
alter table public.assets
  add column manual_price numeric
    constraint assets_manual_price_check check (manual_price is null or manual_price >= 0);
