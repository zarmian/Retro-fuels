import Link from 'next/link'
import { formatDate } from '@/lib/dates'
import { formatPlain } from '@/lib/format'
import { RATE_BASES, RATE_KEYS } from '@/lib/lists'
import { requireRole } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'
import { AddRateChange, DefaultsForm } from './SettingsForms'

export const metadata = { title: 'Settings · Retro Fuels' }

type Rate = { id: string; method: 'customer' | 'vendor'; key: string; base: string; value: number | null; effective_from: string | null; note: string | null }

function dayBefore(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

function applies(start: string | null, nextStart: string | null): string {
  if (!start && !nextStart) return 'All dates'
  if (!start) return `Until ${formatDate(dayBefore(nextStart!))}`
  if (!nextStart) return `From ${formatDate(start)}`
  return `${formatDate(start)} to ${formatDate(dayBefore(nextStart))}`
}

function RateTable({ method, rates }: { method: 'customer' | 'vendor'; rates: Rate[] }) {
  const keys = RATE_KEYS[method]
  const rows = keys.flatMap((k) => {
    const group = rates
      .filter((r) => r.method === method && r.key === k.key)
      .sort((a, b) => (a.effective_from ?? '').localeCompare(b.effective_from ?? ''))
    return group.map((r, i) => ({ ...r, label: k.label, applies: applies(r.effective_from, group[i + 1]?.effective_from ?? null) }))
  })
  const title = method === 'customer' ? 'Freight, customer ledger method' : 'Freight, vendor ledger method'
  const sub = method === 'customer' ? 'Each change keeps its start date' : 'Kept separate from the customer method'
  return (
    <section className="panel table-wrap">
      <details>
        <summary className="panel-head">
          <h2>{title}</h2>
          <span className="muted" style={{ fontSize: 13 }}>{sub}</span>
          <span className="btn btn-small">Add a change</span>
        </summary>
        <AddRateChange method={method} />
      </details>
      <table>
        <thead><tr><th>Setting</th><th>Calculated on</th><th className="num">Value</th><th>Applies</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td style={{ fontWeight: 600 }}>{r.label}</td>
              <td style={{ color: 'var(--text-2)' }}>{RATE_BASES.find((b) => b.value === r.base)?.label}</td>
              <td className="num">
                {r.value == null ? <span className="muted">Not set</span> : r.key === 'port_expenses' ? formatPlain(r.value) : `${formatPlain(r.value)}%`}
              </td>
              <td className="muted">
                {r.applies}
                {r.note ? <div style={{ fontSize: 12 }}>{r.note}</div> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

export default async function RatesAndListsPage() {
  await requireRole('owner')
  const supabase = await createClient()
  const [rates, settings, tankers, products, origins, destinations, banks, parties] = await Promise.all([
    supabase.from('rate_settings').select('id, method, key, base, value, effective_from, note'),
    supabase.from('app_settings').select('key, value'),
    supabase.from('tankers').select('id', { count: 'exact', head: true }).eq('active', true),
    supabase.from('products').select('code').eq('active', true).order('code'),
    supabase.from('origins').select('name').eq('active', true).order('name'),
    supabase.from('destinations').select('name').eq('active', true).order('name'),
    supabase.from('bank_accounts').select('kind').eq('active', true),
    supabase.from('parties').select('tags').eq('is_customer', true).eq('active', true),
  ])
  const categories = await supabase.from('accounts').select('id', { count: 'exact', head: true }).eq('system', false).eq('active', true)
  const setting = (k: string) => {
    const v = settings.data?.find((s) => s.key === k)?.value
    return v == null ? '' : String(v)
  }
  const tagCounts = new Map<string, number>()
  for (const p of parties.data ?? []) for (const t of p.tags as string[]) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1)
  const bankCount = (banks.data ?? []).filter((b) => b.kind === 'bank').length
  const cashCount = (banks.data ?? []).filter((b) => b.kind === 'cash').length

  const cards = [
    { href: 'tankers', title: 'Tankers', text: `${tankers.count ?? 0} in use` },
    { href: 'products', title: 'Products', text: (products.data ?? []).map((p) => p.code).join(', ') || 'None' },
    { href: 'origins', title: 'Origins', text: (origins.data ?? []).map((p) => p.name).join(', ') || 'None' },
    { href: 'destinations', title: 'Destinations', text: (destinations.data ?? []).map((p) => p.name).join(', ') || 'None' },
    { href: 'bank-accounts', title: 'Bank accounts', text: `${bankCount} accounts${cashCount ? ' and cash in hand' : ''}` },
    { href: 'categories', title: 'Categories', text: `${categories.count ?? 0} for bank and cash entries: salary, loans, pumps and more` },
  ]

  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }}>
        <div style={{ flex: '1 1 480px', minWidth: 0 }}>
          <RateTable method="customer" rates={(rates.data ?? []) as Rate[]} />
        </div>
        <div style={{ flex: '1 1 480px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 20 }}>
          <RateTable method="vendor" rates={(rates.data ?? []) as Rate[]} />
          <section className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 style={{ fontSize: 15 }}>Defaults</h2>
            <DefaultsForm creditDays={setting('default_credit_days')} warning={setting('rate_gain_warning_per_litre')} />
          </section>
        </div>
      </div>
      <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 style={{ fontSize: 15 }}>Lists</h2>
        <div className="cards">
          {cards.map((c) => (
            <div key={c.href} className="panel card">
              <div className="card-title">{c.title}</div>
              <div className="muted" style={{ fontSize: 13 }}>{c.text}</div>
              <Link href={`/settings/lists/${c.href}`} style={{ marginTop: 4, fontWeight: 600, textDecoration: 'none' }}>Manage</Link>
            </div>
          ))}
          <div className="panel card">
            <div className="card-title">Customer tags</div>
            <div className="muted" style={{ fontSize: 13 }}>
              {tagCounts.size === 0 ? 'None yet. Tags are typed on each customer.' : null}
              {[...tagCounts.entries()].sort().map(([t, n]) => (
                <Link key={t} href={`/customers?tag=${encodeURIComponent(t)}`} className="tag" style={{ textDecoration: 'none' }}>{t} ({n})</Link>
              ))}
            </div>
          </div>
        </div>
      </section>
    </>
  )
}
