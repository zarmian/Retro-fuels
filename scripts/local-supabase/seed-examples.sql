-- Worked examples from the handover (section 14), entered through the same functions the screens use.
insert into public.parties (name, is_customer, is_vendor, credit_days_as_customer, credit_days_as_vendor, tags) values
  ('Euro Oil (Pvt) Ltd', false, true, null, 7, '{}'),
  ('Hascol', false, true, null, 7, '{}'),
  ('Bakri', false, true, null, 7, '{}'),
  ('Sheikh Azhar C/O Kh. Zahid', true, false, 7, null, '{GROUP}'),
  ('Malik Munir Pakpattan', true, false, 7, null, '{GROUP}'),
  ('Soomro Oil Trader', true, false, 7, null, '{}');

-- Act as the test owner.
select set_config('request.jwt.claims', json_build_object('sub', (select user_id from public.user_profiles where role = 'owner'))::text, false);

do $$
declare
  pmg uuid := (select id from public.products where code = 'PMG');
  pq uuid := (select id from public.origins where name = 'PQ');
  chak uuid := (select id from public.destinations where name = 'Chakpirana');
  vehari uuid := (select id from public.destinations where name = 'Vehari');
  euro uuid := (select id from public.parties where name = 'Euro Oil (Pvt) Ltd');
  hascol uuid := (select id from public.parties where name = 'Hascol');
  bakri uuid := (select id from public.parties where name = 'Bakri');
  azhar uuid := (select id from public.parties where name like 'Sheikh Azhar%');
  munir uuid := (select id from public.parties where name like 'Malik Munir%');
  soomro uuid := (select id from public.parties where name like 'Soomro%');
  hbl uuid := (select id from public.bank_accounts where code = 'HBL-8555');
  mcb uuid := (select id from public.bank_accounts where code = 'MCB-7498');
  cash uuid := (select id from public.bank_accounts where code = 'CASH IN HAND');
  trip jsonb;
begin
  trip := jsonb_build_object('product_id', pmg, 'origin_id', pq, 'destination_id', chak);
  -- D: 20 Dec 2022, Bakri
  perform public.save_load(trip || jsonb_build_object('tanker', 'TLG-637', 'loading_date', '2022-12-20', 'reporting_date', '2022-12-22',
    'vendor_id', bakri, 'loading_qty', '50000', 'purchase_base', '208.8', 'purchase_adjustments', jsonb_build_array('-0.8352'),
    'customer_id', azhar, 'delivered_qty', '50000', 'sell_base', '208.88', 'sell_adjustments', jsonb_build_array('-0.62664')));
  -- A, C, B: June 2024
  perform public.save_load(trip || jsonb_build_object('tanker', 'TLG-637', 'loading_date', '2024-06-22', 'reporting_date', '2024-06-25',
    'vendor_id', euro, 'loading_qty', '50000', 'purchase_base', '260.94', 'purchase_adjustments', jsonb_build_array('-3', '-10.2'),
    'customer_id', azhar, 'delivered_qty', '50000', 'sell_base', '250.78'));
  perform public.save_load(trip || jsonb_build_object('tanker', 'TLZ-937', 'loading_date', '2024-06-23', 'reporting_date', '2024-06-25',
    'vendor_id', hascol, 'loading_qty', '48000', 'purchase_base', '250.63', 'purchase_adjustments', jsonb_build_array('-3.25'),
    'customer_id', azhar, 'delivered_qty', '48000', 'sell_base', '250.78'));
  perform public.save_load(trip || jsonb_build_object('tanker', 'TLG-637', 'loading_date', '2024-06-28',
    'vendor_id', euro, 'loading_qty', '50000', 'purchase_base', '247.74',
    'customer_id', azhar, 'delivered_qty', '50000', 'sell_base', '250.78', 'sell_adjustments', jsonb_build_array('-1', '+7.45')));
  -- F: 1 Sep 2024, Euro to Malik Munir, PQ to Vehari
  perform public.save_load(jsonb_build_object('product_id', pmg, 'origin_id', pq, 'destination_id', vehari, 'tanker', 'JQ-0809',
    'loading_date', '2024-09-01', 'reporting_date', '2024-09-03', 'vendor_id', euro, 'loading_qty', '40000', 'purchase_base', '245.69',
    'customer_id', munir, 'delivered_qty', '40000', 'sell_base', '251.72'));
  -- A load with a shortage and one sold at a loss (both made up for testing).
  perform public.save_load(trip || jsonb_build_object('tanker', 'TMG-678', 'loading_date', '2024-09-02', 'reporting_date', '2024-09-04',
    'vendor_id', hascol, 'loading_qty', '48000', 'purchase_base', '235.69',
    'customer_id', soomro, 'delivered_qty', '47950', 'sell_base', '237.72'));
  perform public.save_load(trip || jsonb_build_object('tanker', 'K-9399', 'loading_date', '2024-09-03',
    'vendor_id', euro, 'loading_qty', '50000', 'purchase_base', '240',
    'customer_id', soomro, 'delivered_qty', '50000', 'sell_base', '239.5'));
  -- An unsold load.
  perform public.save_load(trip || jsonb_build_object('tanker', 'TMA-801', 'loading_date', '2024-09-04',
    'vendor_id', euro, 'loading_qty', '50000', 'purchase_base', '244.95'));

  -- H: Sheikh Azhar paid Euro directly; a payment into HBL; Retro paid Euro; an un-claimed deposit.
  perform public.save_payment(jsonb_build_object('kind', 'customer_to_vendor', 'payment_date', '2024-06-26', 'customer_id', azhar,
    'vendor_id', euro, 'counter_bank', 'MBL', 'mode', 'ONLINE', 'reference', '822317', 'amount', '700000'));
  perform public.save_payment(jsonb_build_object('kind', 'customer_to_retro', 'payment_date', '2024-06-27', 'customer_id', azhar,
    'bank_account_id', hbl, 'mode', 'ONLINE', 'reference', '97833231', 'amount', '470000'));
  perform public.save_payment(jsonb_build_object('kind', 'retro_to_vendor', 'payment_date', '2024-06-28', 'vendor_id', euro,
    'bank_account_id', hbl, 'mode', 'RTGS', 'reference', '1798/14571943', 'amount', '400000'));
  perform public.save_payment(jsonb_build_object('kind', 'unclaimed', 'payment_date', '2024-07-01', 'bank_account_id', mcb,
    'reference', '3168026', 'amount', '1000000'));

  -- Bank and cash: capital in, salary out, petty cash top-up, an office expense.
  perform public.save_bank_entry(jsonb_build_object('kind', 'in', 'entry_date', '2024-06-20', 'bank_account_id', hbl,
    'account_id', (select id from public.accounts where name = 'Capital investment'), 'amount', '5000000', 'particulars', 'Farid Sb'));
  perform public.save_bank_entry(jsonb_build_object('kind', 'out', 'entry_date', '2024-06-30', 'bank_account_id', hbl,
    'account_id', (select id from public.accounts where name = 'Salary'), 'amount', '250000', 'instrument', 'CHQ 1001'));
  perform public.save_bank_entry(jsonb_build_object('kind', 'transfer', 'entry_date', '2024-07-01', 'bank_account_id', hbl,
    'to_bank_account_id', cash, 'amount', '50000', 'instrument', 'CHQ 1002'));
  perform public.save_bank_entry(jsonb_build_object('kind', 'out', 'entry_date', '2024-07-02', 'bank_account_id', cash,
    'account_id', (select id from public.accounts where name = 'Staff entertainment'), 'amount', '3500'));
end
$$;
