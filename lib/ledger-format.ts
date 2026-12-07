import { formatQty, formatRate } from './money'

export type LedgerRow = {
  seq: number; entry_date: string; source_type: 'load' | 'payment'; source_id: string; debit: number; credit: number; balance: number
  tanker: string | null; product: string | null; origin: string | null; destination: string | null; other_party: string | null
  qty: number | null; rate: number | null; reporting_date: string | null; due_date: string | null
  bank: string | null; mode: string | null; reference: string | null; payment_kind: string | null
}

const join = (xs: (string | null | undefined)[]) => xs.filter(Boolean).join(' · ')

/** The Details text of a ledger row, as on the ledger screen and the statement. */
export function ledgerDetails(r: LedgerRow, side: 'customer' | 'vendor'): string {
  if (r.source_type === 'load') {
    return join([r.tanker, r.product, `${r.origin} to ${r.destination}`, r.other_party,
      `${formatQty(r.qty)} L at ${formatRate(r.rate)}`, r.reporting_date ? null : 'not reported'])
  }
  return join([side === 'customer' ? `To ${r.other_party}` : null, r.bank, r.mode, r.reference])
}
