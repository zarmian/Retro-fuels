'use client'

import { useForm } from '@/lib/use-form'
import { startRun, type FormState } from './actions'

export function StartRun() {
  const [state, onSubmit, pending] = useForm<FormState>(startRun, {})
  return (
    <form onSubmit={onSubmit} className="form">
      {state.error ? <div role="alert" className="message message-error">{state.error}</div> : null}
      <div className="form-row">
        <div className="field">
          <label htmlFor="run-name">Name</label>
          <input id="run-name" name="name" required autoComplete="off" />
        </div>
        <div style={{ flex: 'none' }}>
          <button type="submit" className="btn-main" disabled={pending}>{pending ? 'Starting' : 'Start'}</button>
        </div>
      </div>
    </form>
  )
}
