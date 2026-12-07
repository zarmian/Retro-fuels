import Link from 'next/link'
import { TopBar } from '@/components/TopBar'
import { todayIso } from '@/lib/dates'
import { requireSession } from '@/lib/session'
import { paymentFormData } from '../data'
import { PaymentForm } from '../PaymentForm'

export const metadata = { title: 'New payment · Retro Fuels' }

export default async function NewPaymentPage({ searchParams }: { searchParams: Promise<{ saved?: string; customer?: string; vendor?: string; unclaimed?: string; bank?: string }> }) {
  const session = await requireSession()
  const { saved, customer, vendor, unclaimed, bank } = await searchParams
  if (session.role === 'viewer') {
    return (<><TopBar title="New payment" /><main className="content"><div className="message message-warning">Your role is read-only.</div></main></>)
  }
  const data = await paymentFormData()
  return (
    <>
      <TopBar title="New payment" sub={<Link href="/payments">Payments</Link>} />
      <main className="content">
        {saved ? <div role="status" className="message message-ok">Payment saved. <Link href={`/payments/${saved}`}>Open it</Link></div> : null}
        <PaymentForm
          key={saved ?? 'new'}
          values={{
            payment_date: todayIso(), customer_id: customer ?? null, vendor_id: vendor ?? null, bank_account_id: bank ?? null,
            kind: unclaimed ? 'unclaimed' : customer && vendor ? 'customer_to_vendor' : undefined,
          }}
          readOnly={false}
          showBankBalance={session.role !== 'entry'}
          {...data}
        />
      </main>
    </>
  )
}
