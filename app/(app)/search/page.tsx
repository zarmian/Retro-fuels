import Link from 'next/link'
import { TopBar } from '@/components/TopBar'
import { formatDate } from '@/lib/dates'
import { formatMoney, formatQty } from '@/lib/money'
import { listParties } from '@/lib/parties'
import { requireSession } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'

export const metadata = { title: 'Search · Retro Fuels' }

const like = (q: string) => `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireSession()
  const q = ((await searchParams).q ?? '').trim()
  const supabase = await createClient()
  const lower = q.toLowerCase()
  const [parties, tankers, payments] = q
    ? await Promise.all([
        listParties(),
        supabase.from('tankers').select('id, registration').ilike('registration', like(q)).limit(20),
        supabase.from('payments')
          .select('id, payment_date, amount, reference, kind, customer:parties!payments_customer_id_fkey(name), vendor:parties!payments_vendor_id_fkey(name)')
          .ilike('reference', like(q)).order('payment_date', { ascending: false }).limit(30),
      ])
    : [[], { data: [] }, { data: [] }]
  const tankerIds = (tankers.data ?? []).map((t) => t.id)
  const { data: loads } = tankerIds.length
    ? await supabase.from('loads')
        .select('id, loading_date, loading_qty, status, tanker:tankers(registration), customer:parties!loads_customer_id_fkey(name), vendor:parties!loads_vendor_id_fkey(name)')
        .in('tanker_id', tankerIds).order('loading_date', { ascending: false }).limit(30)
    : { data: [] }
  const foundParties = parties.filter((p) =>
    [p.name, p.short_name ?? '', ...p.aliases.map((a) => a.alias)].some((t) => t.toLowerCase().includes(lower)))
  const loadRows = (loads ?? []) as unknown as { id: string; loading_date: string; loading_qty: number; status: string; tanker: { registration: string } | null; customer: { name: string } | null; vendor: { name: string } | null }[]
  const payRows = (payments.data ?? []) as unknown as { id: string; payment_date: string; amount: number; reference: string; kind: string; customer: { name: string } | null; vendor: { name: string } | null }[]
  const none = q && !foundParties.length && !loadRows.length && !payRows.length

  return (
    <>
      <TopBar title="Search">
        <form action="/search" method="get" role="search" style={{ flex: '0 1 340px' }}>
          <input type="search" name="q" aria-label="Search" defaultValue={q} placeholder="Search tanker, customer or reference" autoFocus />
        </form>
      </TopBar>
      <main className="content">
        {!q ? <p className="muted" style={{ margin: 0 }}>Type a tanker number, a customer or vendor name, or a payment reference.</p> : null}
        {none ? <p className="muted" style={{ margin: 0 }}>Nothing found for “{q}”.</p> : null}
        {foundParties.length ? (
          <section className="panel table-wrap">
            <div className="panel-head"><h2>Customers and vendors</h2></div>
            <table><tbody>
              {foundParties.map((p) => (
                <tr key={p.id}>
                  <td style={{ fontWeight: 600 }}>{p.name}</td>
                  <td>
                    {p.is_customer ? <Link href={`/customers/${p.id}`} style={{ marginRight: 16 }}>Customer ledger</Link> : null}
                    {p.is_vendor ? <Link href={`/vendors/${p.id}`}>Vendor ledger</Link> : null}
                  </td>
                </tr>
              ))}
            </tbody></table>
          </section>
        ) : null}
        {loadRows.length ? (
          <section className="panel table-wrap">
            <div className="panel-head"><h2>Loads</h2></div>
            <table><tbody>
              {loadRows.map((l) => (
                <tr key={l.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{formatDate(l.loading_date)}</td>
                  <td><Link href={`/loads/${l.id}`} className="mono" style={{ fontWeight: 600, textDecoration: 'none' }}>{l.tanker?.registration}</Link></td>
                  <td>{l.vendor?.name} to {l.customer?.name ?? 'unsold'}</td>
                  <td className="num">{formatQty(l.loading_qty)} L</td>
                  <td>{l.status === 'void' ? <span className="pill">Void</span> : null}</td>
                </tr>
              ))}
            </tbody></table>
          </section>
        ) : null}
        {payRows.length ? (
          <section className="panel table-wrap">
            <div className="panel-head"><h2>Payments</h2></div>
            <table><tbody>
              {payRows.map((p) => (
                <tr key={p.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{formatDate(p.payment_date)}</td>
                  <td><Link href={`/payments/${p.id}`} className="mono" style={{ textDecoration: 'none' }}>{p.reference}</Link></td>
                  <td>{p.kind === 'unclaimed' ? 'Un-claimed' : p.customer?.name ?? 'Retro'} to {p.vendor?.name ?? 'Retro Fuels'}</td>
                  <td className="num">{formatMoney(p.amount)}</td>
                </tr>
              ))}
            </tbody></table>
          </section>
        ) : null}
      </main>
    </>
  )
}
