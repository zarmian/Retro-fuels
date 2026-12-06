function need(name: string, value: string | undefined): string {
  if (!value) throw new Error(`${name} is not set. See .env.example.`)
  return value
}

// Written out in full so Next.js can put the public values into the browser bundle.
export const supabaseUrl = () => need('NEXT_PUBLIC_SUPABASE_URL', process.env.NEXT_PUBLIC_SUPABASE_URL)
export const supabasePublishableKey = () =>
  need('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)
