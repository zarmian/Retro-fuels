import 'server-only'
import { fetchAll } from './fetch-all'
import { createClient } from './supabase/server'

export type Option = { id: string; name: string; active: boolean }
export type PartyOption = Option & { isCustomer: boolean; isVendor: boolean; customerDays: number | null; vendorDays: number | null }

/** Pick-lists for the load and payment forms. Switched-off items are kept so old entries still show them. */
export async function getOptions() {
  const supabase = await createClient()
  const [parties, products, origins, destinations, tankers, banks, settings, categories] = await Promise.all([
    supabase.from('parties').select('id, name, active, is_customer, is_vendor, credit_days_as_customer, credit_days_as_vendor').order('name'),
    supabase.from('products').select('id, code, active').order('code'),
    supabase.from('origins').select('id, name, active').order('name'),
    supabase.from('destinations').select('id, name, active').order('name'),
    fetchAll<{ registration: string }>((a, b) => supabase.from('tankers').select('registration').eq('active', true).order('registration').range(a, b)),
    supabase.from('bank_accounts').select('id, code, bank, kind, active').order('code'),
    supabase.from('app_settings').select('key, value'),
    supabase.from('accounts').select('id, name, section, active').eq('system', false).order('section').order('name'),
  ])
  const allParties: PartyOption[] = (parties.data ?? []).map((p) => ({
    id: p.id, name: p.name, active: p.active, isCustomer: p.is_customer, isVendor: p.is_vendor,
    customerDays: p.credit_days_as_customer, vendorDays: p.credit_days_as_vendor,
  }))
  const warning = settings.data?.find((s) => s.key === 'rate_gain_warning_per_litre')?.value
  return {
    customers: allParties.filter((p) => p.isCustomer),
    vendors: allParties.filter((p) => p.isVendor),
    products: (products.data ?? []).map((p) => ({ id: p.id, name: p.code, active: p.active })),
    origins: (origins.data ?? []) as Option[],
    destinations: (destinations.data ?? []) as Option[],
    tankers: tankers.map((t) => t.registration),
    banks: (banks.data ?? []).map((b) => ({ id: b.id, name: b.code, bank: b.bank as string | null, kind: b.kind as string, active: b.active })),
    rateGainWarning: warning == null ? null : String(warning),
    categories: (categories.data ?? []).map((c) => ({ id: c.id, name: c.name, section: (c.section as string | null) ?? 'Other', active: c.active })),
  }
}
export type Options = Awaited<ReturnType<typeof getOptions>>
