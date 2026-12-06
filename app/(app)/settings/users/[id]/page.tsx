import { notFound } from 'next/navigation'
import { requireRole, type Role } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'
import { EditLoginForm } from './EditLoginForm'

export const metadata = { title: 'Edit login · Retro Fuels' }

type Row = { user_id: string; email: string; name: string | null; role: Role | null; active: boolean | null }

export default async function EditLoginPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole('owner')
  const { id } = await params
  const supabase = await createClient()
  const { data } = await supabase.rpc('list_users')
  const row = ((data ?? []) as Row[]).find((r) => r.user_id === id)
  if (!row) notFound()

  return (
    <section className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h2 style={{ fontSize: 15 }}>Edit login</h2>
      <EditLoginForm
        userId={row.user_id}
        email={row.email}
        name={row.name ?? ''}
        role={row.role}
        active={row.active ?? true}
        canSetPassword={Boolean(process.env.SUPABASE_SECRET_KEY)}
      />
    </section>
  )
}
