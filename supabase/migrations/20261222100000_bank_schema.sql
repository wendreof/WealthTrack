-- Phase 4 tracer 1 (#29): bank schema + RLS.
-- intent.md is the source of truth; docs/esquema.md mirrors this model.
-- Balances stay derived: accounts.opening_balance + sum(signed bank_transactions).
-- No balance is ever stored per account.

alter table public.accounts
  add column opening_balance numeric(18,2) not null default 0;

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  kind text not null
    constraint categories_kind_check check (kind in ('income', 'expense', 'transfer')),
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

-- Default categories are seeded per user by public.ensure_default_categories()
-- (called by the app on first load; a migration cannot know user ids).
create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id uuid references public.accounts (id) on delete set null,
  format text not null
    constraint import_batches_format_check check (format in ('ofx', 'csv')),
  file_name text not null,
  file_hash text not null,
  total_rows integer not null default 0
    constraint import_batches_total_rows_check check (total_rows >= 0),
  imported_rows integer not null default 0
    constraint import_batches_imported_rows_check check (imported_rows >= 0),
  skipped_rows integer not null default 0
    constraint import_batches_skipped_rows_check check (skipped_rows >= 0),
  error_rows integer not null default 0
    constraint import_batches_error_rows_check check (error_rows >= 0),
  -- Row-level errors carry reason + row number only, never statement descriptions.
  errors jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index import_batches_user_created_idx
  on public.import_batches (user_id, created_at desc);

create table public.bank_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  posted_date date not null,
  -- Signed from the account holder's side; income/expense is derived by app
  -- logic from sign + account type, never stored on the row.
  amount numeric(18,2) not null,
  description text not null,
  category_id uuid references public.categories (id) on delete set null,
  transfer_pair_id uuid,
  fitid text,
  import_hash text not null,
  import_batch_id uuid references public.import_batches (id) on delete set null,
  created_at timestamptz not null default now()
);

-- Duplicate-import defense: one row per (user, hash) regardless of account.
create unique index bank_transactions_user_import_hash_uq
  on public.bank_transactions (user_id, import_hash);

create index bank_transactions_user_account_date_idx
  on public.bank_transactions (user_id, account_id, posted_date);

create index bank_transactions_user_category_idx
  on public.bank_transactions (user_id, category_id);

create table public.other_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  value numeric(18,2) not null default 0,
  kind text not null default 'other'
    constraint other_assets_kind_check check (kind in ('property', 'vehicle', 'other')),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table public.liabilities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  principal numeric(18,2) not null default 0,
  kind text not null default 'other'
    constraint liabilities_kind_check check (kind in ('loan', 'mortgage', 'card', 'other')),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- Paired transfers must carry a category of kind 'transfer' (Phase 4 pairing
-- rule mirrors the Phase 2 ledger transfer rule).
create or replace function public.enforce_transfer_category()
returns trigger
language plpgsql
as $$
begin
  if new.transfer_pair_id is not null then
    if new.category_id is null
       or not exists (
         select 1
         from public.categories c
         where c.id = new.category_id
           and c.user_id = new.user_id
           and c.kind = 'transfer'
       )
    then
      raise exception 'transfer_pair_id requires a category of kind transfer'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

create trigger bank_transactions_transfer_category
  before insert or update on public.bank_transactions
  for each row execute function public.enforce_transfer_category();

-- Idempotent per-user seed of the pt-BR default categories; the app calls this
-- via RPC on first load. Security invoker: RLS applies (own rows only).
create or replace function public.ensure_default_categories()
returns integer
language plpgsql
as $$
declare
  inserted integer;
begin
  if auth.uid() is null then
    return 0;
  end if;

  insert into public.categories (user_id, name, kind)
  select auth.uid(), v.name, v.kind
  from (values
    ('Salário', 'income'),
    ('Dividendos/JCP', 'income'),
    ('Rendimento', 'income'),
    ('Alimentação', 'expense'),
    ('Moradia', 'expense'),
    ('Transporte', 'expense'),
    ('Saúde', 'expense'),
    ('Educação', 'expense'),
    ('Lazer', 'expense'),
    ('Impostos/Taxas', 'expense'),
    ('Transferência', 'transfer')
  ) as v(name, kind)
  on conflict (user_id, name) do nothing;

  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

revoke all on function public.ensure_default_categories() from public, anon;
grant execute on function public.ensure_default_categories() to authenticated;

-- RLS: owner-only access on every personal table (same rule as Phase 2).
alter table public.categories enable row level security;
alter table public.import_batches enable row level security;
alter table public.bank_transactions enable row level security;
alter table public.other_assets enable row level security;
alter table public.liabilities enable row level security;

create policy categories_select_own
  on public.categories for select to authenticated
  using (auth.uid() = user_id);
create policy categories_insert_own
  on public.categories for insert to authenticated
  with check (auth.uid() = user_id);
create policy categories_update_own
  on public.categories for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy categories_delete_own
  on public.categories for delete to authenticated
  using (auth.uid() = user_id);

create policy import_batches_select_own
  on public.import_batches for select to authenticated
  using (auth.uid() = user_id);
create policy import_batches_insert_own
  on public.import_batches for insert to authenticated
  with check (auth.uid() = user_id);
create policy import_batches_update_own
  on public.import_batches for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy import_batches_delete_own
  on public.import_batches for delete to authenticated
  using (auth.uid() = user_id);

create policy bank_transactions_select_own
  on public.bank_transactions for select to authenticated
  using (auth.uid() = user_id);
create policy bank_transactions_insert_own
  on public.bank_transactions for insert to authenticated
  with check (auth.uid() = user_id);
create policy bank_transactions_update_own
  on public.bank_transactions for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy bank_transactions_delete_own
  on public.bank_transactions for delete to authenticated
  using (auth.uid() = user_id);

create policy other_assets_select_own
  on public.other_assets for select to authenticated
  using (auth.uid() = user_id);
create policy other_assets_insert_own
  on public.other_assets for insert to authenticated
  with check (auth.uid() = user_id);
create policy other_assets_update_own
  on public.other_assets for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy other_assets_delete_own
  on public.other_assets for delete to authenticated
  using (auth.uid() = user_id);

create policy liabilities_select_own
  on public.liabilities for select to authenticated
  using (auth.uid() = user_id);
create policy liabilities_insert_own
  on public.liabilities for insert to authenticated
  with check (auth.uid() = user_id);
create policy liabilities_update_own
  on public.liabilities for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy liabilities_delete_own
  on public.liabilities for delete to authenticated
  using (auth.uid() = user_id);
