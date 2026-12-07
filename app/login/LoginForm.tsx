'use client'

import { useForm } from '@/lib/use-form'
import { signIn, type SignInState } from './actions'

export function LoginForm() {
  const [state, onSubmit, pending] = useForm<SignInState>(signIn, {})
  return (
    <form onSubmit={onSubmit} className="form">
      {state.error ? <div role="alert" className="message message-error">{state.error}</div> : null}
      <div>
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" autoComplete="username" required defaultValue={state.email} />
      </div>
      <div>
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required />
      </div>
      <button type="submit" className="btn-main" disabled={pending}>{pending ? 'Signing in' : 'Sign in'}</button>
    </form>
  )
}
