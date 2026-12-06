'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { saveParty, type FormState } from './actions'

type Option = { id: string; name: string }
type Values = {
  id?: string
  name?: string
  short_name?: string | null
  is_customer?: boolean
  is_vendor?: boolean
  credit_days_as_customer?: number | null
  credit_days_as_vendor?: number | null
  parent_party_id?: string | null
  tags?: string[]
  notes?: string | null
  active?: boolean
}

export function PartyForm({ values, defaultDays, parents, cancelHref }: {
  values: Values
  defaultDays: string
  parents: Option[]
  cancelHref: string
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveParty, {})
  const editing = Boolean(values.id)
  const daysValue = (v: number | null | undefined) => (v == null ? (editing ? '' : defaultDays) : String(v))
  return (
    <form action={action} className="form">
      {state.error ? <div role="alert" className="message message-error">{state.error}</div> : null}
      {values.id ? <input type="hidden" name="id" value={values.id} /> : null}
      <div className="form-row">
        <div className="field" style={{ flexBasis: 320 }}>
          <label htmlFor="name">Name</label>
          <input id="name" name="name" required defaultValue={values.name ?? ''} />
        </div>
        <div className="field">
          <label htmlFor="short_name">Short name</label>
          <input id="short_name" name="short_name" defaultValue={values.short_name ?? ''} />
        </div>
      </div>
      <div className="form-row" style={{ alignItems: 'flex-start' }}>
        <div className="field">
          <label className="check"><input type="checkbox" name="is_customer" defaultChecked={values.is_customer} /> Customer</label>
          <label htmlFor="credit_days_as_customer">Credit days as customer</label>
          <input id="credit_days_as_customer" name="credit_days_as_customer" inputMode="numeric"
            defaultValue={daysValue(values.credit_days_as_customer)} />
        </div>
        <div className="field">
          <label className="check"><input type="checkbox" name="is_vendor" defaultChecked={values.is_vendor} /> Vendor</label>
          <label htmlFor="credit_days_as_vendor">Credit days as vendor</label>
          <input id="credit_days_as_vendor" name="credit_days_as_vendor" inputMode="numeric"
            defaultValue={daysValue(values.credit_days_as_vendor)} />
        </div>
      </div>
      <div className="form-row">
        <div className="field">
          <label htmlFor="parent_party_id">C/O (sits under another party)</label>
          <select id="parent_party_id" name="parent_party_id" defaultValue={values.parent_party_id ?? ''}>
            <option value="">None</option>
            {parents.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="tags">Tags</label>
          <input id="tags" name="tags" defaultValue={(values.tags ?? []).join(', ')} placeholder="GROUP, OFFICE" />
          <div className="hint">Separate with commas.</div>
        </div>
      </div>
      <div>
        <label htmlFor="notes">Notes</label>
        <textarea id="notes" name="notes" defaultValue={values.notes ?? ''} />
      </div>
      {editing ? (
        <label className="check">
          <input type="checkbox" name="active" defaultChecked={values.active} />
          In use (untick to switch this party off; its history stays)
        </label>
      ) : null}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <button type="submit" className="btn-main" disabled={pending}>{pending ? 'Saving' : 'Save'}</button>
        <Link href={cancelHref} className="btn">Cancel</Link>
      </div>
    </form>
  )
}
