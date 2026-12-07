-- Retro Fuels, step 7: reports.
-- 1. Ledgers get a row number (seq) so long ledgers can be read in pages in a fixed order.
-- 2. account_balances: the books added up by account, as of a date, for the trial balance and the main summary.

drop function public.party_ledger(uuid, text);
create function public.party_ledger(p_party uuid, p_side text)
returns table (
  seq bigint, entry_date date, source_type text, source_id uuid, debit numeric, credit numeric, balance numeric,
  tanker text, product text, origin text, destination text, other_party text, qty numeric, rate numeric,
  reporting_date date, due_date date, bank text, mode text, reference text, payment_kind text
)
language sql stable set search_path = '' as $$
  with lines as (
    select e.entry_date, e.source_type, e.source_id, e.created_at, l.debit, l.credit,
      row_number() over (order by e.entry_date, case e.source_type when 'load' then 0 else 1 end, e.created_at, e.source_id) as seq
    from public.journal_lines l
    join public.journal_entries e on e.id = l.entry_id and e.status = 'posted'
    join public.accounts a on a.id = l.account_id
    where l.party_id = p_party
      and a.code = case p_side when 'customer' then 'customer_receivable' when 'vendor' then 'vendor_payable' end
  )
  select li.seq, li.entry_date, li.source_type, li.source_id, li.debit, li.credit,
    sum(case when p_side = 'customer' then li.debit - li.credit else li.credit - li.debit end)
      over (order by li.seq rows between unbounded preceding and current row),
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
  order by li.seq
$$;
revoke all on function public.party_ledger(uuid, text) from public, anon;
grant execute on function public.party_ledger(uuid, text) to authenticated;

drop function public.bank_ledger(uuid);
create function public.bank_ledger(p_bank uuid)
returns table (seq bigint, entry_date date, source_type text, source_id uuid, money_in numeric, money_out numeric, balance numeric,
               particulars text, instrument text)
language sql stable set search_path = '' as $$
  with lines as (
    select e.entry_date, e.source_type, e.source_id, e.created_at, l.debit, l.credit,
      row_number() over (order by e.entry_date, e.created_at, e.source_id, l.debit) as seq
    from public.journal_lines l
    join public.journal_entries e on e.id = l.entry_id and e.status = 'posted'
    where l.bank_account_id = p_bank
  )
  select li.seq, li.entry_date, li.source_type, li.source_id, li.debit, li.credit,
    sum(li.debit - li.credit) over (order by li.seq rows between unbounded preceding and current row),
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
  order by li.seq
$$;
revoke all on function public.bank_ledger(uuid) from public, anon;
grant execute on function public.bank_ledger(uuid) to authenticated;

-- The books added up as of a date. balance = debits less credits.
-- With p_detail, customer and vendor accounts are split by party and the bank account by Retro account.
create function public.account_balances(p_as_of date, p_detail boolean)
returns table (
  account_id uuid, code text, account_name text, type text, section text, system boolean,
  party_id uuid, party_name text, bank_account_id uuid, bank_code text, debit numeric, credit numeric, balance numeric
)
language sql stable set search_path = '' as $$
  select a.id, a.code, a.name, a.type, a.section, a.system,
    case when p_detail then l.party_id end, case when p_detail then p.name end,
    case when p_detail then l.bank_account_id end, case when p_detail then b.code end,
    sum(l.debit), sum(l.credit), sum(l.debit - l.credit)
  from public.journal_lines l
  join public.journal_entries e on e.id = l.entry_id
  join public.accounts a on a.id = l.account_id
  left join public.parties p on p.id = l.party_id
  left join public.bank_accounts b on b.id = l.bank_account_id
  where e.entry_date <= p_as_of
  group by a.id, a.code, a.name, a.type, a.section, a.system,
    case when p_detail then l.party_id end, case when p_detail then p.name end,
    case when p_detail then l.bank_account_id end, case when p_detail then b.code end
  order by a.section, a.name, 8, 10
$$;
revoke all on function public.account_balances(date, boolean) from public, anon;
grant execute on function public.account_balances(date, boolean) to authenticated;
