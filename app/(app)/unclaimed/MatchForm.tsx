'use client'

import type { Option } from '@/lib/options'
import { useForm } from '@/lib/use-form'
import { matchUnclaimed, type FormState } from '../bank/actions'

export function MatchForm({ paymentId, customers }: { paymentId: string; customers: Option[] }) {
  const [state, onSubmit, pending] = useForm<FormState>(matchUnclaimed, {})
  return (
    <form onSubmit={onSubmit} className="form" style={{ gap: 12 }}>
      {state.error ? <div role="alert" className="message message-error">{state.error}</div> : null}
      <input type="hidden" name="payment_id" value={paymentId} />
      <div className="field">
        <label htmlFor="customer_id">Customer who paid</label>
        <select id="customer_id" name="customer_id" required defaultValue="">
          <option value="" disabled>Choose</option>
          {customers.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <button type="submit" className="btn-main" disabled={pending}>{pending ? 'Matching' : 'Match to customer'}</button>
    </form>
  )
}
