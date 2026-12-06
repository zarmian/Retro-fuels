-- Retro Fuels, step 2: master data.
-- Parties (customers and vendors), their other spellings, tankers, products, places, bank accounts,
-- freight rate settings with start dates, and general defaults.
-- Nothing here is deleted: rows are switched off (active = false). Only aliases can be removed.

-- Parties: one party can be a customer, a vendor, or both.
create table public.parties (
  id                      uuid primary key default gen_random_uuid(),
  name                    text not null check (length(trim(name)) > 0),
  short_name              text,
  is_customer             boolean not null default false,
  is_vendor               boolean not null default false,
  parent_party_id         uuid references public.parties (id),  -- "C/O": sits under another party
  credit_days_as_customer integer check (credit_days_as_customer >= 0),
  credit_days_as_vendor   integer check (credit_days_as_vendor >= 0),
  tags                    text[] not null default '{}',          -- free labels: GROUP, OFFICE, names
  active                  boolean not null default true,
  notes                   text,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  check (is_customer or is_vendor),
  check (parent_party_id is null or parent_party_id <> id)
);
create unique index parties_name_key on public.parties (lower(trim(name)));
create index parties_tags on public.parties using gin (tags);

-- Other spellings of a party's name, as found in the Excel sheets (OMAR MEHDI / OMER MEHDI).
create table public.party_aliases (
  id       uuid primary key default gen_random_uuid(),
  party_id uuid not null references public.parties (id),
  alias    text not null check (length(trim(alias)) > 0),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
create unique index party_aliases_alias_key on public.party_aliases (lower(trim(alias)));
create index party_aliases_party on public.party_aliases (party_id);

create table public.tankers (
  id           uuid primary key default gen_random_uuid(),
  registration text not null check (length(trim(registration)) > 0),
  notes        text,
  active       boolean not null default true,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
create unique index tankers_registration_key on public.tankers (upper(trim(registration)));

create table public.products (
  id     uuid primary key default gen_random_uuid(),
  code   text not null check (length(trim(code)) > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
create unique index products_code_key on public.products (upper(trim(code)));

create table public.origins (
  id     uuid primary key default gen_random_uuid(),
  name   text not null check (length(trim(name)) > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
create unique index origins_name_key on public.origins (lower(trim(name)));

create table public.destinations (
  id     uuid primary key default gen_random_uuid(),
  name   text not null check (length(trim(name)) > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
create unique index destinations_name_key on public.destinations (lower(trim(name)));

-- Retro's own bank accounts and cash in hand.
create table public.bank_accounts (
  id            uuid primary key default gen_random_uuid(),
  code          text not null check (length(trim(code)) > 0),  -- as in the bank file, e.g. HBL-8555
  bank          text,
  account_title text,
  kind          text not null default 'bank' check (kind in ('bank', 'cash')),
  active        boolean not null default true,
  notes         text,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
create unique index bank_accounts_code_key on public.bank_accounts (upper(trim(code)));

-- Freight settings, one table for both methods but never mixed: every row belongs to one method.
-- A change starts on a date; loads before that date keep the earlier value.
-- effective_from null means "from the start". value is a percentage (8 = 8%) except port_expenses (rupees).
create table public.rate_settings (
  id             uuid primary key default gen_random_uuid(),
  method         text not null check (method in ('customer', 'vendor')),
  key            text not null check (key in ('sales_tax', 'commission', 'wht', 'sales_tax_share', 'port_expenses')),
  base           text not null check (base in ('freight', 'freight_plus_sales_tax', 'sales_tax', 'per_trip')),
  value          numeric(14, 6),  -- null = not set
  effective_from date,
  note           text,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  unique nulls not distinct (method, key, effective_from)
);

-- The setting in force on a date for one method.
create function public.rate_setting(p_method text, p_key text, p_on date)
returns table (value numeric, base text, effective_from date)
language sql stable set search_path = '' as $$
  select r.value, r.base, r.effective_from
  from public.rate_settings r
  where r.method = p_method and r.key = p_key
    and (r.effective_from is null or r.effective_from <= p_on)
  order by r.effective_from desc nulls last
  limit 1
$$;
revoke all on function public.rate_setting(text, text, date) from public, anon;
grant execute on function public.rate_setting(text, text, date) to authenticated;

-- General defaults.
create table public.app_settings (
  key   text primary key check (key in ('default_credit_days', 'rate_gain_warning_per_litre')),
  value numeric(14, 6),  -- null = not set
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);

-- Starting lists, as seen in the owner's files (handover sections 2, 5 and 6).
insert into public.products (code) values ('PMG'), ('HSD');
insert into public.origins (name) values ('PQ'), ('BYCO'), ('KEMARI');
insert into public.destinations (name) values
  ('Chakpirana'), ('Machikay'), ('Vehari'), ('Sihala'), ('Gatti'), ('Sahiwal'), ('MMK');
insert into public.bank_accounts (code, bank, kind) values
  ('ABL-035', 'ABL', 'bank'),
  ('AL-HABIB-5001', 'AL-HABIB', 'bank'),
  ('BAFL-6136', 'BAFL', 'bank'),
  ('BAFL-6605', 'BAFL', 'bank'),
  ('FBL-1368', 'FBL', 'bank'),
  ('HBL-8555', 'HBL', 'bank'),
  ('HBL-4251', 'HBL', 'bank'),
  ('MCB-7498', 'MCB', 'bank'),
  ('MBL-2460', 'MBL', 'bank'),
  ('UBL-1154', 'UBL', 'bank'),
  ('UBL-0552', 'UBL', 'bank'),
  ('CASH IN HAND', null, 'cash');

-- Freight, customer ledger method (handover 6.3).
insert into public.rate_settings (method, key, base, value, effective_from, note) values
  ('customer', 'sales_tax',     'freight',                0,    null,         'No sales tax before 5 July 2023'),
  ('customer', 'sales_tax',     'freight',                15,   '2023-07-05', null),
  ('customer', 'commission',    'freight',                8,    null,         null),
  ('customer', 'commission',    'freight_plus_sales_tax', 8,    '2023-07-05', null),
  ('customer', 'wht',           'freight',                3.5,  null,         null),
  ('customer', 'wht',           'freight_plus_sales_tax', 2.5,  '2023-07-05', null),
  ('customer', 'port_expenses', 'per_trip',               1500, null,         'Typed on each trip; this is the starting value');
-- Freight, vendor ledger method (handover 6.2).
insert into public.rate_settings (method, key, base, value, effective_from, note) values
  ('vendor', 'sales_tax',       'freight',                15,   null, 'As in the Euro ledger'),
  ('vendor', 'wht',             'freight_plus_sales_tax', 2,    null, 'As in the Euro ledger'),
  ('vendor', 'sales_tax_share', 'sales_tax',              50,   null, 'Half the sales tax (STN), as in the Euro ledger'),
  ('vendor', 'port_expenses',   'per_trip',               null, null, 'Column empty in the ledger');

insert into public.app_settings (key, value) values
  ('default_credit_days', 7),
  ('rate_gain_warning_per_litre', null);  -- open question 15

-- Stamps and audit on every table.
do $$
declare t text;
begin
  foreach t in array array['parties', 'party_aliases', 'tankers', 'products', 'origins', 'destinations',
                           'bank_accounts', 'rate_settings', 'app_settings'] loop
    execute format('create trigger stamp before insert or update on public.%I for each row execute function app.stamp()', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit(%L)',
                   t, case when t = 'app_settings' then 'key' else 'id' end);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    -- Every signed-in user with a role can read master data.
    execute format('create policy "signed-in users with a role read" on public.%I for select to authenticated using ((select app.my_role()) is not null)', t);
  end loop;
end
$$;

-- Owner and Accounts add and change customers, vendors and their other spellings.
create policy "owner and accounts add" on public.parties for insert to authenticated
  with check ((select app.has_role('owner', 'accounts')));
create policy "owner and accounts change" on public.parties for update to authenticated
  using ((select app.has_role('owner', 'accounts'))) with check ((select app.has_role('owner', 'accounts')));
create policy "owner and accounts add" on public.party_aliases for insert to authenticated
  with check ((select app.has_role('owner', 'accounts')));
create policy "owner and accounts change" on public.party_aliases for update to authenticated
  using ((select app.has_role('owner', 'accounts'))) with check ((select app.has_role('owner', 'accounts')));
grant delete on public.party_aliases to authenticated;
create policy "owner and accounts remove" on public.party_aliases for delete to authenticated
  using ((select app.has_role('owner', 'accounts')));

-- Only the owner changes the lists and settings (they sit under Settings).
do $$
declare t text;
begin
  foreach t in array array['tankers', 'products', 'origins', 'destinations', 'bank_accounts', 'rate_settings', 'app_settings'] loop
    execute format('create policy "owner adds" on public.%I for insert to authenticated with check ((select app.has_role(''owner'')))', t);
    execute format('create policy "owner changes" on public.%I for update to authenticated using ((select app.has_role(''owner''))) with check ((select app.has_role(''owner'')))', t);
  end loop;
end
$$;
