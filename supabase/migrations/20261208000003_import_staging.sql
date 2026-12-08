-- Holding area for importing the Excel ledgers (handover section 16). Rows are read in the browser and kept here,
-- apart from the books, so they can be checked before anything is posted. Owner only. Deleting a run deletes its rows.

create table public.import_runs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
create trigger stamp before insert or update on public.import_runs for each row execute function app.stamp();
create trigger audit after insert or update or delete on public.import_runs for each row execute function app.audit('id');

create table public.import_sheets (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.import_runs (id) on delete cascade,
  file_name text not null,
  file_size bigint not null,
  sheet_name text not null,
  position int not null,               -- order of the sheet in its file
  kind text not null check (kind in ('vendor_ledger', 'customer_ledger', 'bank', 'unclaimed', 'skipped')),
  title text,
  header_row int,
  headings jsonb,                      -- column letter -> heading as written
  reason text,                         -- why a sheet was skipped
  summary jsonb,                       -- counts, balances, names, tallies, lines above and below
  row_count int not null default 0,    -- rows the browser found
  done boolean not null default false, -- every row is saved
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  unique (run_id, file_name, sheet_name)
);
create trigger stamp before insert or update on public.import_sheets for each row execute function app.stamp();

create table public.import_rows (
  sheet_id uuid not null references public.import_sheets (id) on delete cascade,
  row_no int not null,                 -- the row number in Excel
  kind text not null check (kind in ('opening', 'load', 'payment', 'freight_adjustment', 'adjustment', 'note', 'mixed', 'bank_entry')),
  data jsonb not null,
  problems text[] not null default '{}',
  primary key (sheet_id, row_no)
);
create index import_rows_with_problems on public.import_rows (sheet_id, row_no) where cardinality(problems) > 0;

alter table public.import_runs enable row level security;
alter table public.import_sheets enable row level security;
alter table public.import_rows enable row level security;
revoke all on public.import_runs, public.import_sheets, public.import_rows from anon, authenticated;
grant select, delete on public.import_runs, public.import_sheets, public.import_rows to authenticated;
grant insert (name) on public.import_runs to authenticated;
grant update (name) on public.import_runs to authenticated;
grant insert (run_id, file_name, file_size, sheet_name, position, kind, title, header_row, headings, reason, summary, row_count)
  on public.import_sheets to authenticated;
grant update (done) on public.import_sheets to authenticated;
grant insert (sheet_id, row_no, kind, data, problems) on public.import_rows to authenticated;

create policy "owner only" on public.import_runs for all to authenticated
  using ((select app.has_role('owner'))) with check ((select app.has_role('owner')));
create policy "owner only" on public.import_sheets for all to authenticated
  using ((select app.has_role('owner'))) with check ((select app.has_role('owner')));
create policy "owner only" on public.import_rows for all to authenticated
  using ((select app.has_role('owner'))) with check ((select app.has_role('owner')));
