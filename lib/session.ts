import 'server-only'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import type { Role } from './roles'
import { createClient } from './supabase/server'

export { ROLES, roleLabel, type Role } from './roles'

export type Session = { userId: string; email: string; name: string; role: Role }

/** The signed-in user with an active role, or null. Cached for one request. */
export const getSession = cache(async (): Promise<Session | null> => {
  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  const user = data.user
  if (!user) return null
  const { data: profile } = await supabase
    .from('user_profiles')
    .select('name, role, active')
    .eq('user_id', user.id)
    .maybeSingle()
  if (!profile || !profile.active) return null
  return { userId: user.id, email: user.email ?? '', name: profile.name, role: profile.role as Role }
})

/** For pages and actions: the signed-in user, or a redirect to sign in / no access. */
export async function requireSession(): Promise<Session> {
  const session = await getSession()
  if (session) return session
  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  redirect(data.user ? '/no-access' : '/login')
}

export async function requireRole(...roles: Role[]): Promise<Session> {
  const session = await requireSession()
  if (!roles.includes(session.role)) redirect('/')
  return session
}
