'use client'

import { useForm } from '@/lib/use-form'
import { useEffect, useRef } from 'react'
import { addLogin, type FormState } from './actions'
import { RoleChoice } from './RoleChoice'

export function AddLoginForm() {
  const [state, onSubmit, pending] = useForm<FormState>(addLogin, {})
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (state.ok) form.current?.reset()
  }, [state])
  return (
    <form ref={form} onSubmit={onSubmit} className="form">
      {state.error ? <div role="alert" className="message message-error">{state.error}</div> : null}
      {state.ok ? <div role="status" className="message message-ok">{state.ok}</div> : null}
      <div className="form-row">
        <div className="field">
          <label htmlFor="add-name">Name</label>
          <input id="add-name" name="name" required autoComplete="off" />
        </div>
        <div className="field">
          <label htmlFor="add-email">Email</label>
          <input id="add-email" name="email" type="email" required autoComplete="off" />
        </div>
        <div className="field">
          <label htmlFor="add-password">Password</label>
          <input id="add-password" name="password" type="text" required autoComplete="new-password" />
          <div className="hint">Give this to the person yourself.</div>
        </div>
      </div>
      <RoleChoice />
      <div>
        <button type="submit" className="btn-main" disabled={pending}>{pending ? 'Adding' : 'Add login'}</button>
      </div>
    </form>
  )
}
