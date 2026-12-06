'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { friendlyError } from '@/lib/format'
import { LISTS, RATE_KEYS } from '@/lib/lists'
import { requireRole } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'

export type FormState = { error?: string; ok?: string }

const DECIMAL = /^\d+(\.\d+)?$/

export async function addRateChange(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole('owner')
  const method = String(formData.get('method') ?? '') as 'customer' | 'vendor'
  const key = String(formData.get('key') ?? '')
  const base = String(formData.get('base') ?? '')
  const value = String(formData.get('value') ?? '').trim()
  const from = String(formData.get('effective_from') ?? '')
  if (!RATE_KEYS[method]?.some((k) => k.key === key)) return { error: 'Choose a setting.' }
  if ((key === 'port_expenses') !== (base === 'per_trip')) {
    return { error: 'Port expenses are per trip; the other settings are a percentage of freight or sales tax.' }
  }
  if (value !== '' && !DECIMAL.test(value)) return { error: 'Value must be a number, for example 2.5.' }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return { error: 'Choose the date the change starts.' }

  const supabase = await createClient()
  const row = { method, key, base, value: value === '' ? null : value, effective_from: from }
  // A second change for the same setting on the same date corrects the first.
  const { data: existing } = await supabase
    .from('rate_settings').select('id').eq('method', method).eq('key', key).eq('effective_from', from).maybeSingle()
  const { error } = existing
    ? await supabase.from('rate_settings').update(row).eq('id', existing.id)
    : await supabase.from('rate_settings').insert(row)
  if (error) return { error: friendlyError(error.message) }
  revalidatePath('/settings')
  return { ok: existing ? 'Change corrected.' : 'Change added.' }
}

export async function saveDefaults(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole('owner')
  const days = String(formData.get('default_credit_days') ?? '').trim()
  const warn = String(formData.get('rate_gain_warning_per_litre') ?? '').trim()
  if (!/^\d{1,4}$/.test(days)) return { error: 'Default credit days must be a whole number.' }
  if (warn !== '' && !DECIMAL.test(warn)) return { error: 'The warning level must be a number, or empty for not set.' }
  const supabase = await createClient()
  for (const [key, value] of [['default_credit_days', days], ['rate_gain_warning_per_litre', warn === '' ? null : warn]]) {
    const { error } = await supabase.from('app_settings').update({ value }).eq('key', key)
    if (error) return { error: friendlyError(error.message) }
  }
  revalidatePath('/settings')
  return { ok: 'Saved.' }
}

export async function saveListItem(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole('owner')
  const list = String(formData.get('list') ?? '')
  const config = LISTS[list]
  if (!config) return { error: 'Unknown list.' }
  const id = String(formData.get('id') ?? '') || null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the table is chosen at run time
  const row: Record<string, any> = {}
  for (const f of config.fields) {
    const v = String(formData.get(f.name) ?? '').trim()
    if (f.required && !v) return { error: `Enter ${f.label.toLowerCase()}.` }
    if (f.options && v && !f.options.some((o) => o.value === v)) return { error: `Choose ${f.label.toLowerCase()}.` }
    row[f.name] = v || null
  }
  if (id) row.active = formData.get('active') === 'on'

  const supabase = await createClient()
  const { error } = id
    ? await supabase.from(config.table).update(row).eq('id', id)
    : await supabase.from(config.table).insert(row)
  if (error) return { error: friendlyError(error.message) }
  revalidatePath(`/settings/lists/${list}`)
  revalidatePath('/settings')
  if (id) redirect(`/settings/lists/${list}`)
  return { ok: 'Added.' }
}
