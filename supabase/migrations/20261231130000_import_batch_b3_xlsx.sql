-- B3 Excel import (issue #66): batches record the xlsx format.
alter table public.import_batches
  drop constraint import_batches_format_check,
  add constraint import_batches_format_check check (
    format in ('ofx', 'csv', 'b3_xlsx')
  );
