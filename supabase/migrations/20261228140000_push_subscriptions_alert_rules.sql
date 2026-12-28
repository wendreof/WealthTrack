-- Phase 5 tracer 1 (#43): push subscriptions, alert rules, manual price timestamp.
-- intent.md is the source of truth; docs/esquema.md mirrors this model.
-- The push endpoint is a credential: globally unique, readable only by its owner.

alter table public.assets
  add column manual_price_at timestamptz;

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

create index push_subscriptions_user_idx
  on public.push_subscriptions (user_id);

create table public.alert_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  type text not null
    constraint alert_rules_type_check check (
      type in ('daily_summary', 'stale_quote', 'concentration', 'due_soon')
    ),
  threshold numeric(18,4),
  enabled boolean not null default true,
  last_sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, type)
);

alter table public.push_subscriptions enable row level security;
alter table public.alert_rules enable row level security;

create policy push_subscriptions_select_own
  on public.push_subscriptions for select to authenticated
  using (auth.uid() = user_id);
create policy push_subscriptions_insert_own
  on public.push_subscriptions for insert to authenticated
  with check (auth.uid() = user_id);
create policy push_subscriptions_update_own
  on public.push_subscriptions for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy push_subscriptions_delete_own
  on public.push_subscriptions for delete to authenticated
  using (auth.uid() = user_id);

create policy alert_rules_select_own
  on public.alert_rules for select to authenticated
  using (auth.uid() = user_id);
create policy alert_rules_insert_own
  on public.alert_rules for insert to authenticated
  with check (auth.uid() = user_id);
create policy alert_rules_update_own
  on public.alert_rules for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy alert_rules_delete_own
  on public.alert_rules for delete to authenticated
  using (auth.uid() = user_id);
