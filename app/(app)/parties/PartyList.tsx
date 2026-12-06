import Link from 'next/link'
import { TopBar } from '@/components/TopBar'
import { listParties } from '@/lib/parties'
import { requireSession } from '@/lib/session'

type Kind = 'customer' | 'vendor'
type Search = { q?: string; tag?: string; status?: string }

export async function PartyList({ kind, search }: { kind: Kind; search: Search }) {
  const session = await requireSession()
  const canEdit = session.role === 'owner' || session.role === 'accounts'
  const all = await listParties()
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

  const title = kind === 'customer' ? 'Customers' : 'Vendors'
  const days = (p: (typeof rows)[number]) => (kind === 'customer' ? p.credit_days_as_customer : p.credit_days_as_vendor)

  return (
    <>
      <TopBar title={title} sub={`${rows.length} shown of ${ofKind.length}`}>
        {canEdit ? (
          <Link href={`/${kind === 'customer' ? 'customers' : 'vendors'}/new`} className="btn-main">
            New {kind}
          </Link>
        ) : null}
      </TopBar>
      <main className="content">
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
            <button type="submit" className="btn">Show</button>
          </form>
        </section>
        <section className="panel table-wrap">
          <table>
            <thead>
              <tr>
                <th>{kind === 'customer' ? 'Customer' : 'Vendor'}</th>
                {kind === 'customer' ? <th className="hide-phone">Tags</th> : null}
                <th className="num">Credit days</th>
                <th className="hide-phone">Also</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const parent = p.parent_party_id ? byId.get(p.parent_party_id) : undefined
                return (
                  <tr key={p.id}>
                    <td>
                      <Link href={`/parties/${p.id}`} style={{ fontWeight: 600, textDecoration: 'none' }}>{p.name}</Link>
                      {parent ? <div className="muted" style={{ fontSize: 13 }}>C/O {parent.name}</div> : null}
                    </td>
                    {kind === 'customer' ? (
                      <td className="hide-phone">{p.tags.map((t) => <span key={t} className="tag">{t}</span>)}</td>
                    ) : null}
                    <td className="num">{days(p) ?? <span className="muted">Not set</span>}</td>
                    <td className="hide-phone muted">
                      {kind === 'customer' && p.is_vendor ? 'Also a vendor' : kind === 'vendor' && p.is_customer ? 'Also a customer' : ''}
                    </td>
                    <td>{p.active ? <span className="pill pill-ok">In use</span> : <span className="pill">Switched off</span>}</td>
                  </tr>
                )
              })}
              {rows.length === 0 ? (
                <tr><td colSpan={5} className="muted">No {kind === 'customer' ? 'customers' : 'vendors'} to show.</td></tr>
              ) : null}
            </tbody>
          </table>
        </section>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          Balances, overdue amounts and last tally appear here once loads and payments are entered (step 3).
        </p>
      </main>
    </>
  )
}
