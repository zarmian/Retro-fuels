'use server'

import { redirect } from 'next/navigation'
import { friendlyError } from '@/lib/format'
import { requireRole } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'

export type FormState = { error?: string }

export async function startRun(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole('owner')
  const name = String(formData.get('name') ?? '').trim()
  if (!name) return { error: 'Give the import a name, for example "Full history, December".' }
  const supabase = await createClient()
  const { data, error } = await supabase.from('import_runs').insert({ name }).select('id').single()
  if (error) return { error: friendlyError(error.message) }
  redirect(`/settings/import/${data.id}`)
}
