import Link from 'next/link'
import { notFound } from 'next/navigation'
import { TopBar } from '@/components/TopBar'
import { defaultCreditDays, getParty, listParties } from '@/lib/parties'
import { requireSession } from '@/lib/session'
import { AliasForm } from '../AliasForm'
import { removeAlias } from '../actions'
import { PartyForm } from '../PartyForm'

export const metadata = { title: 'Party · Retro Fuels' }

export default async function PartyPage({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ saved?: string }>
}) {
  const session = await requireSession()
  const { id } = await params
  const { saved } = await searchParams
  const party = await getParty(id)
  if (!party) notFound()
  const canEdit = session.role === 'owner' || session.role === 'accounts'
  const [all, days] = await Promise.all([listParties(), defaultCreditDays()])
  const parent = all.find((p) => p.id === party.parent_party_id)
  const under = all.filter((p) => p.parent_party_id === party.id)
  const kinds = [party.is_customer ? 'Customer' : null, party.is_vendor ? 'Vendor' : null].filter(Boolean).join(' and ')
  const back = party.is_customer ? '/customers' : '/vendors'

  return (
    <>
      <TopBar title={party.name} sub={`${kinds}${party.active ? '' : ' · switched off'}`}>
        {party.is_customer ? <Link href={`/customers/${party.id}`} className="btn">Customer ledger</Link> : null}
        {party.is_vendor ? <Link href={`/vendors/${party.id}`} className="btn">Vendor ledger</Link> : null}
      </TopBar>
      <main className="content">
        {saved ? <div role="status" className="message message-ok">Saved.</div> : null}
        <section className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h2 style={{ fontSize: 15 }}>Details</h2>
          {canEdit ? (
            <PartyForm
              values={party}
              defaultDays={days}
              parents={all.filter((p) => p.id !== party.id && p.active).map((p) => ({ id: p.id, name: p.name }))}
              cancelHref={back}
            />
          ) : (
            <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '6px 16px' }}>
              <dt className="muted">Short name</dt><dd style={{ margin: 0 }}>{party.short_name ?? '—'}</dd>
              {party.is_customer ? <><dt className="muted">Credit days as customer</dt><dd style={{ margin: 0 }}>{party.credit_days_as_customer ?? 'Not set'}</dd></> : null}
              {party.is_vendor ? <><dt className="muted">Credit days as vendor</dt><dd style={{ margin: 0 }}>{party.credit_days_as_vendor ?? 'Not set'}</dd></> : null}
              <dt className="muted">C/O</dt><dd style={{ margin: 0 }}>{parent?.name ?? 'None'}</dd>
              <dt className="muted">Tags</dt><dd style={{ margin: 0 }}>{party.tags.join(', ') || '—'}</dd>
              <dt className="muted">Notes</dt><dd style={{ margin: 0 }}>{party.notes ?? '—'}</dd>
            </dl>
          )}
        </section>

        {under.length ? (
          <section className="panel panel-pad">
            <h2 style={{ fontSize: 15, marginBottom: 8 }}>Parties C/O {party.name}</h2>
            {under.map((p) => <div key={p.id}><Link href={`/parties/${p.id}`}>{p.name}</Link></div>)}
          </section>
        ) : null}

        <section className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <h2 style={{ fontSize: 15 }}>Other spellings</h2>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: 13 }}>
              How this name is written in the Excel sheets. Used to match rows when importing.
            </p>
          </div>
          {party.aliases.length ? (
            <ul style={{ margin: 0, paddingLeft: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {party.aliases.map((a) => (
                <li key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span className="mono">{a.alias}</span>
                  {canEdit ? (
                    <form action={removeAlias}>
                      <input type="hidden" name="id" value={a.id} />
                      <input type="hidden" name="party_id" value={party.id} />
                      <button type="submit" className="link-button">Remove</button>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : <p className="muted" style={{ margin: 0 }}>None yet.</p>}
          {canEdit ? <AliasForm partyId={party.id} /> : null}
        </section>
      </main>
    </>
  )
}
