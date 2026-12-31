-- Widen ledger entry types for the B3 fixed-income import (issue #66, D2):
-- application (Aplicação) and redemption (Resgate).
alter table public.ledger_entries
  drop constraint ledger_entries_type_check,
  add constraint ledger_entries_type_check check (
    entry_type in (
      'buy', 'sell', 'dividend', 'jcp', 'fii_income',
      'bonus', 'split', 'reverse_split', 'fee', 'adjustment', 'transfer',
      'application', 'redemption'
    )
  );
