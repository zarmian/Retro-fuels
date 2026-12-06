import { TopBar } from '@/components/TopBar'
import { defaultCreditDays, listParties } from '@/lib/parties'
import { requireRole } from '@/lib/session'
import { PartyForm } from './PartyForm'

export async function NewParty({ kind }: { kind: 'customer' | 'vendor' }) {
  await requireRole('owner', 'accounts')
  const [parties, days] = await Promise.all([listParties(), defaultCreditDays()])
  const list = kind === 'customer' ? '/customers' : '/vendors'
  return (
    <>
      <TopBar title={`New ${kind}`} />
      <main className="content">
        <section className="panel panel-pad">
          <PartyForm
            values={{ is_customer: kind === 'customer', is_vendor: kind === 'vendor' }}
            defaultDays={days}
            parents={parties.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name }))}
            cancelHref={list}
          />
        </section>
      </main>
    </>
  )
}
