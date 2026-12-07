import Link from 'next/link'
import { TopBar } from '@/components/TopBar'
import { getBalances } from '@/lib/balances'
import { formatDate } from '@/lib/dates'
import { compare, formatMoney, parseDec, sum, toPlain, type Dec } from '@/lib/money'
import { listParties } from '@/lib/parties'
import { requireSession } from '@/lib/session'

type Kind = 'customer' | 'vendor'
type Search = { q?: string; tag?: string; status?: string; sort?: string }
const ZERO: Dec = { v: BigInt(0), s: 0 }

export async function PartyList({ kind, search }: { kind: Kind; search: Search }) {
  const session = await requireSession()
  const canEdit = session.role === 'owner' || session.role === 'accounts'
  const [all, balances] = await Promise.all([listParties(), getBalances()])
  const byId = new Map(all.map((p) => [p.id, p]))
  const ofKind = all.filter((p) => (kind === 'customer' ? p.is_customer : p.is_vendor))
  const tags = [...new Set(ofKind.flatMap((p) => p.tags))].sort((a, b) => a.localeCompare(b))

  const q = (search.q ?? '').trim().toLowerCase()
  const status = search.status ?? 'active'
  const rows = ofKind.filter((p) => {
    if (status === 'active' && !p.active) return false
    if (status === 'off' && p.active) return false
    if (search.tag && !p.tags.includes(search.tag)) return false
    if (!q) return true
    return [p.name, p.short_name ?? '', ...p.tags, ...p.aliases.map((a) => a.alias)].some((t) =>
      t.toLowerCase().includes(q),
    )
  })

  const bal = (id: string) => balances.parties.get(id)
  const net = (id: string) => parseDec(kind === 'customer' ? bal(id)?.net_receivable : bal(id)?.net_payable) ?? ZERO
  const overdue = (id: string) => parseDec(bal(id)?.overdue) ?? ZERO
  const lastPaid = (id: string) => (kind === 'customer' ? bal(id)?.last_paid_by : bal(id)?.last_paid_to) ?? null
  const sort = search.sort ?? 'name'
  if (sort === 'balance') rows.sort((a, b) => compare(net(b.id), net(a.id)))
  if (sort === 'overdue') rows.sort((a, b) => compare(overdue(b.id), overdue(a.id)))
  const showTotals = session.role !== 'entry'
  const totalNet = sum(ofKind.map((p) => net(p.id)))
  const totalOverdue = sum(ofKind.map((p) => overdue(p.id)))
  const overdueCount = ofKind.filter((p) => overdue(p.id).v > BigInt(0)).length
  const dueSoon = sum(ofKind.map((p) => parseDec(bal(p.id)?.due_next_7_days) ?? ZERO))
  const largest = [...ofKind].sort((a, b) => compare(net(b.id), net(a.id)))[0]
  const card = (label: string, value: string, note: string) => (
    <div className="panel" style={{ flex: '1 1 220px', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div className="muted" style={{ fontSize: 13, fontWeight: 500 }}>{label}</div>
      <div className="figure" style={{ fontSize: 22, fontWeight: 600 }}>{value}</div>
      <div className="muted" style={{ fontSize: 13 }}>{note}</div>
    </div>
  )
  const statusOf = (p: (typeof rows)[number]) => {
    if (!p.active) return <span className="pill">Switched off</span>
    if (kind === 'vendor') return null
    const o = overdue(p.id)
    if (o.v > BigInt(0)) return <span className="pill pill-error">Overdue {formatMoney(toPlain(o))}</span>
    return net(p.id).v > BigInt(0) ? <span className="pill pill-ok">Within terms</span> : <span className="pill">Nothing owed</span>
  }

  const title = kind === 'customer' ? 'Customers' : 'Vendors'
  const days = (p: (typeof rows)[number]) => (kind === 'customer' ? p.credit_days_as_customer : p.credit_days_as_vendor)

  return (
    <>
      <TopBar title={title} sub={`${rows.length} shown of ${ofKind.length}`}>
        {showTotals ? <a className="btn" href={`/reports/xlsx?r=${kind === 'customer' ? 'receivables' : 'payables'}`}>Export to Excel</a> : null}
        {canEdit ? (
          <Link href={`/${kind === 'customer' ? 'customers' : 'vendors'}/new`} className="btn-main">
            New {kind}
          </Link>
        ) : null}
      </TopBar>
      <main className="content">
        {showTotals ? (
          <section aria-label="Totals" style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
            {kind === 'customer' ? (
              <>
                {card('Receivable from customers', formatMoney(toPlain(totalNet)), `${ofKind.length} customers`)}
                {card('Overdue', formatMoney(toPlain(totalOverdue)), `${overdueCount} customers past due date`)}
                {card('Due in the next 7 days', formatMoney(toPlain(dueSoon)), 'From reported loads')}
              </>
            ) : (
              <>
                {card('Payable to vendors', formatMoney(toPlain(totalNet)), `${ofKind.length} vendors`)}
                {card('Largest', largest ? formatMoney(toPlain(net(largest.id))) : '0', largest?.name ?? '')}
              </>
            )}
          </section>
        ) : null}
        <section className="panel">
          <form className="filters" method="get">
            <div className="field">
              <label htmlFor="q">Search</label>
              <input id="q" name="q" type="search" defaultValue={search.q ?? ''}
                placeholder={kind === 'customer' ? 'Name, other spelling or tag' : 'Name or other spelling'} />
            </div>
            {kind === 'customer' ? (
              <div className="field">
                <label htmlFor="tag">Tag</label>
                <select id="tag" name="tag" defaultValue={search.tag ?? ''}>
                  <option value="">All tags</option>
                  {tags.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
            ) : null}
            <div className="field">
              <label htmlFor="status">Status</label>
              <select id="status" name="status" defaultValue={status}>
                <option value="active">In use</option>
                <option value="off">Switched off</option>
                <option value="all">All</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="sort">Sort by</label>
              <select id="sort" name="sort" defaultValue={sort}>
                <option value="name">Name</option>
                <option value="balance">Largest balance</option>
                {kind === 'customer' ? <option value="overdue">Most overdue</option> : null}
              </select>
            </div>
            <button type="submit" className="btn">Show</button>
          </form>
        </section>
        <section className="panel table-wrap">
          <table>
            <thead>
              <tr>
                <th>{kind === 'customer' ? 'Customer' : 'Vendor'}</th>
                {kind === 'customer' ? <th className="hide-phone">Tags</th> : null}
                <th className="num hide-phone">Credit days</th>
                <th className="num">{kind === 'customer' ? 'Net receivable' : 'Net payable'}</th>
                {kind === 'customer' ? <th>Status</th> : null}
                <th className="hide-phone">Last payment</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const parent = p.parent_party_id ? byId.get(p.parent_party_id) : undefined
                return (
                  <tr key={p.id}>
                    <td>
                      <Link href={`/${kind === 'customer' ? 'customers' : 'vendors'}/${p.id}`} style={{ fontWeight: 600, textDecoration: 'none' }}>{p.name}</Link>
                      {!p.active && kind === 'vendor' ? <span className="pill" style={{ marginLeft: 8 }}>Switched off</span> : null}
                      {parent ? <div className="muted" style={{ fontSize: 13 }}>C/O {parent.name}</div> : null}
                    </td>
                    {kind === 'customer' ? (
                      <td className="hide-phone">{p.tags.map((t) => <span key={t} className="tag">{t}</span>)}</td>
                    ) : null}
                    <td className="num hide-phone">{days(p) ?? <span className="muted">Not set</span>}</td>
                    <td className="num">{formatMoney(toPlain(net(p.id)))}</td>
                    {kind === 'customer' ? <td style={{ whiteSpace: 'nowrap' }}>{statusOf(p)}</td> : null}
                    <td className="hide-phone muted">{lastPaid(p.id) ? formatDate(lastPaid(p.id)) : '—'}</td>
                  </tr>
                )
              })}
              {rows.length === 0 ? (
                <tr><td colSpan={5} className="muted">No {kind === 'customer' ? 'customers' : 'vendors'} to show.</td></tr>
              ) : null}
            </tbody>
          </table>
        </section>
      </main>
    </>
  )
}
