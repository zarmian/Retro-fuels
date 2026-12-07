import 'server-only'
import { formatDate, todayIso } from './dates'
import { fetchAll } from './fetch-all'
import { ledgerDetails, type LedgerRow } from './ledger-format'
import { compare, parseDec, round, sub, sum, toPlain, type Dec } from './money'
import { createClient } from './supabase/server'

type SB = Awaited<ReturnType<typeof createClient>>

export type Kind = 'text' | 'date' | 'money' | 'qty' | 'rate' | 'int'
export type Column = { key: string; label: string; kind?: Kind; total?: boolean }
export type Cell = string | number | null
export type Row = { cells: Record<string, Cell>; style?: 'heading' | 'total' | 'info' }
export type Report = { title: string; subtitle?: string; columns: Column[]; rows: Row[]; totals?: Record<string, Cell>; notes?: string[] }
export type Params = { from: string; to: string; as_of: string; customer?: string; vendor?: string }
export type ParamName = 'from' | 'to' | 'as_of' | 'customer' | 'vendor'

const ZERO: Dec = { v: BigInt(0), s: 0 }
const dec = (x: unknown) => parseDec(x as string | number | null) ?? ZERO
const plain = (d: Dec) => toPlain(d)
const period = (p: Params) => `${formatDate(p.from)} to ${formatDate(p.to)}`

/** Adds up the columns marked total. */
function totalsOf(columns: Column[], rows: Row[]): Record<string, Cell> {
  const t: Record<string, Cell> = {}
  for (const c of columns.filter((c) => c.total)) {
    t[c.key] = plain(sum(rows.filter((r) => !r.style).map((r) => dec(r.cells[c.key]))))  // headings, totals and information rows are left out
  }
  return t
}

type LoadRow = {
  id: string; loading_date: string; reporting_date: string | null; status: string; loading_qty: number; delivered_qty: number | null
  purchasing_rate: number; selling_rate: number | null; total_payable: number; total_receivable: number | null
  shortage_qty: number | null; shortage_amount: number | null; rate_gain: number | null
  tanker: { registration: string } | null; product: { code: string } | null; origin: { name: string } | null
  destination: { name: string } | null; customer: { name: string } | null; vendor: { name: string } | null
}
const LOAD_COLUMNS = `id, loading_date, reporting_date, status, loading_qty, delivered_qty, purchasing_rate, selling_rate,
  total_payable, total_receivable, shortage_qty, shortage_amount, rate_gain,
  tanker:tankers(registration), product:products(code), origin:origins(name), destination:destinations(name),
  customer:parties!loads_customer_id_fkey(name), vendor:parties!loads_vendor_id_fkey(name)`

async function loadsIn(sb: SB, p: Params, statuses: string[], extra?: { vendor?: string; customer?: string }) {
  return fetchAll<LoadRow>(((a: number, b: number) => {
    let q = sb.from('loads').select(LOAD_COLUMNS).in('status', statuses)
      .gte('loading_date', p.from).lte('loading_date', p.to)
      .order('loading_date').order('created_at').order('id')
    if (extra?.vendor) q = q.eq('vendor_id', extra.vendor)
    if (extra?.customer) q = q.eq('customer_id', extra.customer)
    return q.range(a, b)
  }) as never)
}

async function partyName(sb: SB, id: string | undefined, side: 'customer' | 'vendor') {
  if (!id) return null
  const { data } = await sb.from('parties').select('name, credit_days_as_customer, credit_days_as_vendor')
    .eq('id', id).eq(side === 'customer' ? 'is_customer' : 'is_vendor', true).maybeSingle()
  return data
}

// Statements: the ledger for a period, with the balance brought forward.
async function statement(sb: SB, side: 'customer' | 'vendor', p: Params): Promise<Report> {
  const id = side === 'customer' ? p.customer : p.vendor
  const title = side === 'customer' ? 'Customer statement' : 'Vendor statement'
  const columns: Column[] = [
    { key: 'date', label: 'Date', kind: 'date' },
    { key: 'entry', label: 'Entry' },
    { key: 'details', label: 'Details' },
    ...(side === 'vendor' ? [{ key: 'paid_by', label: 'Paid by' }] : []),
    { key: 'charged', label: side === 'customer' ? 'Receivable' : 'Payable', kind: 'money' as Kind, total: true },
    { key: 'paid', label: 'Paid', kind: 'money' as Kind, total: true },
    { key: 'balance', label: 'Balance', kind: 'money' as Kind },
  ]
  const party = await partyName(sb, id, side)
  if (!id || !party) return { title, columns, rows: [], notes: [`Choose a ${side}.`] }
  const all = await fetchAll<LedgerRow>((a, b) => sb.rpc('party_ledger', { p_party: id, p_side: side }).order('seq').range(a, b))
  const before = all.filter((r) => r.entry_date < p.from)
  const opening = before.length ? String(before[before.length - 1].balance) : '0'
  const inRange = all.filter((r) => r.entry_date >= p.from && r.entry_date <= p.to)
  const charged = (r: LedgerRow) => (side === 'customer' ? r.debit : r.credit)
  const paid = (r: LedgerRow) => (side === 'customer' ? r.credit : r.debit)
  const rows: Row[] = [
    { cells: { date: p.from, entry: 'Brought forward', details: `Balance before ${formatDate(p.from)}`, balance: opening }, style: 'heading' },
    ...inRange.map((r) => ({
      cells: {
        date: r.entry_date, entry: r.source_type === 'load' ? 'Load' : 'Payment', details: ledgerDetails(r, side),
        paid_by: r.source_type === 'payment' ? r.other_party : null,
        charged: Number(charged(r)) ? String(charged(r)) : null, paid: Number(paid(r)) ? String(paid(r)) : null,
        balance: String(r.balance),
      },
    })),
  ]
  const closing = inRange.length ? String(inRange[inRange.length - 1].balance) : opening
  const days = side === 'customer' ? party.credit_days_as_customer : party.credit_days_as_vendor
  return {
    title: `${title}: ${party.name}`,
    subtitle: `${period(p)} · credit terms ${days == null ? 'not set' : `${days} days`}`,
    columns, rows,
    totals: { ...totalsOf(columns, rows), balance: closing },
  }
}

// Receivables with ageing: what each customer owes, and how long the unpaid loads are past their due date.
async function receivables(sb: SB, p: Params): Promise<Report> {
  const today = todayIso()
  const [parties, balances, open] = await Promise.all([
    fetchAll<{ id: string; name: string; active: boolean; credit_days_as_customer: number | null }>((a, b) =>
      sb.from('parties').select('id, name, active, credit_days_as_customer').eq('is_customer', true).order('name').range(a, b)),
    fetchAll<{ party_id: string; net_receivable: number; last_paid_by: string | null }>((a, b) =>
      sb.from('party_balances').select('party_id, net_receivable, last_paid_by').order('party_id').range(a, b)),
    fetchAll<{ customer_id: string; customer_due_date: string | null; unpaid: number }>((a, b) =>
      sb.from('customer_load_status').select('customer_id, customer_due_date, unpaid').gt('unpaid', 0).order('load_id').range(a, b)),
  ])
  const bal = new Map(balances.map((b) => [b.party_id, b]))
  const days = (due: string) => Math.round((Date.parse(today) - Date.parse(due)) / 86400000)
  const bucket = (o: { customer_due_date: string | null }) => {
    if (!o.customer_due_date || o.customer_due_date >= today) return 'not_due'
    const d = days(o.customer_due_date)
    return d <= 7 ? 'd1_7' : d <= 30 ? 'd8_30' : d <= 60 ? 'd31_60' : 'd60'
  }
  const columns: Column[] = [
    { key: 'customer', label: 'Customer' },
    { key: 'days', label: 'Credit days', kind: 'int' },
    { key: 'net', label: 'Net receivable', kind: 'money', total: true },
    { key: 'not_due', label: 'Not yet due', kind: 'money', total: true },
    { key: 'd1_7', label: '1 to 7 days late', kind: 'money', total: true },
    { key: 'd8_30', label: '8 to 30', kind: 'money', total: true },
    { key: 'd31_60', label: '31 to 60', kind: 'money', total: true },
    { key: 'd60', label: 'Over 60', kind: 'money', total: true },
    { key: 'last', label: 'Last payment', kind: 'date' },
  ]
  const rows: Row[] = []
  for (const c of parties) {
    const net = dec(bal.get(c.id)?.net_receivable)
    if (!c.active && net.v === BigInt(0)) continue
    const mine = open.filter((o) => o.customer_id === c.id)
    const cells: Record<string, Cell> = { customer: c.name, days: c.credit_days_as_customer, net: plain(net), last: bal.get(c.id)?.last_paid_by ?? null }
    for (const k of ['not_due', 'd1_7', 'd8_30', 'd31_60', 'd60']) {
      const v = sum(mine.filter((o) => bucket(o) === k).map((o) => dec(o.unpaid)))
      cells[k] = v.v === BigInt(0) ? null : plain(v)
    }
    rows.push({ cells })
  }
  return {
    title: 'Receivables and overdue', subtitle: `As of ${formatDate(today)}`, columns, rows, totals: totalsOf(columns, rows),
    notes: ['Payments are set against each customer\'s oldest loads first. Loads not yet reported count as not yet due.'],
  }
}

async function payables(sb: SB): Promise<Report> {
  const [parties, balances] = await Promise.all([
    fetchAll<{ id: string; name: string; active: boolean; credit_days_as_vendor: number | null }>((a, b) =>
      sb.from('parties').select('id, name, active, credit_days_as_vendor').eq('is_vendor', true).order('name').range(a, b)),
    fetchAll<{ party_id: string; net_payable: number; last_paid_to: string | null }>((a, b) =>
      sb.from('party_balances').select('party_id, net_payable, last_paid_to').order('party_id').range(a, b)),
  ])
  const bal = new Map(balances.map((b) => [b.party_id, b]))
  const columns: Column[] = [
    { key: 'vendor', label: 'Vendor' },
    { key: 'days', label: 'Credit days', kind: 'int' },
    { key: 'net', label: 'Net payable', kind: 'money', total: true },
    { key: 'last', label: 'Last payment', kind: 'date' },
  ]
  const rows: Row[] = parties
    .filter((v) => v.active || dec(bal.get(v.id)?.net_payable).v !== BigInt(0))
    .map((v) => ({ cells: { vendor: v.name, days: v.credit_days_as_vendor, net: plain(dec(bal.get(v.id)?.net_payable)), last: bal.get(v.id)?.last_paid_to ?? null } }))
  return { title: 'Payables', subtitle: `As of ${formatDate(todayIso())}`, columns, rows, totals: totalsOf(columns, rows) }
}

async function bankPosition(sb: SB): Promise<Report> {
  const [banks, balances, unclaimed] = await Promise.all([
    sb.from('bank_accounts').select('id, code, bank, kind, active').order('code'),
    sb.from('bank_balances').select('bank_account_id, balance'),
    fetchAll<{ bank_account_id: string; amount: number }>((a, b) =>
      sb.from('payments').select('bank_account_id, amount').eq('kind', 'unclaimed').eq('status', 'posted').order('id').range(a, b)),
  ])
  const bal = new Map((balances.data ?? []).map((b) => [b.bank_account_id, b.balance]))
  const columns: Column[] = [
    { key: 'account', label: 'Account' },
    { key: 'bank', label: 'Bank' },
    { key: 'balance', label: 'Balance', kind: 'money', total: true },
    { key: 'unclaimed', label: 'Un-claimed inside', kind: 'money', total: true },
  ]
  const rows: Row[] = (banks.data ?? [])
    .filter((b) => b.active || dec(bal.get(b.id)).v !== BigInt(0))
    .map((b) => {
      const u = sum(unclaimed.filter((x) => x.bank_account_id === b.id).map((x) => dec(x.amount)))
      return { cells: { account: b.code, bank: b.kind === 'cash' ? 'Cash' : b.bank, balance: plain(dec(bal.get(b.id))), unclaimed: u.v ? plain(u) : null } }
    })
  return {
    title: 'Bank and cash position', subtitle: `As of ${formatDate(todayIso())}`, columns, rows, totals: totalsOf(columns, rows),
    notes: ['Balances are from the entries in this system. Opening balances come with the start date (open question 17).'],
  }
}

async function unclaimedList(sb: SB): Promise<Report> {
  const rows = await fetchAll<{ payment_date: string; amount: number; reference: string | null; bank: { code: string } | null }>(((a: number, b: number) =>
    sb.from('payments').select('payment_date, amount, reference, bank:bank_accounts(code)').eq('kind', 'unclaimed').eq('status', 'posted')
      .order('payment_date').order('id').range(a, b)) as never)
  const columns: Column[] = [
    { key: 'date', label: 'Date', kind: 'date' },
    { key: 'account', label: 'Bank account' },
    { key: 'instrument', label: 'Instrument' },
    { key: 'amount', label: 'Amount', kind: 'money', total: true },
  ]
  const out: Row[] = rows.map((r) => ({ cells: { date: r.payment_date, account: r.bank?.code ?? '', instrument: r.reference ?? 'No reference', amount: String(r.amount) } }))
  return { title: 'Un-claimed payments', subtitle: `As of ${formatDate(todayIso())}`, columns, rows: out, totals: totalsOf(columns, out) }
}

// Rate gain grouped by month, customer, vendor or tanker. Posted loads only (unsold loads have no rate gain yet).
async function gainBy(sb: SB, p: Params, by: 'month' | 'customer' | 'vendor' | 'tanker'): Promise<Report> {
  const loads = await loadsIn(sb, p, ['posted'])
  const keyOf = (l: LoadRow) =>
    by === 'month' ? l.loading_date.slice(0, 7)
      : by === 'customer' ? l.customer?.name ?? ''
      : by === 'vendor' ? l.vendor?.name ?? ''
      : l.tanker?.registration ?? ''
  const groups = new Map<string, LoadRow[]>()
  for (const l of loads) groups.set(keyOf(l), [...(groups.get(keyOf(l)) ?? []), l])
  const label = { month: 'Month', customer: 'Customer', vendor: 'Vendor', tanker: 'Tanker' }[by]
  const columns: Column[] = [
    { key: 'group', label },
    { key: 'loads', label: 'Loads', kind: 'int', total: true },
    { key: 'litres', label: 'Litres', kind: 'qty', total: true },
    { key: 'gain', label: 'Rate gain', kind: 'money', total: true },
    { key: 'per_litre', label: 'Per litre', kind: 'rate' },
  ]
  const perLitre = (gain: Dec, litres: Dec) =>
    litres.v === BigInt(0) ? null : (Number(toPlain(gain)) / Number(toPlain(litres))).toFixed(2)
  const rows: Row[] = [...groups.entries()]
    .sort(([a, x], [b, y]) => (by === 'month' ? a.localeCompare(b) : compare(sum(y.map((l) => dec(l.rate_gain))), sum(x.map((l) => dec(l.rate_gain))))))
    .map(([k, ls]) => {
      const litres = sum(ls.map((l) => dec(l.loading_qty)))
      const gain = sum(ls.map((l) => dec(l.rate_gain)))
      const name = by === 'month' ? formatDate(`${k}-01`).replace(/^1 /, '') : k
      return { cells: { group: name, loads: ls.length, litres: plain(litres), gain: plain(gain), per_litre: perLitre(gain, litres) } }
    })
  const totals = totalsOf(columns, rows)
  totals.per_litre = perLitre(dec(totals.gain), dec(totals.litres))
  return { title: `Rate gain by ${by}`, subtitle: period(p), columns, rows, totals }
}

async function shortages(sb: SB, p: Params): Promise<Report> {
  const loads = (await loadsIn(sb, p, ['posted'])).filter((l) => dec(l.shortage_qty).v !== BigInt(0))
  const columns: Column[] = [
    { key: 'date', label: 'Loaded', kind: 'date' },
    { key: 'tanker', label: 'Tanker' },
    { key: 'customer', label: 'Customer' },
    { key: 'vendor', label: 'Vendor' },
    { key: 'loading', label: 'Loading qty', kind: 'qty', total: true },
    { key: 'delivered', label: 'Delivered qty', kind: 'qty', total: true },
    { key: 'shortage', label: 'Shortage (L)', kind: 'qty', total: true },
    { key: 'amount', label: 'Shortage amount', kind: 'money', total: true },
  ]
  const rows: Row[] = loads.map((l) => ({
    cells: {
      date: l.loading_date, tanker: l.tanker?.registration ?? '', customer: l.customer?.name ?? '', vendor: l.vendor?.name ?? '',
      loading: String(l.loading_qty), delivered: String(l.delivered_qty), shortage: String(l.shortage_qty), amount: String(l.shortage_amount),
    },
  }))
  return { title: 'Shortages', subtitle: period(p), columns, rows, totals: totalsOf(columns, rows) }
}

async function daily(sb: SB, p: Params): Promise<Report> {
  const loads = await loadsIn(sb, p, ['posted', 'unsold'])
  const byDay = new Map<string, LoadRow[]>()
  for (const l of loads) byDay.set(l.loading_date, [...(byDay.get(l.loading_date) ?? []), l])
  const columns: Column[] = [
    { key: 'date', label: 'Date', kind: 'date' },
    { key: 'loads', label: 'Loads', kind: 'int', total: true },
    { key: 'litres', label: 'Litres', kind: 'qty', total: true },
    { key: 'gain', label: 'Rate gain', kind: 'money', total: true },
  ]
  const rows: Row[] = [...byDay.entries()].map(([d, ls]) => ({
    cells: { date: d, loads: ls.length, litres: plain(sum(ls.map((l) => dec(l.loading_qty)))), gain: plain(sum(ls.map((l) => dec(l.rate_gain)))) },
  }))
  return { title: 'Daily activity', subtitle: period(p), columns, rows, totals: totalsOf(columns, rows), notes: ['Unsold loads count in loads and litres; they have no rate gain until sold.'] }
}

type Balance = {
  code: string; account_name: string; type: string; section: string | null; system: boolean
  party_name: string | null; bank_code: string | null; debit: number; credit: number; balance: number
}

async function trialBalance(sb: SB, p: Params): Promise<Report> {
  const rows = await fetchAll<Balance>((a, b) => sb.rpc('account_balances', { p_as_of: p.as_of, p_detail: false }).range(a, b))
  const columns: Column[] = [
    { key: 'account', label: 'Account' },
    { key: 'section', label: 'Main sheet heading' },
    { key: 'debit', label: 'Debit', kind: 'money', total: true },
    { key: 'credit', label: 'Credit', kind: 'money', total: true },
  ]
  const out: Row[] = rows
    .filter((r) => dec(r.balance).v !== BigInt(0))
    .map((r) => {
      const b = dec(r.balance)
      return { cells: { account: r.account_name, section: r.section, debit: b.v > BigInt(0) ? plain(b) : null, credit: b.v < BigInt(0) ? plain({ v: -b.v, s: b.s }) : null } }
    })
  const totals = totalsOf(columns, out)
  const diff = sub(dec(totals.debit), dec(totals.credit))
  return {
    title: 'Trial balance', subtitle: `As of ${formatDate(p.as_of)}`, columns, rows: out, totals,
    notes: [diff.v === BigInt(0) ? 'Debits equal credits.' : `Debits and credits differ by ${toPlain(diff)}. Tell the developer.`],
  }
}

const SECTIONS = [
  'Receivable from customer', 'Other receivable', 'Unsold stock', 'Bank', 'Investment',
  'Rate G/L, withdraw, comm & exp', 'Receivable / payable with STN', 'Other payable', 'Payable',
]

// The main sheet, rebuilt from the books (handover 5.4), plus unsold loads at purchase cost for information.
async function mainSummary(sb: SB, p: Params): Promise<Report> {
  const [rows, unsold] = await Promise.all([
    fetchAll<Balance>((a, b) => sb.rpc('account_balances', { p_as_of: p.as_of, p_detail: true }).range(a, b)),
    fetchAll<LoadRow>(((a: number, b: number) => sb.from('loads').select(LOAD_COLUMNS).eq('status', 'unsold').lte('loading_date', p.as_of)
      .order('loading_date').order('id').range(a, b)) as never),
  ])
  const columns: Column[] = [
    { key: 'item', label: 'Item' },
    { key: 'debit', label: 'Debit', kind: 'money' },
    { key: 'credit', label: 'Credit', kind: 'money' },
  ]
  const split = (b: Dec) => ({ debit: b.v > BigInt(0) ? plain(b) : null, credit: b.v < BigInt(0) ? plain({ v: -b.v, s: b.s }) : null })
  const out: Row[] = []
  const sections = [...SECTIONS, ...new Set(rows.map((r) => r.section ?? 'Other').filter((x) => !SECTIONS.includes(x)))]
  for (const section of sections) {
    if (section === 'Unsold stock') {
      if (!unsold.length) continue
      out.push({ cells: { item: 'UNSOLD STOCK (NOT IN THE BOOKS)' }, style: 'heading' })
      for (const l of unsold) {
        out.push({ cells: {
          item: `${l.vendor?.name ?? ''} ${l.tanker?.registration ?? ''} (${toPlain(dec(l.loading_qty))} × ${toPlain(round(dec(l.purchasing_rate), 2))}) - ${l.destination?.name ?? ''} - ${l.product?.code ?? ''}`,
          debit: plain(dec(l.total_payable)),
        }, style: 'info' })
      }
      out.push({ cells: { item: 'Total unsold stock, at purchase cost', debit: plain(sum(unsold.map((l) => dec(l.total_payable)))) }, style: 'total' })
      continue
    }
    const items = rows.filter((r) => (r.section ?? 'Other') === section && dec(r.balance).v !== BigInt(0))
    if (!items.length) continue
    out.push({ cells: { item: section.toUpperCase() }, style: 'heading' })
    for (const r of items) {
      const item = r.party_name ? (r.code === 'vendor_payable' ? `Net payable to ${r.party_name}` : r.party_name) : r.bank_code ?? r.account_name
      out.push({ cells: { item, ...split(dec(r.balance)) } })
    }
    const debits = sum(items.map((r) => dec(r.balance)).filter((b) => b.v > BigInt(0)))
    const credits = sum(items.map((r) => dec(r.balance)).filter((b) => b.v < BigInt(0)).map((b) => ({ v: -b.v, s: b.s })))
    out.push({ cells: { item: `Total ${section.toLowerCase()}`, debit: debits.v ? plain(debits) : null, credit: credits.v ? plain(credits) : null }, style: 'total' })
  }
  const all = rows.map((r) => dec(r.balance))
  return {
    title: 'Main summary', subtitle: `As of ${formatDate(p.as_of)}`, columns, rows: out,
    totals: {
      debit: plain(sum(all.filter((b) => b.v > BigInt(0)))),
      credit: plain(sum(all.filter((b) => b.v < BigInt(0)).map((b) => ({ v: -b.v, s: b.s })))),
    },
    notes: [
      'Built from the books, in the order of the main sheet. The totals leave out unsold stock and should be equal.',
      'Unsold stock is shown at purchase cost for information. It is not in the books until the load is sold (owner, 7 Dec 2026).',
    ],
  }
}

async function loadsList(sb: SB, p: Params): Promise<Report> {
  const loads = await loadsIn(sb, p, ['posted', 'unsold', 'void'], { vendor: p.vendor, customer: p.customer })
  const columns: Column[] = [
    { key: 'date', label: 'Loading date', kind: 'date' }, { key: 'reported', label: 'Reporting date', kind: 'date' },
    { key: 'tanker', label: 'Tanker' }, { key: 'product', label: 'Product' }, { key: 'origin', label: 'Origin' },
    { key: 'destination', label: 'Destination' }, { key: 'vendor', label: 'Supplier' },
    { key: 'loading', label: 'Loading qty', kind: 'qty', total: true }, { key: 'buy', label: 'Purchasing rate', kind: 'rate' },
    { key: 'payable', label: 'Total payable', kind: 'money', total: true }, { key: 'customer', label: 'Customer' },
    { key: 'delivered', label: 'Delivered qty', kind: 'qty', total: true }, { key: 'sell', label: 'Selling rate', kind: 'rate' },
    { key: 'receivable', label: 'Total receivable', kind: 'money', total: true },
    { key: 'shortage', label: 'Shortage amount', kind: 'money', total: true },
    { key: 'gain', label: 'Rate gain', kind: 'money', total: true }, { key: 'status', label: 'Status' },
  ]
  const rows: Row[] = loads.map((l) => ({
    cells: {
      date: l.loading_date, reported: l.reporting_date, tanker: l.tanker?.registration ?? '', product: l.product?.code ?? '',
      origin: l.origin?.name ?? '', destination: l.destination?.name ?? '', vendor: l.vendor?.name ?? '',
      loading: String(l.loading_qty), buy: String(l.purchasing_rate), payable: String(l.total_payable),
      customer: l.customer?.name ?? '', delivered: l.delivered_qty == null ? null : String(l.delivered_qty),
      sell: l.selling_rate == null ? null : String(l.selling_rate), receivable: l.total_receivable == null ? null : String(l.total_receivable),
      shortage: l.shortage_amount == null ? null : String(l.shortage_amount), gain: l.rate_gain == null ? null : String(l.rate_gain),
      status: l.status === 'posted' ? 'Posted' : l.status === 'unsold' ? 'Unsold' : 'Void',
    },
  }))
  const counted = rows.filter((r) => r.cells.status !== 'Void')
  return { title: 'Loads', subtitle: period(p), columns, rows, totals: totalsOf(columns, counted), notes: ['Totals leave out void loads.'] }
}

export type ReportDef = {
  key: string; group: string; title: string; params: ParamName[]; hidden?: boolean; later?: string
  run?: (sb: SB, p: Params) => Promise<Report>
}

export const REPORTS: ReportDef[] = [
  { key: 'customer_statement', group: 'Statements', title: 'Customer statement', params: ['customer', 'from', 'to'], run: (sb, p) => statement(sb, 'customer', p) },
  { key: 'vendor_statement', group: 'Statements', title: 'Vendor statement', params: ['vendor', 'from', 'to'], run: (sb, p) => statement(sb, 'vendor', p) },
  { key: 'receivables', group: 'Money', title: 'Receivables and overdue', params: [], run: (sb, p) => receivables(sb, p) },
  { key: 'payables', group: 'Money', title: 'Payables', params: [], run: (sb) => payables(sb) },
  { key: 'bank', group: 'Money', title: 'Bank and cash position', params: [], run: (sb) => bankPosition(sb) },
  { key: 'unclaimed', group: 'Money', title: 'Un-claimed payments', params: [], run: (sb) => unclaimedList(sb) },
  { key: 'gain_month', group: 'Profit', title: 'Rate gain by month', params: ['from', 'to'], run: (sb, p) => gainBy(sb, p, 'month') },
  { key: 'gain_customer', group: 'Profit', title: 'Rate gain by customer', params: ['from', 'to'], run: (sb, p) => gainBy(sb, p, 'customer') },
  { key: 'gain_vendor', group: 'Profit', title: 'Rate gain by vendor', params: ['from', 'to'], run: (sb, p) => gainBy(sb, p, 'vendor') },
  { key: 'gain_tanker', group: 'Profit', title: 'Rate gain by tanker', params: ['from', 'to'], run: (sb, p) => gainBy(sb, p, 'tanker') },
  { key: 'shortages', group: 'Profit', title: 'Shortages', params: ['from', 'to'], run: (sb, p) => shortages(sb, p) },
  { key: 'freight_customer', group: 'Freight', title: 'Freight, customer ledger method', params: [], later: 'step 5 (freight)' },
  { key: 'freight_vendor', group: 'Freight', title: 'Freight, vendor ledger method', params: [], later: 'step 5 (freight)' },
  { key: 'daily', group: 'Control', title: 'Daily activity', params: ['from', 'to'], run: (sb, p) => daily(sb, p) },
  { key: 'main_summary', group: 'Control', title: 'Main summary', params: ['as_of'], run: (sb, p) => mainSummary(sb, p) },
  { key: 'trial_balance', group: 'Control', title: 'Trial balance', params: ['as_of'], run: (sb, p) => trialBalance(sb, p) },
  { key: 'loads', group: 'Lists', title: 'Loads', params: ['from', 'to', 'vendor', 'customer'], hidden: true, run: (sb, p) => loadsList(sb, p) },
]

/** Reads report settings from the address, with this month and today as the defaults. */
export function readParams(s: Record<string, string | undefined>): Params {
  const today = todayIso()
  const iso = (v: string | undefined, d: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : d)
  return {
    from: iso(s.from, `${today.slice(0, 8)}01`), to: iso(s.to, today), as_of: iso(s.as_of, today),
    customer: s.customer || undefined, vendor: s.vendor || undefined,
  }
}

export async function runReport(key: string, p: Params): Promise<{ def: ReportDef; report: Report | null }> {
  const def = REPORTS.find((r) => r.key === key)
  if (!def) throw new Error('Unknown report.')
  if (!def.run) return { def, report: null }
  const sb = await createClient()
  return { def, report: await def.run(sb, p) }
}
