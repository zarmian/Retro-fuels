'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { parseAdjustments } from '@/lib/money'
import { requireSession } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'

export type FormState = { error?: string }

const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim()

export async function saveLoad(_prev: FormState, f: FormData): Promise<FormState> {
  await requireSession()
  const purchaseAdj = parseAdjustments(text(f, 'purchase_adjustments'))
  const sellAdj = parseAdjustments(text(f, 'sell_adjustments'))
  if (!purchaseAdj || !sellAdj) return { error: 'Type each adjustment with its sign, for example -3 -10.2 or -1 +7.45.' }
  const payload = {
    id: text(f, 'id') || null,
    loading_date: text(f, 'loading_date'),
    reporting_date: text(f, 'reporting_date'),
    tanker: text(f, 'tanker'),
    product_id: text(f, 'product_id'),
    origin_id: text(f, 'origin_id'),
    destination_id: text(f, 'destination_id'),
    vendor_id: text(f, 'vendor_id'),
    loading_qty: text(f, 'loading_qty'),
    purchase_base: text(f, 'purchase_base'),
    purchase_adjustments: purchaseAdj,
    customer_id: text(f, 'customer_id'),
    delivered_qty: text(f, 'delivered_qty'),
    sell_base: text(f, 'sell_base'),
    sell_adjustments: sellAdj,
    notes: text(f, 'notes'),
  }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('save_load', { p: payload })
  if (error) return { error: error.message }
  revalidatePath('/loads')
  revalidatePath('/customers')
  revalidatePath('/vendors')
  if (f.get('next') === 'another') redirect(`/loads/new?saved=${data}`)
  redirect(`/loads/${data}?saved=1`)
}

export async function voidLoad(_prev: FormState, f: FormData): Promise<FormState> {
  await requireSession()
  const supabase = await createClient()
  const { error } = await supabase.rpc('void_load', { p_id: text(f, 'id'), p_reason: text(f, 'reason') })
  if (error) return { error: error.message }
  revalidatePath('/loads')
  redirect(`/loads/${text(f, 'id')}`)
}
