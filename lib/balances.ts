import 'server-only'
import { createClient } from './supabase/server'

export type PartyBalance = {
  party_id: string; net_receivable: number; net_payable: number; overdue: number; due_next_7_days: number
  last_paid_by: string | null; last_paid_to: string | null
}

export async function getBalances() {
  const supabase = await createClient()
  const [parties, banks] = await Promise.all([
    supabase.from('party_balances').select('*'),
    supabase.from('bank_balances').select('bank_account_id, balance'),
  ])
  const error = parties.error?.message ?? banks.error?.message
  if (error) throw new Error(`Balances could not be loaded: ${error}`)
  return {
    parties: new Map(((parties.data ?? []) as PartyBalance[]).map((b) => [b.party_id, b])),
    banks: new Map((banks.data ?? []).map((b) => [b.bank_account_id as string, String(b.balance)])),
  }
}
