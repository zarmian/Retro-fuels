import 'server-only'
import { getBalances } from '@/lib/balances'
import { getOptions } from '@/lib/options'
import { createClient } from '@/lib/supabase/server'
import type { Recent } from './PaymentForm'

export type PaymentRow = {
  id: string; payment_date: string; kind: string; amount: number; reference: string | null; mode: string | null
  matched_at: string | null
  counter_bank: string | null; status: string; void_reason: string | null; description: string | null
  customer_id: string | null; vendor_id: string | null; bank_account_id: string | null
  customer: { name: string } | null; vendor: { name: string } | null; bank: { code: string } | null
}
export const PAYMENT_COLUMNS = `id, payment_date, kind, amount, reference, mode, counter_bank, status, void_reason, description, matched_at,
  customer_id, vendor_id, bank_account_id,
  customer:parties!payments_customer_id_fkey(name), vendor:parties!payments_vendor_id_fkey(name), bank:bank_accounts(code)`

export const payer = (p: PaymentRow) => (p.kind === 'unclaimed' ? 'Not known yet (un-claimed)' : p.customer?.name ?? 'Retro')
export const payee = (p: PaymentRow) => p.vendor?.name ?? `Retro Fuels ${p.bank?.code ?? ''}`.trim()
export const bankOf = (p: PaymentRow) => p.counter_bank ?? p.bank?.code ?? ''

export async function paymentFormData() {
  const supabase = await createClient()
  const [options, balances, recent] = await Promise.all([
    getOptions(),
    getBalances(),
    supabase.from('payments').select(PAYMENT_COLUMNS).eq('status', 'posted')
      .order('payment_date', { ascending: false }).order('created_at', { ascending: false }).limit(300),
  ])
  const rows = (recent.data ?? []) as unknown as PaymentRow[]
  const counterBanks = [...new Set([
    ...options.banks.map((b) => b.bank).filter((b): b is string => Boolean(b)),
    ...rows.map((r) => r.counter_bank).filter((b): b is string => Boolean(b)),
  ])].sort()
  const toRecord = (m: Map<string, string>) => Object.fromEntries(m)
  return {
    options,
    counterBanks,
    balances: {
      receivable: toRecord(new Map([...balances.parties].map(([k, b]) => [k, String(b.net_receivable)]))),
      payable: toRecord(new Map([...balances.parties].map(([k, b]) => [k, String(b.net_payable)]))),
      bank: toRecord(balances.banks),
    },
    recent: rows.map<Recent>((r) => ({
      payer: payer(r), date: r.payment_date, to: payee(r), bank: bankOf(r), mode: r.mode ?? '', reference: r.reference ?? '', amount: String(r.amount),
    })),
  }
}
