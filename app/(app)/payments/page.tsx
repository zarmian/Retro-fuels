import Link from 'next/link'
import { TopBar } from '@/components/TopBar'
import { formatDate, todayIso } from '@/lib/dates'
import { fetchAll } from '@/lib/fetch-all'
import { formatMoney, parseDec, sum, toPlain } from '@/lib/money'
import { requireSession } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'
import { bankOf, PAYMENT_COLUMNS, payee, payer, type PaymentRow } from './data'

export const metadata = { title: 'Payments · Retro Fuels' }

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ q?: string; from?: string; to?: string; void?: string }> }) {
  const session = await requireSession()
  const s = await searchParams
  const today = todayIso()
  const from = s.from ?? `${today.slice(0, 8)}01`
  const to = s.to ?? ''
  const supabase = await createClient()
  const data = await fetchAll<PaymentRow>(((a: number, b: number) => {
    let x = supabase.from('payments').select(PAYMENT_COLUMNS)
      .order('payment_date', { ascending: false }).order('created_at', { ascending: false }).order('id')
    if (from) x = x.gte('payment_date', from)
    if (to) x = x.lte('payment_date', to)
    if (s.void !== '1') x = x.eq('status', 'posted')
    return x.range(a, b)
  }) as never)
  const error = null as { message: string } | null
  const q = (s.q ?? '').trim().toLowerCase()
  const rows = data.filter((p) =>
    !q || [payer(p), payee(p), p.reference ?? '', bankOf(p), String(p.amount)].some((t) => t.toLowerCase().includes(q)),
  )
  const total = sum(rows.filter((r) => r.status === 'posted').map((r) => parseDec(r.amount)!))

  return (
    <>
      <TopBar title="Payments">
        {session.role !== 'viewer' ? <Link href="/payments/new" className="btn-main">New payment</Link> : null}
      </TopBar>
      <main className="content">
        <section className="panel">
          <form className="filters" method="get">
            <div className="field"><label htmlFor="q">Search</label><input id="q" name="q" type="search" defaultValue={s.q ?? ''} placeholder="Name, reference, bank or amount" /></div>
            <div className="field"><label htmlFor="from">From</label><input id="from" name="from" type="date" defaultValue={from} /></div>
            <div className="field"><label htmlFor="to">To</label><input id="to" name="to" type="date" defaultValue={to} /></div>
            <label className="check" style={{ flex: '0 0 auto' }}><input type="checkbox" name="void" value="1" defaultChecked={s.void === '1'} /> Show void</label>
            <button type="submit" className="btn">Show</button>
          </form>
        </section>
        <section className="panel table-wrap">
          {error ? <div className="message message-error" style={{ margin: 16 }}>{error.message}</div> : null}
          <table>
            <thead>
              <tr><th>Date</th><th>Paid by</th><th>Paid to</th><th className="hide-phone">Bank</th><th className="hide-phone">Mode</th><th className="hide-phone">Reference</th><th className="num">Amount</th></tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td style={{ whiteSpace: 'nowrap' }}><Link href={`/payments/${p.id}`} style={{ textDecoration: 'none' }}>{formatDate(p.payment_date)}</Link></td>
                  <td style={{ fontWeight: 500 }}>{payer(p)}</td>
                  <td>{payee(p)}</td>
                  <td className="hide-phone">{bankOf(p)}</td>
                  <td className="hide-phone">{p.mode}</td>
                  <td className="hide-phone mono muted">{p.reference}</td>
                  <td className="num">{p.status === 'void' ? <span className="pill">Void</span> : null} {formatMoney(p.amount)}</td>
                </tr>
              ))}
              {rows.length === 0 ? <tr><td colSpan={7} className="muted">No payments to show.</td></tr> : null}
            </tbody>
            {session.role !== 'entry' && rows.length ? (
              <tfoot><tr style={{ fontWeight: 600 }}><td colSpan={6} style={{ padding: '9px 14px' }}>Total of {rows.filter((r) => r.status === 'posted').length} payments</td><td className="num" style={{ padding: '9px 14px' }}>{formatMoney(toPlain(total))}</td></tr></tfoot>
            ) : null}
          </table>
        </section>
      </main>
    </>
  )
}
