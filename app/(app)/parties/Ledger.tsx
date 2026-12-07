import Link from 'next/link'
import { notFound } from 'next/navigation'
import { TopBar } from '@/components/TopBar'
import { formatDate } from '@/lib/dates'
import { formatMoney, formatQty, formatRate, parseDec, sum, toPlain } from '@/lib/money'
import { getParty } from '@/lib/parties'
import { requireSession } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'

type Side = 'customer' | 'vendor'
type Row = {
  entry_date: string; source_type: 'load' | 'payment'; source_id: string; debit: number; credit: number; balance: number
  tanker: string | null; product: string | null; origin: string | null; destination: string | null; other_party: string | null
  qty: number | null; rate: number | null; reporting_date: string | null; due_date: string | null
  bank: string | null; mode: string | null; reference: string | null; payment_kind: string | null
}

const join = (xs: (string | null | undefined)[]) => xs.filter(Boolean).join(' · ')

export async function Ledger({ id, side, view, all }: { id: string; side: Side; view?: string; all?: string }) {
  const session = await requireSession()
  const party = await getParty(id)
  if (!party || (side === 'customer' ? !party.is_customer : !party.is_vendor)) notFound()
  const supabase = await createClient()
  const [ledger, bal, loads] = await Promise.all([
    supabase.rpc('party_ledger', { p_party: id, p_side: side }),
    supabase.from('party_balances').select('*').eq('party_id', id).maybeSingle(),
    supabase.from('loads').select('id, loading_qty, rate_gain').eq('status', 'posted').eq(side === 'customer' ? 'customer_id' : 'vendor_id', id),
  ])
  const rows = (ledger.data ?? []) as Row[]
  const loadIds = rows.filter((r) => r.source_type === 'load').map((r) => r.source_id)
  const { data: pay } = side === 'customer' && loadIds.length
    ? await supabase.from('customer_load_status').select('load_id, pay_status, overdue').in('load_id', loadIds)
    : { data: [] }
  const payBy = new Map((pay ?? []).map((p) => [p.load_id, p]))

  // Customer side: loads are debits (receivable), payments credits. Vendor side: loads are credits (payable), payments debits.
  const charged = (r: Row) => (side === 'customer' ? r.debit : r.credit)
  const paid = (r: Row) => (side === 'customer' ? r.credit : r.debit)
  const net = rows.length ? String(rows[rows.length - 1].balance) : '0'
  const totalCharged = sum(rows.map((r) => parseDec(charged(r))!))
  const totalPaid = sum(rows.map((r) => parseDec(paid(r))!))
  const litres = sum((loads.data ?? []).map((l) => parseDec(l.loading_qty)!))
  const gain = sum((loads.data ?? []).filter((l) => l.rate_gain != null).map((l) => parseDec(l.rate_gain)!))
  const days = side === 'customer' ? party.credit_days_as_customer : party.credit_days_as_vendor
  const overdue = bal.data ? parseDec(bal.data.overdue) : null

  const filtered = rows.filter((r) => !view || view === 'all' || r.source_type === view)
  const shown = all === '1' ? filtered : filtered.slice(-100)
  const base = `/${side === 'customer' ? 'customers' : 'vendors'}/${id}`
  const tabs = [
    { key: 'all', label: 'Ledger', n: rows.length },
    { key: 'load', label: 'Loads', n: rows.filter((r) => r.source_type === 'load').length },
    { key: 'payment', label: 'Payments', n: rows.filter((r) => r.source_type === 'payment').length },
  ]

  const details = (r: Row) => {
    if (r.source_type === 'load') {
      return join([r.tanker, r.product, `${r.origin} to ${r.destination}`, r.other_party,
        `${formatQty(r.qty)} L at ${formatRate(r.rate)}`, r.reporting_date ? null : 'not reported'])
    }
    const to = side === 'customer' ? `To ${r.other_party}` : null
    return join([to, r.bank, r.mode, r.reference])
  }
  const check = (r: Row) => {
    if (r.source_type !== 'load' || side !== 'customer') return null
    if (!r.reporting_date) return <span className="pill pill-warning">Not reported</span>
    const p = payBy.get(r.source_id)
    if (p?.pay_status === 'paid') return <span className="pill pill-ok">Paid</span>
    if (p?.overdue) return <span className="pill pill-error">Overdue</span>
    return <span className="pill">{p?.pay_status === 'part_paid' ? 'Part paid' : 'Due'} {formatDate(r.due_date)}</span>
  }
  const canEnter = session.role !== 'viewer'
  const card = (label: string, value: string, note: string, tone?: string) => (
    <div className="panel" style={{ flex: '1 1 200px', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div className="muted" style={{ fontSize: 13, fontWeight: 500 }}>{label}</div>
      <div className={`figure ${tone ?? ''}`} style={{ fontSize: 22, fontWeight: 600 }}>{value}</div>
      <div className="muted" style={{ fontSize: 13 }}>{note}</div>
    </div>
  )

  return (
    <>
      <TopBar title={party.name} sub={<><Link href={side === 'customer' ? '/customers' : '/vendors'}>{side === 'customer' ? 'Customers' : 'Vendors'}</Link> · ledger</>}>
        <Link href={`/parties/${id}`} className="btn">Details</Link>
        {canEnter ? <Link href={`/payments/new?${side}=${id}`} className="btn">New payment</Link> : null}
        {canEnter ? <Link href={`/loads/new?${side}=${id}`} className="btn-main">New load</Link> : null}
      </TopBar>
      <main className="content">
        {ledger.error ? <div className="message message-error">{ledger.error.message}</div> : null}
        <section aria-label="Totals" style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
          {card(side === 'customer' ? 'Net receivable' : 'Net payable', formatMoney(net),
            side === 'customer' && overdue && overdue.v > BigInt(0) ? `Overdue ${formatMoney(toPlain(overdue))}` : 'After the last entry below')}
          {card(side === 'customer' ? 'Total receivable' : 'Total payable', formatMoney(toPlain(totalCharged)),
            `${tabs[1].n} loads · ${formatQty(toPlain(litres))} L`)}
          {card('Paid', formatMoney(toPlain(totalPaid)), side === 'customer' ? 'Payments by this customer' : 'By customers and by Retro')}
          {card('Rate gain', formatMoney(toPlain(gain)), side === 'customer' ? "On this customer's loads" : "On this vendor's loads", 'positive')}
          {card('Credit terms', days == null ? 'Not set' : `${days} days`, 'From reporting date')}
        </section>
        <section className="panel table-wrap">
          <nav aria-label="Ledger views" className="tabs" style={{ borderBottom: '1px solid var(--border)' }}>
            {tabs.map((t) => (
              <Link key={t.key} href={`${base}?view=${t.key}`} className="tab" aria-current={(view ?? 'all') === t.key ? 'page' : undefined}>
                {t.label} {t.n}
              </Link>
            ))}
          </nav>
          <table>
            <thead>
              <tr>
                <th>Date</th><th>Entry</th><th>Details</th>
                {side === 'vendor' ? <th>Paid by</th> : null}
                <th className="num">{side === 'customer' ? 'Receivable' : 'Payable'}</th>
                <th className="num">Paid</th>
                <th className="num">Balance</th>
                {side === 'customer' ? <th>Check</th> : null}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={`${r.source_type}-${r.source_id}`}>
                  <td style={{ whiteSpace: 'nowrap' }}>{formatDate(r.entry_date)}</td>
                  <td><Link href={`/${r.source_type === 'load' ? 'loads' : 'payments'}/${r.source_id}`} style={{ textDecoration: 'none' }}>{r.source_type === 'load' ? 'Load' : 'Payment'}</Link></td>
                  <td style={{ minWidth: 240 }}>{details(r)}</td>
                  {side === 'vendor' ? <td>{r.source_type === 'payment' ? r.other_party : ''}</td> : null}
                  <td className="num">{Number(charged(r)) ? formatMoney(charged(r)) : ''}</td>
                  <td className="num">{Number(paid(r)) ? formatMoney(paid(r)) : ''}</td>
                  <td className="num" style={{ fontWeight: 600 }}>{formatMoney(r.balance)}</td>
                  {side === 'customer' ? <td style={{ whiteSpace: 'nowrap' }}>{check(r)}</td> : null}
                </tr>
              ))}
              {shown.length === 0 ? <tr><td colSpan={8} className="muted">Nothing entered yet.</td></tr> : null}
            </tbody>
          </table>
          {filtered.length > shown.length ? (
            <div style={{ padding: '12px 18px' }} className="muted">
              Showing the latest {shown.length} of {filtered.length} entries. <Link href={`${base}?view=${view ?? 'all'}&all=1`}>Show all</Link>
            </div>
          ) : null}
        </section>
      </main>
    </>
  )
}
