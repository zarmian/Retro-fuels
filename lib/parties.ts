import 'server-only'
import { createClient } from './supabase/server'

export type Party = {
  id: string
  name: string
  short_name: string | null
  is_customer: boolean
  is_vendor: boolean
  parent_party_id: string | null
  credit_days_as_customer: number | null
  credit_days_as_vendor: number | null
  tags: string[]
  active: boolean
  notes: string | null
}

export type PartyWithAliases = Party & { aliases: { id: string; alias: string }[] }

const COLUMNS =
  'id, name, short_name, is_customer, is_vendor, parent_party_id, credit_days_as_customer, credit_days_as_vendor, tags, active, notes'

export async function listParties(): Promise<PartyWithAliases[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('parties')
    .select(`${COLUMNS}, aliases:party_aliases(id, alias)`)
    .order('name')
  if (error) throw new Error(error.message)
  return (data ?? []) as PartyWithAliases[]
}

export async function getParty(id: string): Promise<PartyWithAliases | null> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('parties')
    .select(`${COLUMNS}, aliases:party_aliases(id, alias)`)
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data as PartyWithAliases | null
}

export async function defaultCreditDays(): Promise<string> {
  const supabase = await createClient()
  const { data } = await supabase.from('app_settings').select('value').eq('key', 'default_credit_days').maybeSingle()
  return data?.value == null ? '' : String(data.value)
}
