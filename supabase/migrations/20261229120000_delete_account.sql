-- #49: LGPD account deletion. One security-definer function; the existing
-- `on delete cascade` foreign keys from auth.users remove every personal row
-- (profiles, accounts, assets, ledger_entries, categories, bank_transactions,
-- import_batches, other_assets, liabilities, push_subscriptions, alert_rules).
create or replace function public.delete_account()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from auth.users where id = auth.uid();
$$;

revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;
