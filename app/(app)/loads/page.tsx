import Link from 'next/link'
import { TopBar } from '@/components/TopBar'
import { formatDate, todayIso } from '@/lib/dates'
import { fetchAll } from '@/lib/fetch-all'
import { compare, formatMoney, formatQty, formatRate, parseDec, sub, sum, toPlain } from '@/lib/money'
import { getOptions } from '@/lib/options'
import { requireSession } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'

export const metadata = { title: 'Loads · Retro Fuels' }

type Search = { q?: string; vendor?: string; customer?: string; product?: string; from?: string; to?: string; tab?: string }
type Row = {
  id: string; loading_date: string; reporting_date: string | null; status: string; loading_qty: number
  purchasing_rate: number; selling_rate: number | null; rate_gain: number | null; customer_due_date: string | null
  tanker: { registration: string } | null; origin: { name: string } | null; destination: { name: string } | null
  customer: { name: string } | null; vendor: { name: string } | null
}

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'unsold', label: 'Unsold' },
  { key: 'not_reported', label: 'Not reported' },
  { key: 'reported', label: 'Reported' },
  { key: 'fixing', label: 'Needs fixing' },
  { key: 'void', label: 'Void' },
]

export default async function LoadsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const session = await requireSession()
  const s = await searchParams
  const today = todayIso()
  const from = s.from ?? `${today.slice(0, 8)}01`
  const to = s.to ?? ''
  const tab = s.tab ?? 'all'
  const supabase = await createClient()
  const query = (a: number, b: number) => {
    let x = supabase
      .from('loads')
      .select(`id, loading_date, reporting_date, status, loading_qty, purchasing_rate, selling_rate, rate_gain, customer_due_date,
        tanker:tankers(registration), origin:origins(name), destination:destinations(name),
        customer:parties!loads_customer_id_fkey(name), vendor:parties!loads_vendor_id_fkey(name)`)
      .order('loading_date', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id')
    if (from) x = x.gte('loading_date', from)
    if (to) x = x.lte('loading_date', to)
    if (s.vendor) x = x.eq('vendor_id', s.vendor)
    if (s.customer) x = x.eq('customer_id', s.customer)
    if (s.product) x = x.eq('product_id', s.product)
    return x.range(a, b)
  }
  // Loads not fully paid are few; every other posted load is paid.
  const [data, open, options] = await Promise.all([
    fetchAll<Row>(query as never),
    fetchAll<{ load_id: string; pay_status: string; overdue: boolean }>((a, b) =>
      supabase.from('customer_load_status').select('load_id, pay_status, overdue').gt('unpaid', 0).order('load_id').range(a, b)),
    getOptions(),
  ])
  const error = null as { message: string } | null
  const q = (s.q ?? '').trim().toLowerCase()
  const found = data.filter((r) =>
    !q || [r.tanker?.registration, r.customer?.name, r.destination?.name, r.vendor?.name].some((t) => t?.toLowerCase().includes(q)),
  )
  // Needs fixing: a loss, or a rate gain per litre above the warning level (open question 15).
  const warning = options.rateGainWarning ? parseDec(options.rateGainWarning) : null
  const needsFixing = (r: Row) => {
    if (r.status !== 'posted' || r.selling_rate == null) return false
    const perLitre = sub(parseDec(r.selling_rate)!, parseDec(r.purchasing_rate)!)
    return perLitre.v < BigInt(0) || (warning !== null && compare(perLitre, warning) > 0)
  }
  const inTab = (r: Row, key: string) =>
    key === 'fixing' ? needsFixing(r)
      : key === 'all' ? r.status !== 'void'
      : key === 'unsold' ? r.status === 'unsold'
      : key === 'not_reported' ? r.status !== 'void' && !r.reporting_date
      : key === 'reported' ? r.status !== 'void' && Boolean(r.reporting_date)
      : r.status === 'void'
  const rows = found.filter((r) => inTab(r, tab))

  const payBy = new Map(open.map((p) => [p.load_id, p]))

  const status = (r: Row) => {
    if (r.status === 'void') return <span className="pill">Void</span>
    if (r.status === 'unsold') return <span className="pill pill-warning">Unsold</span>
    if (needsFixing(r)) return <span className="pill pill-error">Check rates</span>
    if (!r.reporting_date) return <span className="pill pill-warning">Not reported</span>
    const p = payBy.get(r.id)
    if (!p) return <span className="pill pill-ok">Paid</span>
    if (p?.overdue) return <span className="pill pill-error">Overdue since {formatDate(r.customer_due_date)}</span>
    return <span className="pill">{r.customer_due_date ? `Due ${formatDate(r.customer_due_date)}` : 'No due date'}</span>
  }
  const showTotals = session.role !== 'entry'
  const totalQty = sum(rows.map((r) => parseDec(r.loading_qty)!))
  const totalGain = sum(rows.filter((r) => r.rate_gain != null).map((r) => parseDec(r.rate_gain)!))
  const link = (key: string) => {
    const p = new URLSearchParams(Object.entries({ ...s, from, to, tab: key }).filter(([, v]) => v != null) as [string, string][])
    return `/loads?${p.toString()}`
  }
  const sel = (id: string, label: string, items: { id: string; name: string }[], value?: string) => (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} name={id} defaultValue={value ?? ''}>
        <option value="">All</option>
        {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
      </select>
    </div>
  )

  return (
    <>
      <TopBar title="Loads">
        {session.role !== 'entry' ? (
          <a className="btn" href={`/reports/xlsx?${new URLSearchParams(Object.entries({ r: 'loads', from: from || '2000-01-01', to: to || todayIso(), vendor: s.vendor, customer: s.customer }).filter(([, v]) => v) as [string, string][])}`}>
            Export to Excel
          </a>
        ) : null}
        {session.role !== 'viewer' ? <Link href="/loads/new" className="btn-main">New load</Link> : null}
      </TopBar>
      <main className="content">
        <section className="panel">
          <form className="filters" method="get">
            <input type="hidden" name="tab" value={tab} />
            <div className="field"><label htmlFor="q">Search</label><input id="q" name="q" type="search" defaultValue={s.q ?? ''} placeholder="Tanker, customer or destination" /></div>
            {sel('vendor', 'Vendor', options.vendors, s.vendor)}
            {sel('customer', 'Customer', options.customers, s.customer)}
            {sel('product', 'Product', options.products, s.product)}
            <div className="field"><label htmlFor="from">Loaded from</label><input id="from" name="from" type="date" defaultValue={from} /></div>
            <div className="field"><label htmlFor="to">Loaded to</label><input id="to" name="to" type="date" defaultValue={to} /></div>
            <button type="submit" className="btn">Show</button>
          </form>
        </section>
        <section className="panel table-wrap">
          <nav aria-label="Status" className="tabs" style={{ borderBottom: '1px solid var(--border)' }}>
            {TABS.map((t) => (
              <Link key={t.key} href={link(t.key)} className="tab" aria-current={tab === t.key ? 'page' : undefined}>
                {t.label} {found.filter((r) => inTab(r, t.key)).length}
              </Link>
            ))}
          </nav>
          {error ? <div className="message message-error" style={{ margin: 16 }}>{error.message}</div> : null}
          <table>
            <thead>
              <tr>
                <th>Loaded</th><th>Tanker</th><th className="hide-phone">Route</th><th>Customer</th>
                <th className="num">Qty (L)</th><th className="num hide-phone">Buy rate</th><th className="num hide-phone">Sell rate</th>
                <th className="num">Rate gain</th><th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{formatDate(r.loading_date)}</td>
                  <td><Link href={`/loads/${r.id}`} className="mono" style={{ fontWeight: 600, textDecoration: 'none' }}>{r.tanker?.registration}</Link></td>
                  <td className="hide-phone">{r.origin?.name} to {r.destination?.name}</td>
                  <td>{r.customer?.name ?? <span className="muted">Unsold</span>}</td>
                  <td className="num">{formatQty(r.loading_qty)}</td>
                  <td className="num hide-phone">{formatRate(r.purchasing_rate)}</td>
                  <td className="num hide-phone">{formatRate(r.selling_rate)}</td>
                  <td className="num">{formatMoney(r.rate_gain)}</td>
                  <td>{status(r)}</td>
                </tr>
              ))}
              {rows.length === 0 ? <tr><td colSpan={9} className="muted">No loads to show.</td></tr> : null}
            </tbody>
            {showTotals && rows.length ? (
              <tfoot>
                <tr style={{ fontWeight: 600 }}>
                  <td colSpan={4} style={{ padding: '9px 14px' }}>Total for {rows.length} loads</td>
                  <td className="num" style={{ padding: '9px 14px' }}>{formatQty(toPlain(totalQty))}</td>
                  <td className="hide-phone" /><td className="hide-phone" />
                  <td className="num" style={{ padding: '9px 14px' }}>{formatMoney(toPlain(totalGain))}</td>
                  <td />
                </tr>
              </tfoot>
            ) : null}
          </table>
        </section>
      </main>
    </>
  )
}
