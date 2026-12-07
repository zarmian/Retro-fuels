-- Retro Fuels, step 6: dashboard.
-- Rate gain per litre, kept with each load so loads with a loss or an unusual margin can be found quickly.
alter table public.loads add column gain_per_litre numeric generated always as (selling_rate - purchasing_rate) stored;
create index loads_gain_per_litre on public.loads (gain_per_litre) where status = 'posted';
