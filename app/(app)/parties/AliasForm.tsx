'use client'

import { useForm } from '@/lib/use-form'
import { useEffect, useRef } from 'react'
import { addAlias, type FormState } from './actions'

export function AliasForm({ partyId }: { partyId: string }) {
  const [state, onSubmit, pending] = useForm<FormState>(addAlias, {})
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (!state.error) form.current?.reset()
  }, [state])
  return (
    <form ref={form} onSubmit={onSubmit} className="form" style={{ gap: 8 }}>
      {state.error ? <div role="alert" className="message message-error">{state.error}</div> : null}
      <input type="hidden" name="party_id" value={partyId} />
      <div className="form-row">
        <div className="field">
          <label htmlFor="alias">Another spelling</label>
          <input id="alias" name="alias" placeholder="As written in the Excel sheets" />
        </div>
        <button type="submit" className="btn" disabled={pending}>Add spelling</button>
      </div>
    </form>
  )
}
