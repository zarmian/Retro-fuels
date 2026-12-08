'use client'

import { createBrowserClient } from '@supabase/ssr'
import { supabasePublishableKey, supabaseUrl } from './env'

/** Supabase client in the browser, acting as the signed-in user. Row Level Security applies. */
export function createClient() {
  return createBrowserClient(supabaseUrl(), supabasePublishableKey())
}
