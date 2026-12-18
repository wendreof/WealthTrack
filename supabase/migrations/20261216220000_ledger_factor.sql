-- Phase 2 follow-up: split/reverse-split factor needs its own column.
alter table public.ledger_entries
  add column factor numeric
    constraint ledger_entries_factor_check check (factor is null or factor > 0);
