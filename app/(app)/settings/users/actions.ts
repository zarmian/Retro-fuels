'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { ROLES, requireRole, type Role } from '@/lib/session'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'

export type FormState = { error?: string; ok?: string }

function readRole(value: FormDataEntryValue | null): Role | null {
  return ROLES.some((r) => r.value === value) ? (value as Role) : null
}

export async function addLogin(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole('owner')
  const name = String(formData.get('name') ?? '').trim()
  const email = String(formData.get('email') ?? '').trim()
  const password = String(formData.get('password') ?? '')
  const role = readRole(formData.get('role'))
  if (!name || !email || !password || !role) return { error: 'Fill in name, email, password and role.' }

  const admin = createAdminClient()
  if (!admin) return { error: 'Logins cannot be added here until the secret key is set up.' }

  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (error || !data.user) return { error: error?.message ?? 'The login could not be added.' }

  // The profile is written as the owner, so the audit log shows who gave the role.
  const supabase = await createClient()
  const { error: profileError } = await supabase
    .from('user_profiles')
    .insert({ user_id: data.user.id, name, role })
  if (profileError) {
    await admin.auth.admin.deleteUser(data.user.id)
    return { error: profileError.message }
  }
  revalidatePath('/settings/users')
  return { ok: `${name} can now sign in with ${email}.` }
}

export async function saveLogin(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole('owner')
  const userId = String(formData.get('user_id') ?? '')
  const name = String(formData.get('name') ?? '').trim()
  const role = readRole(formData.get('role'))
  const active = formData.get('active') === 'on'
  const password = String(formData.get('password') ?? '')
  if (!userId || !name || !role) return { error: 'Fill in name and role.' }

  const supabase = await createClient()
  const { data: existing, error: readError } = await supabase
    .from('user_profiles')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle()
  if (readError) return { error: readError.message }

  const { error } = existing
    ? await supabase.from('user_profiles').update({ name, role, active }).eq('user_id', userId)
    : await supabase.from('user_profiles').insert({ user_id: userId, name, role, active })
  if (error) return { error: error.message }

  if (password) {
    const admin = createAdminClient()
    if (!admin) return { error: 'Saved, but the password was not changed: the secret key is not set up.' }
    const { error: pwError } = await admin.auth.admin.updateUserById(userId, { password })
    if (pwError) return { error: `Saved, but the password was not changed: ${pwError.message}` }
  }

  revalidatePath('/settings/users')
  redirect('/settings/users')
}
