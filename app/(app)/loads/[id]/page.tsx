import Link from 'next/link'
import { notFound } from 'next/navigation'
import { TopBar } from '@/components/TopBar'
import { formatDate } from '@/lib/dates'
import { getOptions } from '@/lib/options'
import { requireSession } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'
import { voidLoad } from '../actions'
import { LoadForm } from '../LoadForm'
import { VoidForm } from '../VoidForm'

export const metadata = { title: 'Load · Retro Fuels' }

const adjText = (xs: (number | string)[] | null) =>
  (xs ?? []).map((x) => (String(x).startsWith('-') ? String(x) : `+${x}`)).join(' ')

export default async function LoadPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const session = await requireSession()
  const { id } = await params
  const { saved } = await searchParams
  const supabase = await createClient()
  const { data: l } = await supabase
    .from('loads')
    .select('*, tanker:tankers(registration)')
    .eq('id', id)
    .maybeSingle()
  if (!l) notFound()
  const options = await getOptions()
  const canEdit = l.status !== 'void' && (session.role === 'owner' || session.role === 'accounts' || (session.role === 'entry' && l.status === 'unsold'))
  const status = l.status === 'void' ? 'Void' : l.status === 'unsold' ? 'Unsold, not posted' : 'Posted'

  return (
    <>
      <TopBar title={`Load ${l.tanker?.registration ?? ''}`} sub={<><Link href="/loads">Loads</Link> · loaded {formatDate(l.loading_date)} · {status}</>} />
      <main className="content">
        {saved ? <div role="status" className="message message-ok">Saved.</div> : null}
        {l.status === 'void' ? <div className="message message-warning">Void: {l.void_reason}</div> : null}
        {!canEdit && l.status !== 'void' ? (
          <div className="message message-warning">Only the Owner or Accounts can change a posted load.</div>
        ) : null}
        <LoadForm
          values={{
            id: l.id, loading_date: l.loading_date, reporting_date: l.reporting_date, tanker: l.tanker?.registration ?? '',
            product_id: l.product_id, origin_id: l.origin_id, destination_id: l.destination_id, vendor_id: l.vendor_id,
            loading_qty: String(l.loading_qty), purchase_base: String(l.purchase_base), purchase_adjustments: adjText(l.purchase_adjustments),
            customer_id: l.customer_id ?? '', delivered_qty: l.delivered_qty == null ? '' : String(l.delivered_qty),
            sell_base: l.sell_base == null ? '' : String(l.sell_base), sell_adjustments: adjText(l.sell_adjustments), notes: l.notes,
          }}
          options={options}
          readOnly={!canEdit}
        />
        {session.role === 'owner' && l.status !== 'void' ? <VoidForm id={l.id} action={voidLoad} what="load" /> : null}
      </main>
    </>
  )
}
