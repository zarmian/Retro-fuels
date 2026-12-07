'use client'

import { useForm } from '@/lib/use-form'
import { useEffect, useRef } from 'react'
import { RATE_BASES, RATE_KEYS } from '@/lib/lists'
import { addRateChange, saveDefaults, type FormState } from './actions'

function Messages({ state }: { state: FormState }) {
  if (state.error) return <div role="alert" className="message message-error">{state.error}</div>
  if (state.ok) return <div role="status" className="message message-ok">{state.ok}</div>
  return null
}

export function AddRateChange({ method }: { method: 'customer' | 'vendor' }) {
  const [state, onSubmit, pending] = useForm<FormState>(addRateChange, {})
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (state.ok) form.current?.reset()
  }, [state])
  const id = (n: string) => `${method}-${n}`
  return (
    <form ref={form} onSubmit={onSubmit} className="form" style={{ padding: '0 18px 16px', gap: 12 }}>
      <Messages state={state} />
      <input type="hidden" name="method" value={method} />
      <div className="form-row">
        <div className="field">
          <label htmlFor={id('key')}>Setting</label>
          <select id={id('key')} name="key" required defaultValue="">
            <option value="" disabled>Choose</option>
            {RATE_KEYS[method].map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor={id('base')}>Calculated on</label>
          <select id={id('base')} name="base" required defaultValue="">
            <option value="" disabled>Choose</option>
            {RATE_BASES.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor={id('value')}>Value</label>
          <input id={id('value')} name="value" inputMode="decimal" placeholder="Percent, or rupees per trip" />
        </div>
        <div className="field">
          <label htmlFor={id('from')}>Starts on</label>
          <input id={id('from')} name="effective_from" type="date" required />
        </div>
      </div>
      <div><button type="submit" className="btn" disabled={pending}>{pending ? 'Adding' : 'Add change'}</button></div>
    </form>
  )
}

export function DefaultsForm({ creditDays, warning }: { creditDays: string; warning: string }) {
  const [state, onSubmit, pending] = useForm<FormState>(saveDefaults, {})
  return (
    <form onSubmit={onSubmit} className="form" style={{ gap: 12 }}>
      <Messages state={state} />
      <div className="form-row">
        <div className="field">
          <label htmlFor="default_credit_days">Default credit days</label>
          <input id="default_credit_days" name="default_credit_days" inputMode="numeric" defaultValue={creditDays} required />
        </div>
        <div className="field">
          <label htmlFor="rate_gain_warning_per_litre">Warn when rate gain per litre is above</label>
          <input id="rate_gain_warning_per_litre" name="rate_gain_warning_per_litre" inputMode="decimal"
            defaultValue={warning} placeholder="Not set" />
        </div>
      </div>
      <div><button type="submit" className="btn" disabled={pending}>{pending ? 'Saving' : 'Save defaults'}</button></div>
    </form>
  )
}
