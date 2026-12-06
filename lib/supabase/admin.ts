import 'server-only'
import { createClient } from '@supabase/supabase-js'
import { supabaseUrl } from './env'

/**
 * Supabase client with the secret key, used only for managing logins (Supabase Auth admin).
 * Returns null when the secret key is not configured. Never use it to read or write business tables.
 */
export function createAdminClient() {
  const key = process.env.SUPABASE_SECRET_KEY
  if (!key) return null
  return createClient(supabaseUrl(), key, { auth: { persistSession: false, autoRefreshToken: false } })
}
