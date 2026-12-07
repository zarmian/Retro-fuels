'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { requireSession } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'

export type FormState = { error?: string }

const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim()

export async function saveBankEntry(_prev: FormState, f: FormData): Promise<FormState> {
  await requireSession()
  const supabase = await createClient()
  const payload = {
    id: text(f, 'id') || null,
    kind: text(f, 'kind'),
    entry_date: text(f, 'entry_date'),
    bank_account_id: text(f, 'bank_account_id'),
    to_bank_account_id: text(f, 'to_bank_account_id'),
    account_id: text(f, 'account_id'),
    amount: text(f, 'amount'),
    particulars: text(f, 'particulars'),
    instrument: text(f, 'instrument'),
  }
  const { data, error } = await supabase.rpc('save_bank_entry', { p: payload })
  if (error) return { error: error.message }
  revalidatePath('/bank')
  if (f.get('next') === 'another') redirect(`/bank/new?saved=${data}&account=${payload.bank_account_id}`)
  redirect(`/bank/entries/${data}?saved=1`)
}

export async function voidBankEntry(_prev: FormState, f: FormData): Promise<FormState> {
  await requireSession()
  const supabase = await createClient()
  const { error } = await supabase.rpc('void_bank_entry', { p_id: text(f, 'id'), p_reason: text(f, 'reason') })
  if (error) return { error: error.message }
  revalidatePath('/bank')
  redirect(`/bank/entries/${text(f, 'id')}`)
}

export async function matchUnclaimed(_prev: FormState, f: FormData): Promise<FormState> {
  await requireSession()
  const supabase = await createClient()
  const { error } = await supabase.rpc('match_unclaimed', { p_payment: text(f, 'payment_id'), p_customer: text(f, 'customer_id') })
  if (error) return { error: error.message }
  revalidatePath('/unclaimed')
  revalidatePath('/customers')
  redirect(`/unclaimed?matched=${text(f, 'payment_id')}`)
}
