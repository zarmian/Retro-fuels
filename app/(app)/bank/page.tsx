import Link from 'next/link'
import { TopBar } from '@/components/TopBar'
import { getBalances } from '@/lib/balances'
import { formatDate } from '@/lib/dates'
import { fetchAll } from '@/lib/fetch-all'
import { formatMoney, parseDec, sum, toPlain, type Dec } from '@/lib/money'
import { getOptions } from '@/lib/options'
import { requireSession } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'

export const metadata = { title: 'Bank and cash · Retro Fuels' }

type Row = {
  entry_date: string; source_type: string; source_id: string; money_in: number; money_out: number; balance: number
  particulars: string | null; instrument: string | null
}
const ZERO: Dec = { v: BigInt(0), s: 0 }

export default async function BankPage({ searchParams }: { searchParams: Promise<{ account?: string; all?: string }> }) {
  const session = await requireSession()
  if (session.role === 'entry') {
    return (<><TopBar title="Bank and cash" /><main className="content"><div className="message message-warning">Bank and cash balances are for the Owner, Accounts and Viewer roles.</div></main></>)
  }
  const { account, all } = await searchParams
  const supabase = await createClient()
  const [options, balances, unclaimed] = await Promise.all([
    getOptions(),
    getBalances(),
    supabase.from('payments').select('bank_account_id, amount').eq('kind', 'unclaimed').eq('status', 'posted'),
  ])
  const banks = options.banks.filter((b) => b.active || (parseDec(balances.banks.get(b.id)) ?? ZERO).v !== BigInt(0))
  const bal = (id: string) => parseDec(balances.banks.get(id)) ?? ZERO
  const total = (kind?: string) => sum(banks.filter((b) => !kind || b.kind === kind).map((b) => bal(b.id)))
  const unclaimedTotal = sum((unclaimed.data ?? []).map((u) => parseDec(u.amount)!))
  const unclaimedAccounts = new Set((unclaimed.data ?? []).map((u) => u.bank_account_id)).size
  const selected = banks.find((b) => b.id === account) ?? banks[0]
  const rows = selected
    ? await fetchAll<Row>((a, b) => supabase.rpc('bank_ledger', { p_bank: selected.id }).order('seq').range(a, b))
    : []
  const shown = all === '1' ? rows : rows.slice(-100)
  const canEnter = session.role === 'owner' || session.role === 'accounts'
  const card = (label: string, value: string, note: string) => (
    <div className="panel" style={{ flex: '1 1 200px', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div className="muted" style={{ fontSize: 13, fontWeight: 500 }}>{label}</div>
      <div className="figure" style={{ fontSize: 22, fontWeight: 600 }}>{value}</div>
      <div className="muted" style={{ fontSize: 13 }}>{note}</div>
    </div>
  )

  return (
    <>
      <TopBar title="Bank and cash">
        {canEnter ? <Link href={`/bank/new?kind=transfer&account=${selected?.id ?? ''}`} className="btn">Transfer between accounts</Link> : null}
        {canEnter ? <Link href={`/bank/new?account=${selected?.id ?? ''}`} className="btn-main">New bank entry</Link> : null}
      </TopBar>
      <main className="content">
        <section aria-label="Totals" style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
          {card('Bank and cash', formatMoney(toPlain(total())), `${banks.filter((b) => b.kind === 'bank').length} accounts and cash in hand`)}
          {card('In banks', formatMoney(toPlain(total('bank'))), 'All bank accounts')}
          {card('Cash in hand', formatMoney(toPlain(total('cash'))), 'Petty cash')}
          {card('Un-claimed inside these', formatMoney(toPlain(unclaimedTotal)), `${unclaimedAccounts} accounts affected`)}
        </section>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>Balances are from the entries in this system. Opening balances come with the start date (open question 17).</p>
        <div className="split">
          <section className="panel table-wrap" style={{ flex: '1 1 280px' }}>
            <table>
              <thead><tr><th>Account</th><th className="num">Balance</th></tr></thead>
              <tbody>
                {banks.map((b) => (
                  <tr key={b.id} style={b.id === selected?.id ? { background: 'var(--row-hover)' } : undefined}>
                    <td>
                      <Link href={`/bank?account=${b.id}`} className="mono" style={{ fontWeight: 600, textDecoration: 'none' }}
                        aria-current={b.id === selected?.id ? 'true' : undefined}>{b.name}</Link>
                      <div className="muted" style={{ fontSize: 13 }}>{b.kind === 'cash' ? 'Cash' : b.bank}</div>
                    </td>
                    <td className="num">{formatMoney(toPlain(bal(b.id)))}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr style={{ fontWeight: 600 }}><td style={{ padding: '9px 14px' }}>Total</td><td className="num" style={{ padding: '9px 14px' }}>{formatMoney(toPlain(total()))}</td></tr></tfoot>
            </table>
          </section>
          <section className="panel table-wrap" style={{ flex: '999 1 560px' }}>
            <div className="panel-head"><h2>{selected?.name ?? 'No account'}</h2><span className="muted" style={{ fontSize: 13 }}>{rows.length} entries</span></div>
            <table>
              <thead><tr><th>Date</th><th>Particulars</th><th className="hide-phone">Instrument</th><th className="num">Money in</th><th className="num">Money out</th><th className="num">Balance</th></tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={`${r.source_type}-${r.source_id}`}>
                    <td style={{ whiteSpace: 'nowrap' }}>{formatDate(r.entry_date)}</td>
                    <td><Link href={r.source_type === 'payment' ? `/payments/${r.source_id}` : `/bank/entries/${r.source_id}`} style={{ textDecoration: 'none' }}>{r.particulars}</Link></td>
                    <td className="hide-phone mono muted">{r.instrument}</td>
                    <td className="num">{Number(r.money_in) ? formatMoney(r.money_in) : ''}</td>
                    <td className="num">{Number(r.money_out) ? formatMoney(r.money_out) : ''}</td>
                    <td className="num" style={{ fontWeight: 600 }}>{formatMoney(r.balance)}</td>
                  </tr>
                ))}
                {shown.length === 0 ? <tr><td colSpan={6} className="muted">Nothing entered yet.</td></tr> : null}
              </tbody>
            </table>
            {rows.length > shown.length ? (
              <div style={{ padding: '12px 18px' }} className="muted">
                Showing the latest {shown.length} of {rows.length}. <Link href={`/bank?account=${selected?.id}&all=1`}>Show all</Link>
              </div>
            ) : null}
          </section>
        </div>
      </main>
    </>
  )
}
