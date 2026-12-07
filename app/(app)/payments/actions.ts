'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { formatDate } from '@/lib/dates'
import { formatMoney } from '@/lib/money'
import { requireSession } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'

export type FormState = { error?: string; duplicates?: string[] }

const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim()

export async function savePayment(_prev: FormState, f: FormData): Promise<FormState> {
  await requireSession()
  const supabase = await createClient()
  const id = text(f, 'id') || null
  const reference = text(f, 'reference')

  // A repeated reference is a warning, not a block: the person can save anyway.
  if (reference && f.get('confirm') !== '1') {
    let q = supabase
      .from('payments')
      .select('payment_date, amount, reference, counter_bank, customer:parties!payments_customer_id_fkey(name), vendor:parties!payments_vendor_id_fkey(name), bank:bank_accounts(code)')
      .eq('status', 'posted')
      .ilike('reference', reference.replace(/[%_\\]/g, (c) => `\\${c}`))
      .limit(5)
    if (id) q = q.neq('id', id)
    const { data } = await q
    if (data && data.length) {
      return {
        duplicates: data.map((p) => {
          const r = p as unknown as { payment_date: string; amount: number; counter_bank: string | null; customer: { name: string } | null; vendor: { name: string } | null; bank: { code: string } | null }
          return [formatDate(r.payment_date), r.customer?.name ?? 'Retro', `to ${r.vendor?.name ?? 'Retro Fuels'}`, r.counter_bank ?? r.bank?.code, formatMoney(r.amount)]
            .filter(Boolean).join(', ')
        }),
      }
    }
  }

  const payload = {
    id,
    kind: text(f, 'kind'),
    payment_date: text(f, 'payment_date'),
    customer_id: text(f, 'customer_id'),
    vendor_id: text(f, 'vendor_id'),
    bank_account_id: text(f, 'bank_account_id'),
    counter_bank: text(f, 'counter_bank'),
    mode: text(f, 'mode'),
    reference,
    amount: text(f, 'amount'),
    description: text(f, 'description'),
  }
  const { data, error } = await supabase.rpc('save_payment', { p: payload })
  if (error) return { error: error.message }
  revalidatePath('/payments')
  revalidatePath('/customers')
  revalidatePath('/vendors')
  if (f.get('next') === 'another') redirect(`/payments/new?saved=${data}`)
  redirect(`/payments/${data}?saved=1`)
}

export async function voidPayment(_prev: FormState, f: FormData): Promise<FormState> {
  await requireSession()
  const supabase = await createClient()
  const { error } = await supabase.rpc('void_payment', { p_id: text(f, 'id'), p_reason: text(f, 'reason') })
  if (error) return { error: error.message }
  revalidatePath('/payments')
  redirect(`/payments/${text(f, 'id')}`)
}
