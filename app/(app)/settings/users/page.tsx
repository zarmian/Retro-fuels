import Link from 'next/link'
import { formatDate } from '@/lib/dates'
import { requireRole, roleLabel, type Role } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'
import { AddLoginForm } from './AddLoginForm'

export const metadata = { title: 'Users and roles · Retro Fuels' }

type Row = {
  user_id: string
  email: string
  name: string | null
  role: Role | null
  active: boolean | null
  last_sign_in_at: string | null
}

export default async function UsersPage() {
  await requireRole('owner')
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('list_users')
  const rows = (data ?? []) as Row[]
  const canAdd = Boolean(process.env.SUPABASE_SECRET_KEY)

  return (
    <>
      <section className="panel table-wrap">
        <div className="panel-head">
          <h2>Logins</h2>
          <span className="muted" style={{ fontSize: 13 }}>{rows.length} in all</span>
        </div>
        {error ? <div className="message message-error" style={{ margin: '0 18px 16px' }}>{error.message}</div> : null}
        <table>
          <thead>
            <tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Last sign-in</th><th><span className="muted">Change</span></th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.user_id}>
                <td style={{ fontWeight: 600 }}>{r.name ?? <span className="muted">Not named</span>}</td>
                <td>{r.email}</td>
                <td>{r.role ? roleLabel(r.role) : <span className="pill pill-warning">No role</span>}</td>
                <td>
                  {r.role == null ? <span className="pill pill-warning">Cannot sign in</span>
                    : r.active ? <span className="pill pill-ok">Active</span>
                    : <span className="pill">Switched off</span>}
                </td>
                <td className="muted">{r.last_sign_in_at ? formatDate(r.last_sign_in_at) : 'Never'}</td>
                <td><Link href={`/settings/users/${r.user_id}`} className="btn btn-small">Edit</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h2 style={{ fontSize: 15 }}>Add a login</h2>
        {canAdd ? (
          <AddLoginForm />
        ) : (
          <div className="message message-warning">
            Adding logins here needs the Supabase secret key in Vercel (SUPABASE_SECRET_KEY). Until then, add the
            login in Supabase (Authentication, Users, Add user); it then appears above with no role, and you give it a
            role with Edit.
          </div>
        )}
      </section>
    </>
  )
}
