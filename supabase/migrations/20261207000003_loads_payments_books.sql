-- Retro Fuels, step 3: loads, payments, and the double-entry books underneath.
-- Staff see one row per load or payment; every posted load and payment also writes a balanced journal entry.
-- Amounts are saved to the paisa (owner, 7 Dec 2026). Nothing is deleted: corrections reverse and repost, voids reverse.
-- Loads and payments are written only through the functions below, so a row and its postings are saved together.

-- Chart of accounts: only what this step needs. Later steps add more.
create table public.accounts (
  id        uuid primary key default gen_random_uuid(),
  code      text not null unique,
  name      text not null,
  type      text not null check (type in ('asset', 'liability', 'equity', 'income', 'expense')),
  dimension text check (dimension in ('party', 'bank')),  -- lines must carry a party, or a bank account
  created_at timestamptz not null default now()
);
insert into public.accounts (code, name, type, dimension) values
  ('customer_receivable', 'Receivable from customers', 'asset', 'party'),
  ('vendor_payable', 'Payable to vendors', 'liability', 'party'),
  ('bank_and_cash', 'Bank and cash', 'asset', 'bank'),
  ('rate_gain', 'Rate gain/(loss)', 'income', null),
  ('shortages', 'Shortages', 'expense', null),
  ('rounding', 'Abnormal loss and rounding error', 'expense', null);

create table public.journal_entries (
  id                uuid primary key default gen_random_uuid(),
  entry_date        date not null,
  source_type       text not null check (source_type in ('load', 'payment')),
  source_id         uuid not null,
  description       text,
  -- posted: current. reversed: cancelled by a later reversal entry. reversal: the cancelling entry.
  status            text not null default 'posted' check (status in ('posted', 'reversed', 'reversal')),
  reverses_entry_id uuid references public.journal_entries (id),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
create index journal_entries_source on public.journal_entries (source_type, source_id);

create table public.journal_lines (
  id              uuid primary key default gen_random_uuid(),
  entry_id        uuid not null references public.journal_entries (id),
  account_id      uuid not null references public.accounts (id),
  party_id        uuid references public.parties (id),
  bank_account_id uuid references public.bank_accounts (id),
  debit           numeric(18, 2) not null default 0 check (debit >= 0),
  credit          numeric(18, 2) not null default 0 check (credit >= 0),
  created_at timestamptz not null default now(),
  check (debit = 0 or credit = 0)
);
create index journal_lines_entry on public.journal_lines (entry_id);
create index journal_lines_party on public.journal_lines (party_id, account_id);
create index journal_lines_bank on public.journal_lines (bank_account_id);

-- Every entry balances: checked when the transaction commits.
create function app.check_entry_balanced() returns trigger
language plpgsql set search_path = '' as $$
declare d numeric; c numeric;
begin
  select coalesce(sum(debit), 0), coalesce(sum(credit), 0) into d, c
  from public.journal_lines where entry_id = new.entry_id;
  if d <> c then
    raise exception 'Journal entry % does not balance: debits %, credits %.', new.entry_id, d, c;
  end if;
  return null;
end
$$;
create constraint trigger entry_balanced after insert on public.journal_lines
  deferrable initially deferred for each row execute function app.check_entry_balanced();

-- Journal lines never change. Entries change only from posted to reversed.
create function app.journal_is_fixed() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'journal_entries' and tg_op = 'UPDATE' then
    if old.status = 'posted' and new.status = 'reversed'
       and (old.entry_date, old.source_type, old.source_id, old.description, old.reverses_entry_id)
           is not distinct from (new.entry_date, new.source_type, new.source_id, new.description, new.reverses_entry_id) then
      return new;
    end if;
  end if;
  raise exception 'The books cannot be edited or deleted. Correct the load or payment instead.';
end
$$;
create trigger fixed before update or delete on public.journal_lines
  for each row execute function app.journal_is_fixed();
create trigger fixed before update or delete on public.journal_entries
  for each row execute function app.journal_is_fixed();
create trigger stamp before insert or update on public.journal_entries
  for each row execute function app.stamp();

-- Loads: one row per tanker load. A load with no customer is unsold and posts nothing until it is sold.
create table public.loads (
  id                   uuid primary key default gen_random_uuid(),
  loading_date         date not null,
  reporting_date       date,
  tanker_id            uuid not null references public.tankers (id),
  product_id           uuid not null references public.products (id),
  origin_id            uuid not null references public.origins (id),
  destination_id       uuid not null references public.destinations (id),
  vendor_id            uuid not null references public.parties (id),
  loading_qty          numeric(14, 3) not null check (loading_qty > 0),
  purchase_base        numeric(14, 6) not null,
  purchase_adjustments numeric(14, 6)[] not null default '{}',
  purchasing_rate      numeric(14, 6) not null,
  total_payable        numeric(18, 2) not null,
  customer_id          uuid references public.parties (id),
  delivered_qty        numeric(14, 3),
  sell_base            numeric(14, 6),
  sell_adjustments     numeric(14, 6)[] not null default '{}',
  selling_rate         numeric(14, 6),
  total_receivable     numeric(18, 2),
  shortage_qty         numeric(14, 3),
  shortage_amount      numeric(18, 2),
  rate_gain            numeric(18, 2),
  customer_due_date    date,
  vendor_due_date      date,
  status               text not null check (status in ('unsold', 'posted', 'void')),
  void_reason          text,
  notes                text,
  journal_entry_id     uuid references public.journal_entries (id),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
create index loads_loading_date on public.loads (loading_date);
create index loads_customer on public.loads (customer_id);
create index loads_vendor on public.loads (vendor_id);

-- Payments. customer_to_vendor: a customer paid the vendor directly (no Retro bank involved).
-- customer_to_retro: a customer paid into a Retro account. retro_to_vendor: Retro paid a vendor.
create table public.payments (
  id               uuid primary key default gen_random_uuid(),
  payment_date     date not null,
  kind             text not null check (kind in ('customer_to_vendor', 'customer_to_retro', 'retro_to_vendor')),
  customer_id      uuid references public.parties (id),
  vendor_id        uuid references public.parties (id),
  bank_account_id  uuid references public.bank_accounts (id),  -- Retro's account, when one is involved
  counter_bank     text,                                       -- the bank named, when the money did not touch Retro
  mode             text check (mode in ('ONLINE', 'IBFT', 'RTGS', 'CHEQUE', 'CASH')),
  reference        text,
  amount           numeric(18, 2) not null check (amount > 0),
  description      text,
  status           text not null default 'posted' check (status in ('posted', 'void')),
  void_reason      text,
  journal_entry_id uuid references public.journal_entries (id),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  check (case kind
    when 'customer_to_vendor' then customer_id is not null and vendor_id is not null and bank_account_id is null
    when 'customer_to_retro' then customer_id is not null and vendor_id is null and bank_account_id is not null
    when 'retro_to_vendor' then customer_id is null and vendor_id is not null and bank_account_id is not null
  end)
);
create index payments_date on public.payments (payment_date);
create index payments_customer on public.payments (customer_id);
create index payments_vendor on public.payments (vendor_id);
create index payments_reference on public.payments (lower(trim(reference)));

-- Stamps, audit and read access.
do $$
declare t text;
begin
  foreach t in array array['loads', 'payments'] loop
    execute format('create trigger stamp before insert or update on public.%I for each row execute function app.stamp()', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit(''id'')', t);
  end loop;
  foreach t in array array['accounts', 'journal_entries', 'journal_lines', 'loads', 'payments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy "signed-in users with a role read" on public.%I for select to authenticated using ((select app.my_role()) is not null)', t);
  end loop;
end
$$;

-- Helpers used by the saving functions. Not callable from the app.
create function app.today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Karachi')::date $$;

create function app.to_num(p text, p_label text) returns numeric
language plpgsql immutable set search_path = '' as $$
begin
  if p is null or trim(p) = '' then return null; end if;
  return replace(trim(p), ',', '')::numeric;
exception when others then
  raise exception '% must be a number.', p_label;
end
$$;

create function app.to_nums(p jsonb, p_label text) returns numeric[]
language plpgsql immutable set search_path = '' as $$
declare out numeric[] := '{}'; x text;
begin
  if p is null or jsonb_typeof(p) <> 'array' then return out; end if;
  for x in select jsonb_array_elements_text(p) loop
    if trim(x) <> '' then out := out || app.to_num(x, p_label); end if;
  end loop;
  return out;
end
$$;

create function app.new_entry(p_date date, p_source_type text, p_source_id uuid, p_description text) returns uuid
language sql set search_path = '' as $$
  insert into public.journal_entries (entry_date, source_type, source_id, description)
  values (p_date, p_source_type, p_source_id, p_description) returning id
$$;

-- A positive amount is a debit, a negative amount a credit. Zero writes nothing.
create function app.add_line(p_entry uuid, p_account text, p_party uuid, p_bank uuid, p_amount numeric) returns void
language plpgsql set search_path = '' as $$
declare a public.accounts;
begin
  if p_amount is null or p_amount = 0 then return; end if;
  select * into a from public.accounts where code = p_account;
  if a.id is null then raise exception 'Unknown account %.', p_account; end if;
  if a.dimension = 'party' and p_party is null then raise exception 'Account % needs a party.', p_account; end if;
  if a.dimension = 'bank' and p_bank is null then raise exception 'Account % needs a bank account.', p_account; end if;
  insert into public.journal_lines (entry_id, account_id, party_id, bank_account_id, debit, credit)
  values (p_entry, a.id,
          case when a.dimension = 'party' then p_party end,
          case when a.dimension = 'bank' then p_bank end,
          greatest(p_amount, 0), greatest(-p_amount, 0));
end
$$;

create function app.reverse_entry(p_entry uuid) returns void
language plpgsql set search_path = '' as $$
declare e public.journal_entries; n uuid;
begin
  select * into e from public.journal_entries where id = p_entry for update;
  if e.id is null or e.status <> 'posted' then return; end if;
  insert into public.journal_entries (entry_date, source_type, source_id, description, status, reverses_entry_id)
  values (e.entry_date, e.source_type, e.source_id, 'Reversal: ' || coalesce(e.description, ''), 'reversal', e.id)
  returning id into n;
  insert into public.journal_lines (entry_id, account_id, party_id, bank_account_id, debit, credit)
  select n, account_id, party_id, bank_account_id, credit, debit from public.journal_lines where entry_id = e.id;
  update public.journal_entries set status = 'reversed' where id = e.id;
end
$$;

-- Load sold: Dr customer (delivered x sell) and shortages; Cr vendor (loading x buy) and rate gain.
-- Each amount is rounded to the paisa; any paisa left over goes to rounding so the entry balances.
create function app.post_load(r public.loads) returns uuid
language plpgsql set search_path = '' as $$
declare e uuid; diff numeric;
begin
  e := app.new_entry(r.loading_date, 'load', r.id, 'Load');
  perform app.add_line(e, 'customer_receivable', r.customer_id, null, r.total_receivable);
  perform app.add_line(e, 'shortages', null, null, r.shortage_amount);
  perform app.add_line(e, 'vendor_payable', r.vendor_id, null, -r.total_payable);
  perform app.add_line(e, 'rate_gain', null, null, -r.rate_gain);
  select coalesce(sum(debit) - sum(credit), 0) into diff from public.journal_lines where entry_id = e;
  perform app.add_line(e, 'rounding', null, null, -diff);
  return e;
end
$$;

revoke all on function app.today() from public;
revoke all on function app.to_num(text, text) from public;
revoke all on function app.to_nums(jsonb, text) from public;
revoke all on function app.new_entry(date, text, uuid, text) from public;
revoke all on function app.add_line(uuid, text, uuid, uuid, numeric) from public;
revoke all on function app.reverse_entry(uuid) from public;
revoke all on function app.post_load(public.loads) from public;
revoke all on function app.check_entry_balanced() from public;
revoke all on function app.journal_is_fixed() from public;

-- Save a new load, or change one. Rates are a base price plus signed adjustments, as typed in Excel.
create function public.save_load(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_role public.app_role := app.my_role();
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_old public.loads;
  r public.loads;
  v_reg text := nullif(trim(p ->> 'tanker'), '');
  v_vendor public.parties;
  v_customer public.parties;
begin
  if v_role is null or v_role = 'viewer' then
    raise exception 'Your role cannot enter loads.';
  end if;
  if v_id is not null then
    select * into v_old from public.loads where id = v_id for update;
    if v_old.id is null then raise exception 'This load no longer exists.'; end if;
    if v_old.status = 'void' then raise exception 'This load is void and cannot be changed.'; end if;
    if v_old.status = 'posted' and v_role = 'entry' then
      raise exception 'Only the Owner or Accounts can change a load once it is posted.';
    end if;
    r := v_old;
  else
    r.id := gen_random_uuid();
  end if;

  -- Trip
  r.loading_date := nullif(p ->> 'loading_date', '')::date;
  if r.loading_date is null then raise exception 'Enter the loading date.'; end if;
  r.reporting_date := nullif(p ->> 'reporting_date', '')::date;
  if v_reg is null then raise exception 'Enter the tanker number.'; end if;
  select id into r.tanker_id from public.tankers where upper(trim(registration)) = upper(v_reg);
  if r.tanker_id is null then
    insert into public.tankers (registration) values (v_reg) returning id into r.tanker_id;
  end if;
  r.product_id := nullif(p ->> 'product_id', '')::uuid;
  if r.product_id is null then raise exception 'Choose the product.'; end if;
  r.origin_id := nullif(p ->> 'origin_id', '')::uuid;
  if r.origin_id is null then raise exception 'Choose the origin.'; end if;
  r.destination_id := nullif(p ->> 'destination_id', '')::uuid;
  if r.destination_id is null then raise exception 'Choose the destination.'; end if;

  -- Bought from
  select * into v_vendor from public.parties where id = nullif(p ->> 'vendor_id', '')::uuid;
  if v_vendor.id is null or not v_vendor.is_vendor then raise exception 'Choose the vendor.'; end if;
  if not v_vendor.active and v_vendor.id is distinct from v_old.vendor_id then
    raise exception '% is switched off.', v_vendor.name;
  end if;
  r.vendor_id := v_vendor.id;
  r.loading_qty := app.to_num(p ->> 'loading_qty', 'Loading qty');
  if r.loading_qty is null or r.loading_qty <= 0 then raise exception 'Enter the loading qty.'; end if;
  r.purchase_base := app.to_num(p ->> 'purchase_base', 'Base price');
  if r.purchase_base is null then raise exception 'Enter the base price it was bought at.'; end if;
  r.purchase_adjustments := app.to_nums(p -> 'purchase_adjustments', 'Adjustments');
  r.purchasing_rate := r.purchase_base + coalesce((select sum(x) from unnest(r.purchase_adjustments) x), 0);
  r.total_payable := round(r.loading_qty * r.purchasing_rate, 2);
  r.vendor_due_date := r.reporting_date + v_vendor.credit_days_as_vendor;

  -- Sold to (optional: no customer means unsold)
  if nullif(p ->> 'customer_id', '') is null then
    r.customer_id := null; r.delivered_qty := null; r.sell_base := null; r.sell_adjustments := '{}';
    r.selling_rate := null; r.total_receivable := null; r.shortage_qty := null; r.shortage_amount := null;
    r.rate_gain := null; r.customer_due_date := null;
  else
    select * into v_customer from public.parties where id = (p ->> 'customer_id')::uuid;
    if v_customer.id is null or not v_customer.is_customer then raise exception 'Choose the customer.'; end if;
    if not v_customer.active and v_customer.id is distinct from v_old.customer_id then
      raise exception '% is switched off.', v_customer.name;
    end if;
    r.customer_id := v_customer.id;
    r.delivered_qty := app.to_num(p ->> 'delivered_qty', 'Delivered qty');
    if r.delivered_qty is null or r.delivered_qty < 0 then raise exception 'Enter the delivered qty.'; end if;
    r.sell_base := app.to_num(p ->> 'sell_base', 'Base price');
    if r.sell_base is null then raise exception 'Enter the base price it was sold at.'; end if;
    r.sell_adjustments := app.to_nums(p -> 'sell_adjustments', 'Adjustments');
    r.selling_rate := r.sell_base + coalesce((select sum(x) from unnest(r.sell_adjustments) x), 0);
    r.total_receivable := round(r.delivered_qty * r.selling_rate, 2);
    r.shortage_qty := r.loading_qty - r.delivered_qty;
    r.shortage_amount := round(r.shortage_qty * r.selling_rate, 2);
    r.rate_gain := round((r.selling_rate - r.purchasing_rate) * r.loading_qty, 2);
    r.customer_due_date := r.reporting_date + v_customer.credit_days_as_customer;
  end if;
  r.notes := nullif(trim(p ->> 'notes'), '');

  -- Post. An unchanged posted load keeps its entry; a changed one is reversed and posted again.
  if v_old.status = 'posted'
     and (v_old.loading_date, v_old.customer_id, v_old.vendor_id, v_old.total_receivable, v_old.total_payable,
          v_old.shortage_amount, v_old.rate_gain)
         is not distinct from
         (r.loading_date, r.customer_id, r.vendor_id, r.total_receivable, r.total_payable, r.shortage_amount, r.rate_gain) then
    null;  -- books unchanged
  else
    if v_old.journal_entry_id is not null then perform app.reverse_entry(v_old.journal_entry_id); end if;
    if r.customer_id is null then
      r.status := 'unsold';
      r.journal_entry_id := null;
    else
      r.status := 'posted';
      r.journal_entry_id := app.post_load(r);
    end if;
  end if;

  if v_id is null then
    insert into public.loads (
      id, loading_date, reporting_date, tanker_id, product_id, origin_id, destination_id, vendor_id,
      loading_qty, purchase_base, purchase_adjustments, purchasing_rate, total_payable,
      customer_id, delivered_qty, sell_base, sell_adjustments, selling_rate, total_receivable,
      shortage_qty, shortage_amount, rate_gain, customer_due_date, vendor_due_date, status, notes, journal_entry_id)
    values (
      r.id, r.loading_date, r.reporting_date, r.tanker_id, r.product_id, r.origin_id, r.destination_id, r.vendor_id,
      r.loading_qty, r.purchase_base, r.purchase_adjustments, r.purchasing_rate, r.total_payable,
      r.customer_id, r.delivered_qty, r.sell_base, r.sell_adjustments, r.selling_rate, r.total_receivable,
      r.shortage_qty, r.shortage_amount, r.rate_gain, r.customer_due_date, r.vendor_due_date, r.status, r.notes, r.journal_entry_id);
  else
    update public.loads set
      loading_date = r.loading_date, reporting_date = r.reporting_date, tanker_id = r.tanker_id,
      product_id = r.product_id, origin_id = r.origin_id, destination_id = r.destination_id, vendor_id = r.vendor_id,
      loading_qty = r.loading_qty, purchase_base = r.purchase_base, purchase_adjustments = r.purchase_adjustments,
      purchasing_rate = r.purchasing_rate, total_payable = r.total_payable,
      customer_id = r.customer_id, delivered_qty = r.delivered_qty, sell_base = r.sell_base,
      sell_adjustments = r.sell_adjustments, selling_rate = r.selling_rate, total_receivable = r.total_receivable,
      shortage_qty = r.shortage_qty, shortage_amount = r.shortage_amount, rate_gain = r.rate_gain,
      customer_due_date = r.customer_due_date, vendor_due_date = r.vendor_due_date,
      status = r.status, notes = r.notes, journal_entry_id = r.journal_entry_id
    where id = r.id;
  end if;
  return r.id;
end
$$;

create function public.void_load(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.loads;
begin
  if not app.has_role('owner') then raise exception 'Only the Owner can void a load.'; end if;
  if nullif(trim(p_reason), '') is null then raise exception 'Give a reason for voiding.'; end if;
  select * into v from public.loads where id = p_id for update;
  if v.id is null then raise exception 'This load no longer exists.'; end if;
  if v.status = 'void' then raise exception 'This load is already void.'; end if;
  if v.journal_entry_id is not null then perform app.reverse_entry(v.journal_entry_id); end if;
  update public.loads set status = 'void', void_reason = trim(p_reason) where id = p_id;
end
$$;

-- Save a new payment, or change one. Every payment posts at once.
create function public.save_payment(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_role public.app_role := app.my_role();
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_old public.payments;
  r public.payments;
  v_customer public.parties;
  v_vendor public.parties;
  v_bank public.bank_accounts;
  e uuid;
begin
  if v_role is null or v_role = 'viewer' then raise exception 'Your role cannot enter payments.'; end if;
  if v_id is not null then
    if v_role = 'entry' then raise exception 'Only the Owner or Accounts can change a payment once it is saved.'; end if;
    select * into v_old from public.payments where id = v_id for update;
    if v_old.id is null then raise exception 'This payment no longer exists.'; end if;
    if v_old.status = 'void' then raise exception 'This payment is void and cannot be changed.'; end if;
    r := v_old;
  else
    r.id := gen_random_uuid();
  end if;

  r.kind := p ->> 'kind';
  if r.kind is null or r.kind not in ('customer_to_vendor', 'customer_to_retro', 'retro_to_vendor') then
    raise exception 'Choose who paid and who was paid.';
  end if;
  r.payment_date := nullif(p ->> 'payment_date', '')::date;
  if r.payment_date is null then raise exception 'Enter the payment date.'; end if;
  r.amount := app.to_num(p ->> 'amount', 'Amount');
  if r.amount is null then raise exception 'Enter the amount. A payment cannot be saved with a reference only.'; end if;
  if r.amount <= 0 then raise exception 'The amount must be more than zero.'; end if;
  r.mode := nullif(upper(trim(p ->> 'mode')), '');
  if r.mode is not null and r.mode not in ('ONLINE', 'IBFT', 'RTGS', 'CHEQUE', 'CASH') then raise exception 'Choose the mode.'; end if;
  r.reference := nullif(trim(p ->> 'reference'), '');
  r.description := nullif(trim(p ->> 'description'), '');

  r.customer_id := null; r.vendor_id := null; r.bank_account_id := null; r.counter_bank := null;
  if r.kind in ('customer_to_vendor', 'customer_to_retro') then
    select * into v_customer from public.parties where id = nullif(p ->> 'customer_id', '')::uuid;
    if v_customer.id is null or not v_customer.is_customer then raise exception 'Choose the customer who paid.'; end if;
    if not v_customer.active and v_customer.id is distinct from v_old.customer_id then raise exception '% is switched off.', v_customer.name; end if;
    r.customer_id := v_customer.id;
  end if;
  if r.kind in ('customer_to_vendor', 'retro_to_vendor') then
    select * into v_vendor from public.parties where id = nullif(p ->> 'vendor_id', '')::uuid;
    if v_vendor.id is null or not v_vendor.is_vendor then raise exception 'Choose the vendor who was paid.'; end if;
    if not v_vendor.active and v_vendor.id is distinct from v_old.vendor_id then raise exception '% is switched off.', v_vendor.name; end if;
    r.vendor_id := v_vendor.id;
  end if;
  if r.kind in ('customer_to_retro', 'retro_to_vendor') then
    select * into v_bank from public.bank_accounts where id = nullif(p ->> 'bank_account_id', '')::uuid;
    if v_bank.id is null then raise exception 'Choose the Retro bank account.'; end if;
    if not v_bank.active and v_bank.id is distinct from v_old.bank_account_id then raise exception '% is switched off.', v_bank.code; end if;
    r.bank_account_id := v_bank.id;
  else
    r.counter_bank := nullif(upper(trim(p ->> 'counter_bank')), '');
  end if;

  -- Post. An unchanged payment keeps its entry; a changed one is reversed and posted again.
  if v_old.id is not null
     and (v_old.payment_date, v_old.kind, v_old.customer_id, v_old.vendor_id, v_old.bank_account_id, v_old.amount)
         is not distinct from (r.payment_date, r.kind, r.customer_id, r.vendor_id, r.bank_account_id, r.amount) then
    null;
  else
    if v_old.journal_entry_id is not null then perform app.reverse_entry(v_old.journal_entry_id); end if;
    e := app.new_entry(r.payment_date, 'payment', r.id, 'Payment');
    if r.kind = 'customer_to_vendor' then
      perform app.add_line(e, 'vendor_payable', r.vendor_id, null, r.amount);
      perform app.add_line(e, 'customer_receivable', r.customer_id, null, -r.amount);
    elsif r.kind = 'customer_to_retro' then
      perform app.add_line(e, 'bank_and_cash', null, r.bank_account_id, r.amount);
      perform app.add_line(e, 'customer_receivable', r.customer_id, null, -r.amount);
    else
      perform app.add_line(e, 'vendor_payable', r.vendor_id, null, r.amount);
      perform app.add_line(e, 'bank_and_cash', null, r.bank_account_id, -r.amount);
    end if;
    r.journal_entry_id := e;
  end if;
  r.status := 'posted';

  if v_id is null then
    insert into public.payments (id, payment_date, kind, customer_id, vendor_id, bank_account_id, counter_bank,
                                 mode, reference, amount, description, status, journal_entry_id)
    values (r.id, r.payment_date, r.kind, r.customer_id, r.vendor_id, r.bank_account_id, r.counter_bank,
            r.mode, r.reference, r.amount, r.description, r.status, r.journal_entry_id);
  else
    update public.payments set
      payment_date = r.payment_date, kind = r.kind, customer_id = r.customer_id, vendor_id = r.vendor_id,
      bank_account_id = r.bank_account_id, counter_bank = r.counter_bank, mode = r.mode, reference = r.reference,
      amount = r.amount, description = r.description, journal_entry_id = r.journal_entry_id
    where id = r.id;
  end if;
  return r.id;
end
$$;

create function public.void_payment(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.payments;
begin
  if not app.has_role('owner') then raise exception 'Only the Owner can void a payment.'; end if;
  if nullif(trim(p_reason), '') is null then raise exception 'Give a reason for voiding.'; end if;
  select * into v from public.payments where id = p_id for update;
  if v.id is null then raise exception 'This payment no longer exists.'; end if;
  if v.status = 'void' then raise exception 'This payment is already void.'; end if;
  if v.journal_entry_id is not null then perform app.reverse_entry(v.journal_entry_id); end if;
  update public.payments set status = 'void', void_reason = trim(p_reason) where id = p_id;
end
$$;

revoke all on function public.save_load(jsonb) from public, anon;
revoke all on function public.void_load(uuid, text) from public, anon;
revoke all on function public.save_payment(jsonb) from public, anon;
revoke all on function public.void_payment(uuid, text) from public, anon;
grant execute on function public.save_load(jsonb) to authenticated;
grant execute on function public.void_load(uuid, text) to authenticated;
grant execute on function public.save_payment(jsonb) to authenticated;
grant execute on function public.void_payment(uuid, text) to authenticated;
comment on function public.save_load(jsonb) is 'Checks the role itself: entry and above; posted loads Owner or Accounts.';
comment on function public.void_load(uuid, text) is 'Owner only: checks app.has_role(''owner'').';
comment on function public.save_payment(jsonb) is 'Checks the role itself: entry and above; changes Owner or Accounts.';
comment on function public.void_payment(uuid, text) is 'Owner only: checks app.has_role(''owner'').';

-- A customer's or vendor's ledger: one row per current load or payment, with the running balance.
-- Customer side: balance = receivable (debits up). Vendor side: balance = payable (credits up).
create function public.party_ledger(p_party uuid, p_side text)
returns table (
  entry_date date, source_type text, source_id uuid, debit numeric, credit numeric, balance numeric,
  tanker text, product text, origin text, destination text, other_party text, qty numeric, rate numeric,
  reporting_date date, due_date date, bank text, mode text, reference text, payment_kind text
)
language sql stable set search_path = '' as $$
  with lines as (
    select e.entry_date, e.source_type, e.source_id, e.created_at, l.debit, l.credit
    from public.journal_lines l
    join public.journal_entries e on e.id = l.entry_id and e.status = 'posted'
    join public.accounts a on a.id = l.account_id
    where l.party_id = p_party
      and a.code = case p_side when 'customer' then 'customer_receivable' when 'vendor' then 'vendor_payable' end
  )
  select li.entry_date, li.source_type, li.source_id, li.debit, li.credit,
    sum(case when p_side = 'customer' then li.debit - li.credit else li.credit - li.debit end)
      over (order by li.entry_date, case li.source_type when 'load' then 0 else 1 end, li.created_at, li.source_id
            rows between unbounded preceding and current row),
    t.registration, pr.code, o.name, d.name,
    case
      when li.source_type = 'load' then case when p_side = 'customer' then lv.name else lc.name end
      when pm.kind = 'customer_to_vendor' then case when p_side = 'customer' then pv.name else pc.name end
      when pm.kind = 'customer_to_retro' then 'Retro Fuels'
      else 'Retro'
    end,
    case when p_side = 'customer' then ld.delivered_qty else ld.loading_qty end,
    case when p_side = 'customer' then ld.selling_rate else ld.purchasing_rate end,
    ld.reporting_date,
    case when p_side = 'customer' then ld.customer_due_date else ld.vendor_due_date end,
    coalesce(pm.counter_bank, ba.code), pm.mode, pm.reference, pm.kind
  from lines li
  left join public.loads ld on li.source_type = 'load' and ld.id = li.source_id
  left join public.tankers t on t.id = ld.tanker_id
  left join public.products pr on pr.id = ld.product_id
  left join public.origins o on o.id = ld.origin_id
  left join public.destinations d on d.id = ld.destination_id
  left join public.parties lv on lv.id = ld.vendor_id
  left join public.parties lc on lc.id = ld.customer_id
  left join public.payments pm on li.source_type = 'payment' and pm.id = li.source_id
  left join public.parties pv on pv.id = pm.vendor_id
  left join public.parties pc on pc.id = pm.customer_id
  left join public.bank_accounts ba on ba.id = pm.bank_account_id
  order by li.entry_date, case li.source_type when 'load' then 0 else 1 end, li.created_at, li.source_id
$$;
revoke all on function public.party_ledger(uuid, text) from public, anon;
grant execute on function public.party_ledger(uuid, text) to authenticated;

-- Payments are set against a customer's loads oldest first (by loading date) to give each load
-- its paid / part paid / unpaid status and what is overdue. Worked out each time; nothing is stored.
create view public.customer_load_status with (security_invoker = true) as
with paid as (
  -- Everything credited to the customer other than loads (payments now; adjustments later), net of reversals.
  select l.party_id as customer_id, sum(l.credit - l.debit) filter (where e.source_type <> 'load') as paid
  from public.journal_lines l
  join public.journal_entries e on e.id = l.entry_id
  join public.accounts a on a.id = l.account_id and a.code = 'customer_receivable'
  group by l.party_id
), loads as (
  select ld.id as load_id, ld.customer_id, ld.loading_date, ld.customer_due_date, ld.total_receivable,
    sum(ld.total_receivable) over (partition by ld.customer_id order by ld.loading_date, ld.created_at, ld.id) as running
  from public.loads ld
  where ld.status = 'posted'
)
select x.load_id, x.customer_id, x.customer_due_date, x.total_receivable, x.unpaid,
  case when x.unpaid <= 0 then 'paid' when x.unpaid >= x.total_receivable then 'unpaid' else 'part_paid' end as pay_status,
  (x.customer_due_date is not null and x.customer_due_date < app.today() and x.unpaid > 0) as overdue
from (
  select lo.*, least(lo.total_receivable, greatest(0, lo.running - coalesce(p.paid, 0))) as unpaid
  from loads lo left join paid p on p.customer_id = lo.customer_id
) x;

-- One row per party: net receivable, net payable, overdue, due in the next 7 days, last payment.
create view public.party_balances with (security_invoker = true) as
select p.id as party_id,
  coalesce((select sum(l.debit - l.credit) from public.journal_lines l
            join public.accounts a on a.id = l.account_id and a.code = 'customer_receivable'
            where l.party_id = p.id), 0) as net_receivable,
  coalesce((select sum(l.credit - l.debit) from public.journal_lines l
            join public.accounts a on a.id = l.account_id and a.code = 'vendor_payable'
            where l.party_id = p.id), 0) as net_payable,
  coalesce((select sum(s.unpaid) from public.customer_load_status s where s.customer_id = p.id and s.overdue), 0) as overdue,
  coalesce((select sum(s.unpaid) from public.customer_load_status s
            where s.customer_id = p.id and s.customer_due_date between app.today() and app.today() + 7), 0) as due_next_7_days,
  (select max(pm.payment_date) from public.payments pm where pm.status = 'posted' and pm.customer_id = p.id) as last_paid_by,
  (select max(pm.payment_date) from public.payments pm where pm.status = 'posted' and pm.vendor_id = p.id) as last_paid_to
from public.parties p;

grant select on public.customer_load_status to authenticated;
grant select on public.party_balances to authenticated;
grant execute on function app.today() to authenticated;

-- Balance of each Retro bank account and cash, from the entries in this system.
create view public.bank_balances with (security_invoker = true) as
select b.id as bank_account_id, coalesce(sum(l.debit - l.credit), 0) as balance
from public.bank_accounts b
left join public.journal_lines l on l.bank_account_id = b.id
group by b.id;
grant select on public.bank_balances to authenticated;
