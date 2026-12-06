'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { friendlyError, parseTags } from '@/lib/format'
import { requireRole } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'

export type FormState = { error?: string }

function days(value: FormDataEntryValue | null): number | null | 'bad' {
  const s = String(value ?? '').trim()
  if (s === '') return null
  return /^\d{1,4}$/.test(s) ? Number(s) : 'bad'
}

export async function saveParty(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole('owner', 'accounts')
  const id = String(formData.get('id') ?? '') || null
  const name = String(formData.get('name') ?? '').trim()
  const isCustomer = formData.get('is_customer') === 'on'
  const isVendor = formData.get('is_vendor') === 'on'
  const customerDays = days(formData.get('credit_days_as_customer'))
  const vendorDays = days(formData.get('credit_days_as_vendor'))
  if (!name) return { error: 'Enter a name.' }
  if (!isCustomer && !isVendor) return { error: 'Tick Customer, Vendor, or both.' }
  if (customerDays === 'bad' || vendorDays === 'bad') return { error: 'Credit days must be a whole number.' }

  const row = {
    name,
    short_name: String(formData.get('short_name') ?? '').trim() || null,
    is_customer: isCustomer,
    is_vendor: isVendor,
    credit_days_as_customer: isCustomer ? customerDays : null,
    credit_days_as_vendor: isVendor ? vendorDays : null,
    parent_party_id: String(formData.get('parent_party_id') ?? '') || null,
    tags: parseTags(String(formData.get('tags') ?? '')),
    notes: String(formData.get('notes') ?? '').trim() || null,
    ...(id ? { active: formData.get('active') === 'on' } : {}),
  }

  const supabase = await createClient()
  const result = id
    ? await supabase.from('parties').update(row).eq('id', id).select('id').single()
    : await supabase.from('parties').insert(row).select('id').single()
  if (result.error) {
    return { error: /duplicate key/.test(result.error.message) ? 'A party with this name already exists.' : friendlyError(result.error.message) }
  }
  revalidatePath('/customers')
  revalidatePath('/vendors')
  redirect(`/parties/${result.data.id}?saved=1`)
}

export async function addAlias(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole('owner', 'accounts')
  const partyId = String(formData.get('party_id') ?? '')
  const alias = String(formData.get('alias') ?? '').trim()
  if (!alias) return { error: 'Type the other spelling.' }
  const supabase = await createClient()
  const { error } = await supabase.from('party_aliases').insert({ party_id: partyId, alias })
  if (error) {
    return { error: /duplicate key/.test(error.message) ? 'That spelling is already used for a party.' : friendlyError(error.message) }
  }
  revalidatePath(`/parties/${partyId}`)
  return {}
}

export async function removeAlias(formData: FormData) {
  await requireRole('owner', 'accounts')
  const id = String(formData.get('id') ?? '')
  const partyId = String(formData.get('party_id') ?? '')
  const supabase = await createClient()
  await supabase.from('party_aliases').delete().eq('id', id)
  revalidatePath(`/parties/${partyId}`)
}
