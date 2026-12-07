'use client'

import { useForm } from '@/lib/use-form'
import type { FormState } from './actions'

export function VoidForm({ id, action: serverAction, what }: {
  id: string
  action: (prev: FormState, f: FormData) => Promise<FormState>
  what: string
}) {
  const [state, onSubmit, pending] = useForm<FormState>(serverAction, {})
  return (
    <details className="panel">
      <summary className="panel-head"><h2>Void this {what}</h2><span className="btn btn-small">Void</span></summary>
      <form onSubmit={onSubmit} className="form" style={{ padding: '0 18px 16px', gap: 12 }}>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          Voiding reverses its postings in the books. The {what} stays on record, marked void, with your reason.
        </p>
        {state.error ? <div role="alert" className="message message-error">{state.error}</div> : null}
        <input type="hidden" name="id" value={id} />
        <div className="form-row">
          <div className="field">
            <label htmlFor="reason">Reason</label>
            <input id="reason" name="reason" required />
          </div>
          <button type="submit" className="btn" disabled={pending} style={{ borderColor: 'var(--error)', color: 'var(--error)' }}>
            {pending ? 'Voiding' : `Void ${what}`}
          </button>
        </div>
      </form>
    </details>
  )
}
