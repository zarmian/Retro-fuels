import { redirect } from 'next/navigation'
import { getSession } from '@/lib/session'
import { signOut } from '../actions'

export const metadata = { title: 'No access · Retro Fuels' }

export default async function NoAccessPage() {
  if (await getSession()) redirect('/')
  return (
    <main className="center-page">
      <div className="panel center-card">
        <h1 style={{ fontSize: 18 }}>No access</h1>
        <p style={{ margin: 0 }}>
          Your login has no role, or it has been switched off. Ask the owner to give you a role.
        </p>
        <form action={signOut}>
          <button type="submit" className="btn">Sign out</button>
        </form>
      </div>
    </main>
  )
}
