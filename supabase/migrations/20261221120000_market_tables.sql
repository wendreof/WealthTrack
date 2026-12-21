-- Phase 3 (#18): shared market tables. Not personal data: no user_id.
-- Read for authenticated users; written only by Edge Functions through the
-- service_role key (RLS is bypassed by that role server-side). There are
-- deliberately no INSERT/UPDATE/DELETE policies for authenticated.
-- Money/prices are numeric, never float. intent.md + docs/esquema.md mirror this.

create table public.quote_cache (
  symbol text not null,
  source text not null
    constraint quote_cache_source_check check (source in ('brapi', 'coingecko')),
  price numeric not null
    constraint quote_cache_price_check check (price >= 0),
  fetched_at timestamptz not null default now(),
  primary key (symbol, source)
);

create index quote_cache_fetched_idx
  on public.quote_cache (fetched_at);

create table public.price_history (
  id uuid primary key default gen_random_uuid(),
  symbol text not null,
  day date not null,
  close numeric not null
    constraint price_history_close_check check (close >= 0),
  source text not null
    constraint price_history_source_check check (source in ('brapi', 'coingecko')),
  created_at timestamptz not null default now()
);

create unique index price_history_symbol_day_source_unique
  on public.price_history (symbol, day, source);

create table public.economic_series (
  code integer not null,
  day date not null,
  value numeric not null,
  primary key (code, day)
);

create table public.provider_usage (
  provider text not null
    constraint provider_usage_provider_check check (provider in ('brapi', 'coingecko')),
  -- First day of the provider billing cycle this counter belongs to
  -- (brapi renews on the account cycle date, not the 1st).
  cycle_start date not null,
  count integer not null default 0
    constraint provider_usage_count_check check (count >= 0),
  updated_at timestamptz not null default now(),
  primary key (provider, cycle_start)
);

-- RLS: shared market data, readable by any authenticated user, writable
-- only by server-side code through the service_role key.
alter table public.quote_cache enable row level security;
alter table public.price_history enable row level security;
alter table public.economic_series enable row level security;
alter table public.provider_usage enable row level security;

create policy quote_cache_select_authenticated
  on public.quote_cache for select to authenticated
  using (true);
create policy price_history_select_authenticated
  on public.price_history for select to authenticated
  using (true);
create policy economic_series_select_authenticated
  on public.economic_series for select to authenticated
  using (true);
create policy provider_usage_select_authenticated
  on public.provider_usage for select to authenticated
  using (true);
