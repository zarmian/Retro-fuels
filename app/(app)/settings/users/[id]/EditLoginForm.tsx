'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import type { Role } from '@/lib/roles'
import { saveLogin, type FormState } from '../actions'
import { RoleChoice } from '../RoleChoice'

type Props = { userId: string; email: string; name: string; role: Role | null; active: boolean; canSetPassword: boolean }

export function EditLoginForm({ userId, email, name, role, active, canSetPassword }: Props) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveLogin, {})
  return (
    <form action={action} className="form">
      {state.error ? <div role="alert" className="message message-error">{state.error}</div> : null}
      <input type="hidden" name="user_id" value={userId} />
      <div className="form-row">
        <div className="field">
          <label htmlFor="name">Name</label>
          <input id="name" name="name" required defaultValue={name} />
        </div>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" value={email} readOnly style={{ background: 'var(--muted-surface)' }} />
        </div>
        {canSetPassword ? (
          <div className="field">
            <label htmlFor="password">New password</label>
            <input id="password" name="password" type="text" autoComplete="new-password" placeholder="Leave empty to keep" />
          </div>
        ) : null}
      </div>
      <RoleChoice value={role} />
      <label className="check">
        <input type="checkbox" name="active" defaultChecked={active} />
        Can sign in (untick to switch this login off)
      </label>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <button type="submit" className="btn-main" disabled={pending}>{pending ? 'Saving' : 'Save'}</button>
        <Link href="/settings/users" className="btn">Cancel</Link>
      </div>
    </form>
  )
}
