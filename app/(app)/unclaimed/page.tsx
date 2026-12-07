import Link from 'next/link'
import { TopBar } from '@/components/TopBar'
import { formatDate } from '@/lib/dates'
import { formatMoney, parseDec, sum, toPlain } from '@/lib/money'
import { getOptions } from '@/lib/options'
import { requireSession } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'
import { MatchForm } from './MatchForm'

export const metadata = { title: 'Un-claimed payments · Retro Fuels' }

type Row = { id: string; payment_date: string; amount: number; reference: string | null; bank_account_id: string; bank: { code: string } | null }
type Search = { q?: string; bank?: string; from?: string; match?: string; matched?: string }

export default async function UnclaimedPage({ searchParams }: { searchParams: Promise<Search> }) {
  const session = await requireSession()
  const s = await searchParams
  const supabase = await createClient()
  let query = supabase.from('payments').select('id, payment_date, amount, reference, bank_account_id, bank:bank_accounts(code)')
    .eq('kind', 'unclaimed').eq('status', 'posted').order('payment_date', { ascending: false })
  if (s.bank) query = query.eq('bank_account_id', s.bank)
  if (s.from) query = query.gte('payment_date', s.from)
  const [{ data }, options] = await Promise.all([query, getOptions()])
  const all = (data ?? []) as unknown as Row[]
  const q = (s.q ?? '').trim().toLowerCase().replace(/,/g, '')
  const rows = all.filter((r) => !q || (r.reference ?? '').toLowerCase().includes(q) || String(r.amount).includes(q))
  const total = sum(all.map((r) => parseDec(r.amount)!))
  const accounts = new Set(all.map((r) => r.bank_account_id)).size
  const canMatch = session.role === 'owner' || session.role === 'accounts'
  const selected = rows.find((r) => r.id === s.match)
  const { data: matched } = s.matched
    ? await supabase.from('payments').select('amount, customer_id, customer:parties!payments_customer_id_fkey(name)').eq('id', s.matched).maybeSingle()
    : { data: null }
  const m = matched as unknown as { amount: number; customer_id: string; customer: { name: string } | null } | null
  const card = (label: string, value: string, note: string) => (
    <div className="panel" style={{ flex: '1 1 200px', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div className="muted" style={{ fontSize: 13, fontWeight: 500 }}>{label}</div>
      <div className="figure" style={{ fontSize: 22, fontWeight: 600 }}>{value}</div>
      <div className="muted" style={{ fontSize: 13 }}>{note}</div>
    </div>
  )

  return (
    <>
      <TopBar title="Un-claimed payments">
        {session.role !== 'viewer' ? <Link href="/payments/new?unclaimed=1" className="btn">New un-claimed deposit</Link> : null}
      </TopBar>
      <main className="content">
        {m ? (
          <div role="status" className="message message-ok">
            Matched {formatMoney(m.amount)} to {m.customer?.name}. It is now in <Link href={`/customers/${m.customer_id}`}>their ledger</Link>.
          </div>
        ) : null}
        <section aria-label="Totals" style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
          {card('Un-claimed amount', formatMoney(toPlain(total)), `${all.length} deposits with no payer yet`)}
          {card('Accounts affected', String(accounts), 'Retro accounts holding them')}
        </section>
        <section className="panel">
          <form className="filters" method="get">
            <div className="field"><label htmlFor="q">Search</label><input id="q" name="q" type="search" defaultValue={s.q ?? ''} placeholder="Reference or amount" /></div>
            <div className="field">
              <label htmlFor="bank">Bank account</label>
              <select id="bank" name="bank" defaultValue={s.bank ?? ''}>
                <option value="">All</option>
                {options.banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor="from">From date</label><input id="from" name="from" type="date" defaultValue={s.from ?? ''} /></div>
            <button type="submit" className="btn">Show</button>
          </form>
        </section>
        <div className="split">
          <section className="panel table-wrap" style={{ flex: '999 1 520px' }}>
            <table>
              <thead><tr><th>Date</th><th>Bank account</th><th>Instrument</th><th className="num">Amount</th>{canMatch ? <th /> : null}</tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} style={r.id === selected?.id ? { background: 'var(--row-hover)' } : undefined}>
                    <td style={{ whiteSpace: 'nowrap' }}><Link href={`/payments/${r.id}`} style={{ textDecoration: 'none' }}>{formatDate(r.payment_date)}</Link></td>
                    <td className="mono">{r.bank?.code}</td>
                    <td className="mono muted">{r.reference ?? 'No reference'}</td>
                    <td className="num">{formatMoney(r.amount)}</td>
                    {canMatch ? <td><Link href={`/unclaimed?${new URLSearchParams({ ...(s.q ? { q: s.q } : {}), ...(s.bank ? { bank: s.bank } : {}), ...(s.from ? { from: s.from } : {}), match: r.id })}`} className="btn btn-small">Match</Link></td> : null}
                  </tr>
                ))}
                {rows.length === 0 ? <tr><td colSpan={5} className="muted">No un-claimed deposits.</td></tr> : null}
              </tbody>
            </table>
          </section>
          {canMatch && selected ? (
            <aside className="split-aside panel panel-pad" aria-label="Match this deposit" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h2 style={{ fontSize: 15 }}>Match this deposit</h2>
              <div className="sums">
                <div><span>Date</span><span className="figure">{formatDate(selected.payment_date)}</span></div>
                <div><span>Account</span><span className="figure">{selected.bank?.code}</span></div>
                <div><span>Instrument</span><span className="figure">{selected.reference ?? 'No reference'}</span></div>
                <div><span>Amount</span><span className="figure">{formatMoney(selected.amount)}</span></div>
              </div>
              <MatchForm key={selected.id} paymentId={selected.id} customers={options.customers} />
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                The customer&apos;s net receivable falls by this amount on the deposit date, the deposit leaves this list,
                and the bank balance does not change.
              </p>
            </aside>
          ) : null}
        </div>
      </main>
    </>
  )
}
