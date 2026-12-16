-- Phase 2: accounts, assets, ledger_entries (numeric money, RLS per user).
-- intent.md is the source of truth; docs/esquema.md mirrors this model.

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  institution text,
  currency text not null default 'BRL',
  type text not null default 'other'
    constraint accounts_type_check check (type in ('bank', 'brokerage', 'other')),
  last_four_digits text
    constraint accounts_last_four_digits_check check (last_four_digits is null or length(last_four_digits) <= 4),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  ticker text,
  name text not null,
  asset_class text not null
    constraint assets_class_check check (
      asset_class in ('stock_br', 'bdr', 'etf', 'fii', 'fixed_income', 'crypto', 'other')
    ),
  currency text not null default 'BRL',
  price_mode text not null default 'manual'
    constraint assets_price_mode_check check (price_mode in ('market', 'manual', 'calculated')),
  -- Fixed income only: contracted indexer, rate and maturity.
  indexer text
    constraint assets_indexer_check check (indexer is null or indexer in ('cdi', 'ipca', 'selic', 'fixed')),
  rate numeric,
  maturity date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index assets_user_ticker_unique
  on public.assets (user_id, ticker)
  where ticker is not null;

create table public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id uuid references public.accounts (id) on delete set null,
  asset_id uuid not null references public.assets (id) on delete cascade,
  entry_type text not null
    constraint ledger_entries_type_check check (
      entry_type in (
        'buy', 'sell', 'dividend', 'jcp', 'fii_income',
        'bonus', 'split', 'reverse_split', 'fee', 'adjustment', 'transfer'
      )
    ),
  quantity numeric not null default 0
    constraint ledger_entries_quantity_check check (quantity >= 0),
  unit_price numeric not null default 0
    constraint ledger_entries_unit_price_check check (unit_price >= 0),
  fees numeric not null default 0
    constraint ledger_entries_fees_check check (fees >= 0),
  net_amount numeric not null default 0,
  occurred_on date not null,
  transfer_pair_id uuid,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index ledger_entries_user_occurred_idx
  on public.ledger_entries (user_id, occurred_on);

create index ledger_entries_user_asset_idx
  on public.ledger_entries (user_id, asset_id);

-- RLS: owner-only access on every personal table.
alter table public.accounts enable row level security;
alter table public.assets enable row level security;
alter table public.ledger_entries enable row level security;

create policy accounts_select_own
  on public.accounts for select to authenticated
  using (auth.uid() = user_id);
create policy accounts_insert_own
  on public.accounts for insert to authenticated
  with check (auth.uid() = user_id);
create policy accounts_update_own
  on public.accounts for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy accounts_delete_own
  on public.accounts for delete to authenticated
  using (auth.uid() = user_id);

create policy assets_select_own
  on public.assets for select to authenticated
  using (auth.uid() = user_id);
create policy assets_insert_own
  on public.assets for insert to authenticated
  with check (auth.uid() = user_id);
create policy assets_update_own
  on public.assets for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy assets_delete_own
  on public.assets for delete to authenticated
  using (auth.uid() = user_id);

create policy ledger_entries_select_own
  on public.ledger_entries for select to authenticated
  using (auth.uid() = user_id);
create policy ledger_entries_insert_own
  on public.ledger_entries for insert to authenticated
  with check (auth.uid() = user_id);
create policy ledger_entries_update_own
  on public.ledger_entries for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy ledger_entries_delete_own
  on public.ledger_entries for delete to authenticated
  using (auth.uid() = user_id);
