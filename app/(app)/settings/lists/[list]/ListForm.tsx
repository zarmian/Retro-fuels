'use client'

import { useForm } from '@/lib/use-form'
import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { LISTS } from '@/lib/lists'
import { saveListItem, type FormState } from '../../actions'

export function ListForm({ list, item }: { list: string; item?: Record<string, string | boolean | null> }) {
  const config = LISTS[list]
  const [state, onSubmit, pending] = useForm<FormState>(saveListItem, {})
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (state.ok) form.current?.reset()
  }, [state])
  return (
    <form ref={form} onSubmit={onSubmit} className="form" style={{ gap: 12 }}>
      {state.error ? <div role="alert" className="message message-error">{state.error}</div> : null}
      {state.ok ? <div role="status" className="message message-ok">{state.ok}</div> : null}
      <input type="hidden" name="list" value={list} />
      {item ? <input type="hidden" name="id" value={String(item.id)} /> : null}
      <div className="form-row">
        {config.fields.map((f) => (
          <div key={f.name} className="field">
            <label htmlFor={f.name}>{f.label}</label>
            {f.options ? (
              <select id={f.name} name={f.name} defaultValue={String(item?.[f.name] ?? f.options[0].value)}>
                {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : (
              <input id={f.name} name={f.name} required={f.required} defaultValue={String(item?.[f.name] ?? '')} />
            )}
          </div>
        ))}
      </div>
      {item ? (
        <label className="check">
          <input type="checkbox" name="active" defaultChecked={Boolean(item.active)} />
          In use (untick to switch off; old entries keep it)
        </label>
      ) : null}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <button type="submit" className="btn-main" disabled={pending}>{item ? 'Save' : `Add ${config.one}`}</button>
        {item ? <Link href={`/settings/lists/${list}`} className="btn">Cancel</Link> : null}
      </div>
    </form>
  )
}
