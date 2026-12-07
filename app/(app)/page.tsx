import Link from 'next/link'
import { LitresChart } from '@/components/LitresChart'
import { TopBar } from '@/components/TopBar'
import { getDashboard } from '@/lib/dashboard'
import { formatDate, formatLongDate } from '@/lib/dates'
import { formatMoney, formatQty, formatRate, parseDec, sum, toPlain, type Dec } from '@/lib/money'
import { requireSession } from '@/lib/session'

const m = (d: Dec) => formatMoney(toPlain(d))

export default async function DashboardPage() {
  const session = await requireSession()
  const d = await getDashboard()
  const money = session.role !== 'entry' // Entry staff do not see company totals
  const canEnter = session.role !== 'viewer'
  const a = d.attention

  const issues = [
    a.overdueCustomers > 0 && {
      tone: 'error', tag: 'Overdue', title: `${a.overdueCustomers} ${a.overdueCustomers === 1 ? 'customer is' : 'customers are'} past their due date`,
      detail: a.oldestDue ? `oldest due ${formatDate(a.oldestDue)}` : '', amount: money ? m(a.overdue) : '', action: 'View', href: '/customers?sort=overdue',
    },
    a.fixing > 0 && {
      tone: 'error', tag: 'Check rates', title: `${a.fixing} ${a.fixing === 1 ? 'load has' : 'loads have'} a loss${a.warning ? ' or a rate gain above ' + a.warning + ' per litre' : ''}`,
      detail: a.warning ? 'per litre, selling less purchasing rate' : 'warning level not set yet', amount: '', action: 'Review', href: '/loads?tab=fixing&from=',
    },
    a.unclaimedCount > 0 && {
      tone: 'warning', tag: 'Un-claimed', title: 'Deposits with no customer identified',
      detail: `${a.unclaimedCount} across ${a.unclaimedAccounts} bank ${a.unclaimedAccounts === 1 ? 'account' : 'accounts'}`, amount: money ? m(a.unclaimed) : '', action: 'Match', href: '/unclaimed',
    },
    a.unsold > 0 && {
      tone: 'warning', tag: 'Unsold', title: `${a.unsold} ${a.unsold === 1 ? 'load has' : 'loads have'} no customer yet`,
      detail: `${formatQty(toPlain(a.unsoldLitres))} L, not posted until sold`, amount: '', action: 'Open', href: '/loads?tab=unsold&from=',
    },
    a.notReported > 0 && {
      tone: 'warning', tag: 'Not reported', title: `${a.notReported} ${a.notReported === 1 ? 'load has' : 'loads have'} no reporting date`,
      detail: 'due dates cannot start', amount: '', action: 'Open', href: '/loads?tab=not_reported&from=',
    },
  ].filter(Boolean) as { tone: string; tag: string; title: string; detail: string; amount: string; action: string; href: string }[]

  const litresToday = sum(d.loadsToday.map((l) => parseDec(l.loading_qty)!))
  const gainToday = sum(d.loadsToday.filter((l) => l.rate_gain != null).map((l) => parseDec(l.rate_gain)!))
  const paidToday = sum(d.paymentsToday.map((p) => parseDec(p.amount)!))
  const card = (label: string, value: string, note: string, href: string, valueTone = '', noteColor = 'var(--muted)') => (
    <Link href={href} className="panel" style={{ flex: '1 1 230px', padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 6, textDecoration: 'none', color: 'inherit' }}>
      <span className="muted" style={{ fontSize: 13, fontWeight: 500 }}>{label}</span>
      <span className={`figure ${valueTone}`} style={{ fontSize: 26, fontWeight: 600, lineHeight: 1.2 }}>{value}</span>
      <span style={{ fontSize: 13, color: noteColor }}>{note}</span>
    </Link>
  )
  const month = new Date(`${d.today}T00:00:00Z`).toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' })

  return (
    <>
      <TopBar title="Dashboard" sub={formatLongDate()}>
        <form action="/search" method="get" role="search" style={{ flex: '0 1 300px' }}>
          <input type="search" name="q" aria-label="Search" placeholder="Search tanker, customer or reference" />
        </form>
        {canEnter ? <Link href="/payments/new" className="btn">New payment</Link> : null}
        {canEnter ? <Link href="/loads/new" className="btn-main">New load</Link> : null}
      </TopBar>
      <main className="content">
        {d.errors.length ? <div role="alert" className="message message-error">Some figures could not be loaded: {d.errors.join('; ')}</div> : null}
        {money ? (
          <section aria-label="Money position" style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
            {card('Receivable from customers', m(d.money.receivable), d.money.overdue.v > BigInt(0) ? `Overdue ${m(d.money.overdue)}` : 'Nothing overdue', '/customers?sort=balance',
              '', d.money.overdue.v > BigInt(0) ? 'var(--error)' : 'var(--muted)')}
            {card('Payable to vendors', m(d.money.payable), d.money.largestVendor ? `${d.money.largestVendor.name} ${m(d.money.largestVendor.amount)}` : 'Nothing payable', '/vendors?sort=balance')}
            {card('Bank and cash', m(d.money.bankTotal), `${d.money.bankCount} accounts · cash ${m(d.money.cash)}`, '/bank')}
            {card(`Rate gain, ${month}`, m(d.money.monthGain), `${d.money.monthLoads} loads · ${formatQty(toPlain(d.money.monthLitres))} L`, '/loads', d.money.monthGain.v < BigInt(0) ? 'negative' : 'positive')}
          </section>
        ) : null}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'stretch' }}>
          <div className="chart-wrap">
            <LitresChart days={d.chart} today={d.today} />
          </div>
          <section className="panel" style={{ flex: '5 1 420px', minWidth: 0, display: 'flex', flexDirection: 'column' }} aria-label="Needs attention">
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, padding: '16px 18px 10px' }}>
              <h2 style={{ fontSize: 15, marginRight: 'auto' }}>Needs attention</h2>
              <span className={`pill ${issues.length ? 'pill-error' : 'pill-ok'}`}>{issues.length ? `${issues.length} open` : 'All clear'}</span>
            </div>
            {issues.map((i) => (
              <div key={i.tag} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 18px', borderTop: '1px solid var(--hairline)' }}>
                <span aria-hidden="true" style={{ flex: '0 0 8px', height: 8, borderRadius: i.tone === 'error' ? '50%' : 2, background: i.tone === 'error' ? '#F87171' : '#FBBF24' }} />
                <div style={{ flex: '1 1 auto', minWidth: 0 }}>
                  <div style={{ fontWeight: 500 }}>{i.title}</div>
                  <div className="muted" style={{ fontSize: 13 }}>{i.tag}{i.detail ? ` · ${i.detail}` : ''}</div>
                </div>
                {i.amount ? <div className="figure" style={{ fontWeight: 600, textAlign: 'right' }}>{i.amount}</div> : null}
                <Link href={i.href} className="btn btn-small" style={{ flex: '0 0 auto' }}>{i.action}</Link>
              </div>
            ))}
            {issues.length === 0 ? <p className="muted" style={{ margin: 0, padding: '10px 18px 16px', borderTop: '1px solid var(--hairline)' }}>Nothing needs attention.</p> : null}
          </section>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }}>
          <section className="panel table-wrap" style={{ flex: '1 1 460px', minWidth: 0 }}>
            <div className="panel-head">
              <h2 style={{ marginRight: 0 }}>Loads entered today</h2>
              <span className="muted" style={{ fontSize: 13, marginRight: 'auto' }}>
                {d.loadsToday.length} {d.loadsToday.length === 1 ? 'load' : 'loads'} · {formatQty(toPlain(litresToday))} L{money ? ` · rate gain ${m(gainToday)}` : ''}
              </span>
              <Link href="/loads" style={{ fontWeight: 600, textDecoration: 'none' }}>All loads</Link>
            </div>
            <table>
              <thead><tr><th>Tanker</th><th className="hide-phone">Route</th><th>Customer</th><th className="num">Qty (L)</th><th className="num hide-phone">Sell rate</th></tr></thead>
              <tbody>
                {d.loadsToday.map((l) => (
                  <tr key={l.id}>
                    <td><Link href={`/loads/${l.id}`} className="mono" style={{ fontWeight: 600, textDecoration: 'none' }}>{l.tanker?.registration}</Link></td>
                    <td className="hide-phone">{l.origin?.name} to {l.destination?.name}</td>
                    <td>{l.customer?.name ?? <span className="muted">Unsold</span>}</td>
                    <td className="num">{formatQty(l.loading_qty)}</td>
                    <td className="num hide-phone">{formatRate(l.selling_rate)}</td>
                  </tr>
                ))}
                {d.loadsToday.length === 0 ? <tr><td colSpan={5} className="muted">No loads entered today.</td></tr> : null}
              </tbody>
            </table>
          </section>
          <section className="panel table-wrap" style={{ flex: '1 1 460px', minWidth: 0 }}>
            <div className="panel-head">
              <h2 style={{ marginRight: 0 }}>Payments entered today</h2>
              <span className="muted" style={{ fontSize: 13, marginRight: 'auto' }}>
                {d.paymentsToday.length} {d.paymentsToday.length === 1 ? 'payment' : 'payments'}{money ? ` · ${m(paidToday)}` : ''}
              </span>
              <Link href="/payments" style={{ fontWeight: 600, textDecoration: 'none' }}>All payments</Link>
            </div>
            <table>
              <thead><tr><th>Paid by</th><th>Paid to</th><th className="hide-phone">Bank</th><th className="hide-phone">Reference</th><th className="num">Amount</th></tr></thead>
              <tbody>
                {d.paymentsToday.map((p) => (
                  <tr key={p.id}>
                    <td style={{ fontWeight: 500 }}><Link href={`/payments/${p.id}`} style={{ textDecoration: 'none' }}>{p.kind === 'unclaimed' ? 'Un-claimed' : p.customer?.name ?? 'Retro'}</Link></td>
                    <td>{p.vendor?.name ?? `Retro Fuels ${p.bank?.code ?? ''}`}</td>
                    <td className="hide-phone">{p.counter_bank ?? p.bank?.code}</td>
                    <td className="hide-phone mono muted">{p.reference}</td>
                    <td className="num">{formatMoney(p.amount)}</td>
                  </tr>
                ))}
                {d.paymentsToday.length === 0 ? <tr><td colSpan={5} className="muted">No payments entered today.</td></tr> : null}
              </tbody>
            </table>
          </section>
        </div>
      </main>
    </>
  )
}
