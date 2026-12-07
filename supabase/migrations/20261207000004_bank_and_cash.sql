-- Retro Fuels, step 4: bank and cash.
-- Money in and out of Retro's accounts under a category, transfers between accounts (petty cash top-ups too),
-- and un-claimed deposits that move to the customer's ledger once the payer is known (owner, 7 Dec 2026).
-- Salaries, loans, pumps and petty cash are in scope (owner, 7 Dec 2026): they are categories (accounts).

-- 1. Accounts become a list the owner can add to. System accounts are used by the postings and stay fixed.
alter table public.accounts
  add column section text,
  add column system boolean not null default false,
  add column active boolean not null default true,
  add column created_by uuid,
  add column updated_at timestamptz not null default now(),
  add column updated_by uuid;
alter table public.accounts alter column code set default ('a_' || substr(md5(gen_random_uuid()::text), 1, 12));
update public.accounts set system = true, section = case code
  when 'customer_receivable' then 'Receivable from customer'
  when 'vendor_payable' then 'Payable'
  when 'bank_and_cash' then 'Bank'
  else 'Rate G/L, withdraw, comm & exp' end;

insert into public.accounts (code, name, type, section, system) values
  ('unclaimed_suspense', 'Suspense a/c (un-claimed payment)', 'liability', 'Other payable', true);

-- Categories, named as in the main sheet (handover 5.4). The owner can rename them, switch them off or add more.
insert into public.accounts (name, type, section) values
  ('Security deposit, Rahim Yar Khan pump', 'asset', 'Other receivable'),
  ('Security deposit, BE-Energy petrol pump', 'asset', 'Other receivable'),
  ('Investment in Al-Makkah pump', 'asset', 'Other receivable'),
  ('Receivable from Al-Makkah pump', 'asset', 'Other receivable'),
  ('Personal investment (Farid Sb)', 'asset', 'Other receivable'),
  ('Loan receivable', 'asset', 'Other receivable'),
  ('Other receivable', 'asset', 'Other receivable'),
  ('Capital investment', 'equity', 'Investment'),
  ('Advances paid to vendors', 'asset', 'Investment'),
  ('Sale of vehicle', 'income', 'Investment'),
  ('Other income', 'income', 'Rate G/L, withdraw, comm & exp'),
  ('Personal expenses (withdrawal)', 'equity', 'Rate G/L, withdraw, comm & exp'),
  ('Commission paid', 'expense', 'Rate G/L, withdraw, comm & exp'),
  ('Retro Fuels expenses', 'expense', 'Rate G/L, withdraw, comm & exp'),
  ('Staff entertainment', 'expense', 'Rate G/L, withdraw, comm & exp'),
  ('Salary', 'expense', 'Rate G/L, withdraw, comm & exp'),
  ('Bank charges', 'expense', 'Rate G/L, withdraw, comm & exp'),
  ('Other payable', 'liability', 'Other payable'),
  ('Loan payable', 'liability', 'Other payable'),
  ('Income tax (staff) payable', 'liability', 'Other payable'),
  ('Sales tax payable', 'liability', 'Payable');

create trigger stamp before insert or update on public.accounts for each row execute function app.stamp();
create trigger audit after insert or update or delete on public.accounts for each row execute function app.audit('id');
grant insert (name, type, section) on public.accounts to authenticated;
grant update (name, type, section, active) on public.accounts to authenticated;
create policy "owner adds categories" on public.accounts for insert to authenticated
  with check ((select app.has_role('owner')) and not system and dimension is null);
create policy "owner changes categories" on public.accounts for update to authenticated
  using ((select app.has_role('owner')) and not system) with check ((select app.has_role('owner')) and not system);

-- 2. Un-claimed deposits are payments into a Retro account with no payer yet.
alter table public.payments drop constraint payments_kind_check;
alter table public.payments drop constraint payments_check;
alter table public.payments add constraint payments_kind_check
  check (kind in ('customer_to_vendor', 'customer_to_retro', 'retro_to_vendor', 'unclaimed'));
alter table public.payments add constraint payments_parties_check check (case kind
  when 'customer_to_vendor' then customer_id is not null and vendor_id is not null and bank_account_id is null
  when 'customer_to_retro' then customer_id is not null and vendor_id is null and bank_account_id is not null
  when 'retro_to_vendor' then customer_id is null and vendor_id is not null and bank_account_id is not null
  when 'unclaimed' then customer_id is null and vendor_id is null and bank_account_id is not null
end);
alter table public.payments add column matched_at timestamptz, add column matched_by uuid;

-- 3. Bank entries: money in, money out, or a transfer between Retro's own accounts.
alter table public.journal_entries drop constraint journal_entries_source_type_check;
alter table public.journal_entries add constraint journal_entries_source_type_check
  check (source_type in ('load', 'payment', 'bank_entry'));

create table public.bank_entries (
  id                 uuid primary key default gen_random_uuid(),
  entry_date         date not null,
  kind               text not null check (kind in ('in', 'out', 'transfer')),
  bank_account_id    uuid not null references public.bank_accounts (id),  -- for a transfer: from
  to_bank_account_id uuid references public.bank_accounts (id),           -- transfer only
  account_id         uuid references public.accounts (id),                -- the category, for money in or out
  amount             numeric(18, 2) not null check (amount > 0),
  particulars        text,
  instrument         text,
  status             text not null default 'posted' check (status in ('posted', 'void')),
  void_reason        text,
  journal_entry_id   uuid references public.journal_entries (id),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  check (case kind
    when 'transfer' then to_bank_account_id is not null and to_bank_account_id <> bank_account_id and account_id is null
    else to_bank_account_id is null and account_id is not null
  end)
);
create index bank_entries_date on public.bank_entries (entry_date);
create trigger stamp before insert or update on public.bank_entries for each row execute function app.stamp();
create trigger audit after insert or update or delete on public.bank_entries for each row execute function app.audit('id');
alter table public.bank_entries enable row level security;
revoke all on public.bank_entries from anon, authenticated;
grant select on public.bank_entries to authenticated;
create policy "signed-in users with a role read" on public.bank_entries for select to authenticated
  using ((select app.my_role()) is not null);

-- Save a new bank entry or transfer, or change one. Owner and Accounts only.
create function public.save_bank_entry(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_old public.bank_entries;
  r public.bank_entries;
  v_bank public.bank_accounts;
  v_to public.bank_accounts;
  v_acct public.accounts;
  e uuid;
begin
  if not app.has_role('owner', 'accounts') then raise exception 'Only the Owner or Accounts can enter bank entries.'; end if;
  if v_id is not null then
    select * into v_old from public.bank_entries where id = v_id for update;
    if v_old.id is null then raise exception 'This entry no longer exists.'; end if;
    if v_old.status = 'void' then raise exception 'This entry is void and cannot be changed.'; end if;
    r := v_old;
  else
    r.id := gen_random_uuid();
  end if;

  r.kind := p ->> 'kind';
  if r.kind is null or r.kind not in ('in', 'out', 'transfer') then raise exception 'Choose money in, money out or transfer.'; end if;
  r.entry_date := nullif(p ->> 'entry_date', '')::date;
  if r.entry_date is null then raise exception 'Enter the date.'; end if;
  r.amount := app.to_num(p ->> 'amount', 'Amount');
  if r.amount is null then raise exception 'Enter the amount.'; end if;
  if r.amount <= 0 then raise exception 'The amount must be more than zero.'; end if;
  r.particulars := nullif(trim(p ->> 'particulars'), '');
  r.instrument := nullif(trim(p ->> 'instrument'), '');

  select * into v_bank from public.bank_accounts where id = nullif(p ->> 'bank_account_id', '')::uuid;
  if v_bank.id is null then raise exception 'Choose the Retro account.'; end if;
  if not v_bank.active and v_bank.id is distinct from v_old.bank_account_id then raise exception '% is switched off.', v_bank.code; end if;
  r.bank_account_id := v_bank.id;
  r.to_bank_account_id := null;
  r.account_id := null;

  if r.kind = 'transfer' then
    select * into v_to from public.bank_accounts where id = nullif(p ->> 'to_bank_account_id', '')::uuid;
    if v_to.id is null then raise exception 'Choose the account the money went to.'; end if;
    if v_to.id = v_bank.id then raise exception 'A transfer needs two different accounts.'; end if;
    if not v_to.active and v_to.id is distinct from v_old.to_bank_account_id then raise exception '% is switched off.', v_to.code; end if;
    r.to_bank_account_id := v_to.id;
  else
    select * into v_acct from public.accounts where id = nullif(p ->> 'account_id', '')::uuid;
    if v_acct.id is null or v_acct.system or v_acct.dimension is not null then
      raise exception 'Choose what the money was for.';
    end if;
    if not v_acct.active and v_acct.id is distinct from v_old.account_id then raise exception '% is switched off.', v_acct.name; end if;
    r.account_id := v_acct.id;
  end if;

  -- Post. An unchanged entry keeps its postings; a changed one is reversed and posted again.
  if v_old.id is not null
     and (v_old.entry_date, v_old.kind, v_old.bank_account_id, v_old.to_bank_account_id, v_old.account_id, v_old.amount)
         is not distinct from (r.entry_date, r.kind, r.bank_account_id, r.to_bank_account_id, r.account_id, r.amount) then
    null;
  else
    if v_old.journal_entry_id is not null then perform app.reverse_entry(v_old.journal_entry_id); end if;
    e := app.new_entry(r.entry_date, 'bank_entry', r.id, 'Bank entry');
    if r.kind = 'transfer' then
      perform app.add_line(e, 'bank_and_cash', null, r.to_bank_account_id, r.amount);
      perform app.add_line(e, 'bank_and_cash', null, r.bank_account_id, -r.amount);
    else
      perform app.add_line(e, 'bank_and_cash', null, r.bank_account_id, case r.kind when 'in' then r.amount else -r.amount end);
      insert into public.journal_lines (entry_id, account_id, debit, credit)
      values (e, r.account_id, case r.kind when 'out' then r.amount else 0 end, case r.kind when 'in' then r.amount else 0 end);
    end if;
    r.journal_entry_id := e;
  end if;
  r.status := 'posted';

  if v_id is null then
    insert into public.bank_entries (id, entry_date, kind, bank_account_id, to_bank_account_id, account_id, amount,
                                     particulars, instrument, status, journal_entry_id)
    values (r.id, r.entry_date, r.kind, r.bank_account_id, r.to_bank_account_id, r.account_id, r.amount,
            r.particulars, r.instrument, r.status, r.journal_entry_id);
  else
    update public.bank_entries set
      entry_date = r.entry_date, kind = r.kind, bank_account_id = r.bank_account_id, to_bank_account_id = r.to_bank_account_id,
      account_id = r.account_id, amount = r.amount, particulars = r.particulars, instrument = r.instrument,
      journal_entry_id = r.journal_entry_id
    where id = r.id;
  end if;
  return r.id;
end
$$;

create function public.void_bank_entry(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.bank_entries;
begin
  if not app.has_role('owner') then raise exception 'Only the Owner can void a bank entry.'; end if;
  if nullif(trim(p_reason), '') is null then raise exception 'Give a reason for voiding.'; end if;
  select * into v from public.bank_entries where id = p_id for update;
  if v.id is null then raise exception 'This entry no longer exists.'; end if;
  if v.status = 'void' then raise exception 'This entry is already void.'; end if;
  if v.journal_entry_id is not null then perform app.reverse_entry(v.journal_entry_id); end if;
  update public.bank_entries set status = 'void', void_reason = trim(p_reason) where id = p_id;
end
$$;

-- 4. Payments: same rules as before, plus un-claimed deposits (Dr bank, Cr suspense).
-- Giving an un-claimed deposit its customer moves it to that customer's ledger: the suspense is cleared,
-- the customer is credited on the deposit date, and the bank balance does not change.
create or replace function public.save_payment(p jsonb) returns uuid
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
  if r.kind is null or r.kind not in ('customer_to_vendor', 'customer_to_retro', 'retro_to_vendor', 'unclaimed') then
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
  if r.kind in ('customer_to_retro', 'retro_to_vendor', 'unclaimed') then
    select * into v_bank from public.bank_accounts where id = nullif(p ->> 'bank_account_id', '')::uuid;
    if v_bank.id is null then raise exception 'Choose the Retro bank account.'; end if;
    if not v_bank.active and v_bank.id is distinct from v_old.bank_account_id then raise exception '% is switched off.', v_bank.code; end if;
    r.bank_account_id := v_bank.id;
  else
    r.counter_bank := nullif(upper(trim(p ->> 'counter_bank')), '');
  end if;

  -- Matched from un-claimed: record when and by whom. Back to un-claimed: clear it.
  if v_old.kind = 'unclaimed' and r.kind = 'customer_to_retro' then
    r.matched_at := now(); r.matched_by := auth.uid();
  elsif r.kind = 'unclaimed' then
    r.matched_at := null; r.matched_by := null;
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
    elsif r.kind = 'unclaimed' then
      perform app.add_line(e, 'bank_and_cash', null, r.bank_account_id, r.amount);
      perform app.add_line(e, 'unclaimed_suspense', null, null, -r.amount);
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
      amount = r.amount, description = r.description, journal_entry_id = r.journal_entry_id,
      matched_at = r.matched_at, matched_by = r.matched_by
    where id = r.id;
  end if;
  return r.id;
end
$$;

-- Give an un-claimed deposit its customer. Owner and Accounts (it changes a saved payment).
create function public.match_unclaimed(p_payment uuid, p_customer uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v public.payments;
begin
  select * into v from public.payments where id = p_payment;
  if v.id is null or v.kind <> 'unclaimed' or v.status <> 'posted' then
    raise exception 'This deposit is no longer un-claimed.';
  end if;
  return public.save_payment(jsonb_build_object(
    'id', v.id, 'kind', 'customer_to_retro', 'payment_date', v.payment_date, 'customer_id', p_customer,
    'bank_account_id', v.bank_account_id, 'mode', v.mode, 'reference', v.reference, 'amount', v.amount::text,
    'description', v.description));
end
$$;

-- One Retro account's entries with the running balance: payments, bank entries and transfers.
create function public.bank_ledger(p_bank uuid)
returns table (entry_date date, source_type text, source_id uuid, money_in numeric, money_out numeric, balance numeric,
               particulars text, instrument text)
language sql stable set search_path = '' as $$
  with lines as (
    select e.entry_date, e.source_type, e.source_id, e.created_at, l.debit, l.credit
    from public.journal_lines l
    join public.journal_entries e on e.id = l.entry_id and e.status = 'posted'
    where l.bank_account_id = p_bank
  )
  select li.entry_date, li.source_type, li.source_id, li.debit, li.credit,
    sum(li.debit - li.credit) over (order by li.entry_date, li.created_at, li.source_id rows between unbounded preceding and current row),
    case
      when pm.kind = 'customer_to_retro' then 'Received from ' || pc.name
      when pm.kind = 'unclaimed' then 'Un-claimed deposit'
      when pm.kind = 'retro_to_vendor' then 'Paid to ' || pv.name
      when be.kind = 'transfer' and li.debit > 0 then 'Transfer from ' || bf.code
      when be.kind = 'transfer' then 'Transfer to ' || bt.code
      when be.id is not null then a.name
    end || coalesce(' · ' || coalesce(pm.description, be.particulars), ''),
    coalesce(pm.reference, be.instrument)
  from lines li
  left join public.payments pm on li.source_type = 'payment' and pm.id = li.source_id
  left join public.parties pc on pc.id = pm.customer_id
  left join public.parties pv on pv.id = pm.vendor_id
  left join public.bank_entries be on li.source_type = 'bank_entry' and be.id = li.source_id
  left join public.accounts a on a.id = be.account_id
  left join public.bank_accounts bf on bf.id = be.bank_account_id
  left join public.bank_accounts bt on bt.id = be.to_bank_account_id
  order by li.entry_date, li.created_at, li.source_id
$$;

revoke all on function public.save_bank_entry(jsonb) from public, anon;
revoke all on function public.void_bank_entry(uuid, text) from public, anon;
revoke all on function public.match_unclaimed(uuid, uuid) from public, anon;
revoke all on function public.bank_ledger(uuid) from public, anon;
grant execute on function public.save_bank_entry(jsonb) to authenticated;
grant execute on function public.void_bank_entry(uuid, text) to authenticated;
grant execute on function public.match_unclaimed(uuid, uuid) to authenticated;
grant execute on function public.bank_ledger(uuid) to authenticated;
comment on function public.save_bank_entry(jsonb) is 'Owner or Accounts only: checks app.has_role itself.';
comment on function public.void_bank_entry(uuid, text) is 'Owner only: checks app.has_role(''owner'').';
comment on function public.match_unclaimed(uuid, uuid) is 'Owner or Accounts only, through save_payment.';
