import 'server-only'
import { getBalances } from './balances'
import { todayIso } from './dates'
import { compare, parseDec, sum, type Dec } from './money'
import { getOptions } from './options'
import { createClient } from './supabase/server'

const ZERO: Dec = { v: BigInt(0), s: 0 }
const dec = (x: unknown) => parseDec(x as string | number | null) ?? ZERO

/** Everything the dashboard shows, worked out from the books and the loads. */
export async function getDashboard() {
  const supabase = await createClient()
  const today = todayIso()
  const monthStart = `${today.slice(0, 8)}01`
  const todayStart = `${today}T00:00:00+05:00` // Karachi is UTC+5 all year
  const options = await getOptions()
  const warning = options.rateGainWarning

  let fixing = supabase.from('loads').select('id', { count: 'exact', head: true }).eq('status', 'posted')
  fixing = warning ? fixing.or(`gain_per_litre.lt.0,gain_per_litre.gt.${warning}`) : fixing.lt('gain_per_litre', 0)

  const [balances, month, oldest, unsold, notReported, fixingCount, unclaimed, loadsToday, paymentsToday] = await Promise.all([
    getBalances(),
    supabase.from('loads').select('loading_date, loading_qty, rate_gain, status').gte('loading_date', monthStart).lte('loading_date', today).neq('status', 'void'),
    supabase.from('customer_load_status').select('customer_due_date').eq('overdue', true).order('customer_due_date').limit(1),
    supabase.from('loads').select('loading_qty').eq('status', 'unsold'),
    supabase.from('loads').select('id', { count: 'exact', head: true }).neq('status', 'void').is('reporting_date', null),
    fixing,
    supabase.from('payments').select('amount, bank_account_id').eq('kind', 'unclaimed').eq('status', 'posted'),
    supabase.from('loads')
      .select(`id, loading_qty, selling_rate, rate_gain, tanker:tankers(registration), origin:origins(name), destination:destinations(name),
        customer:parties!loads_customer_id_fkey(name)`)
      .gte('created_at', todayStart).neq('status', 'void').order('created_at', { ascending: false }),
    supabase.from('payments')
      .select(`id, kind, amount, reference, counter_bank, customer:parties!payments_customer_id_fkey(name),
        vendor:parties!payments_vendor_id_fkey(name), bank:bank_accounts(code)`)
      .gte('created_at', todayStart).eq('status', 'posted').order('created_at', { ascending: false }),
  ])

  // A figure that fails to load is reported on the screen, never shown as a quiet zero.
  const errors = [month, oldest, unsold, notReported, fixingCount, unclaimed, loadsToday, paymentsToday]
    .map((r) => r.error?.message)
    .filter((e): e is string => Boolean(e))

  const parties = [...balances.parties.values()]
  const customers = new Map(options.customers.map((c) => [c.id, c.name]))
  const vendors = new Map(options.vendors.map((v) => [v.id, v.name]))
  const receivable = sum(parties.filter((p) => customers.has(p.party_id)).map((p) => dec(p.net_receivable)))
  const overdueParties = parties.filter((p) => customers.has(p.party_id) && dec(p.overdue).v > BigInt(0))
  const overdue = sum(overdueParties.map((p) => dec(p.overdue)))
  const vendorBalances = parties.filter((p) => vendors.has(p.party_id))
  const payable = sum(vendorBalances.map((p) => dec(p.net_payable)))
  const largest = [...vendorBalances].sort((a, b) => compare(dec(b.net_payable), dec(a.net_payable)))[0]
  const banks = options.banks
  const bankTotal = sum(banks.map((b) => dec(balances.banks.get(b.id))))
  const cash = sum(banks.filter((b) => b.kind === 'cash').map((b) => dec(balances.banks.get(b.id))))

  const monthRows = month.data ?? []
  const byDay = new Map<number, Dec>()
  for (const r of monthRows) {
    const d = Number(String(r.loading_date).slice(8, 10))
    byDay.set(d, sum([byDay.get(d) ?? ZERO, dec(r.loading_qty)]))
  }
  const todayDay = Number(today.slice(8, 10))
  const days = Array.from({ length: todayDay }, (_, i) => ({ day: i + 1, litres: byDay.get(i + 1) ?? ZERO }))
  const posted = monthRows.filter((r) => r.status === 'posted')

  return {
    today,
    errors,
    money: {
      receivable, overdue, payable,
      largestVendor: largest && dec(largest.net_payable).v > BigInt(0) ? { name: vendors.get(largest.party_id)!, amount: dec(largest.net_payable) } : null,
      bankTotal, cash, bankCount: banks.filter((b) => b.kind === 'bank' && b.active).length,
      monthGain: sum(posted.map((r) => dec(r.rate_gain))),
      monthLoads: posted.length,
      monthLitres: sum(posted.map((r) => dec(r.loading_qty))),
    },
    chart: days,
    attention: {
      overdueCustomers: overdueParties.length,
      overdue,
      oldestDue: (oldest.data?.[0]?.customer_due_date as string | undefined) ?? null,
      unsold: (unsold.data ?? []).length,
      unsoldLitres: sum((unsold.data ?? []).map((r) => dec(r.loading_qty))),
      notReported: notReported.count ?? 0,
      fixing: fixingCount.count ?? 0,
      warning,
      unclaimed: sum((unclaimed.data ?? []).map((r) => dec(r.amount))),
      unclaimedCount: (unclaimed.data ?? []).length,
      unclaimedAccounts: new Set((unclaimed.data ?? []).map((r) => r.bank_account_id)).size,
    },
    loadsToday: (loadsToday.data ?? []) as unknown as {
      id: string; loading_qty: number; selling_rate: number | null; rate_gain: number | null
      tanker: { registration: string } | null; origin: { name: string } | null; destination: { name: string } | null; customer: { name: string } | null
    }[],
    paymentsToday: (paymentsToday.data ?? []) as unknown as {
      id: string; kind: string; amount: number; reference: string | null; counter_bank: string | null
      customer: { name: string } | null; vendor: { name: string } | null; bank: { code: string } | null
    }[],
  }
}
