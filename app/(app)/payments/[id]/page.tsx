import Link from 'next/link'
import { notFound } from 'next/navigation'
import { TopBar } from '@/components/TopBar'
import { formatDate } from '@/lib/dates'
import { formatMoney } from '@/lib/money'
import { requireSession } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'
import { voidPayment } from '../actions'
import { PAYMENT_COLUMNS, paymentFormData, type PaymentRow } from '../data'
import { PaymentForm } from '../PaymentForm'
import { VoidForm } from '../../loads/VoidForm'

export const metadata = { title: 'Payment · Retro Fuels' }

export default async function PaymentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const session = await requireSession()
  const { id } = await params
  const { saved } = await searchParams
  const supabase = await createClient()
  const { data } = await supabase.from('payments').select(PAYMENT_COLUMNS).eq('id', id).maybeSingle()
  if (!data) notFound()
  const p = data as unknown as PaymentRow
  const form = await paymentFormData()
  const canEdit = p.status !== 'void' && (session.role === 'owner' || session.role === 'accounts')
  return (
    <>
      <TopBar title={`Payment ${formatMoney(p.amount)}`} sub={<><Link href="/payments">Payments</Link> · {formatDate(p.payment_date)} · {p.status === 'void' ? 'Void' : 'Posted'}</>} />
      <main className="content">
        {saved ? <div role="status" className="message message-ok">Saved.</div> : null}
        {p.status === 'void' ? <div className="message message-warning">Void: {p.void_reason}</div> : null}
        {p.matched_at ? <div className="message message-ok">Un-claimed deposit, matched to this customer on {formatDate(p.matched_at)}.</div> : null}
        {!canEdit && p.status !== 'void' ? <div className="message message-warning">Only the Owner or Accounts can change a saved payment.</div> : null}
        <PaymentForm
          values={{
            id: p.id, kind: p.kind, payment_date: p.payment_date, customer_id: p.customer_id, vendor_id: p.vendor_id,
            bank_account_id: p.bank_account_id, counter_bank: p.counter_bank, mode: p.mode, reference: p.reference,
            amount: String(p.amount), description: p.description,
          }}
          readOnly={!canEdit}
          showBankBalance={session.role !== 'entry'}
          {...form}
        />
        {session.role === 'owner' && p.status !== 'void' ? <VoidForm id={p.id} action={voidPayment} what="payment" /> : null}
      </main>
    </>
  )
}
