import { formatDate } from '@/lib/dates'
import { compare, formatQty, round, toPlain, type Dec } from '@/lib/money'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** Litres loaded per day this month: one bar per day, the value above it, today's bar in the accent colour. */
export function LitresChart({ days, today }: { days: { day: number; litres: Dec }[]; today: string }) {
  const month = MONTHS[Number(today.slice(5, 7)) - 1]
  const max = days.reduce((m, d) => (compare(d.litres, m) > 0 ? d.litres : m), days[0]?.litres ?? { v: BigInt(0), s: 0 })
  const maxN = Number(toPlain(max)) || 0
  const busiest = days.find((d) => compare(d.litres, max) === 0 && maxN > 0)
  const thousands = (d: Dec) => `${toPlain(round({ v: d.v, s: d.s + 3 }, 0))}k`
  const label = `Bar chart of litres loaded each day from 1 to ${days.length} ${month}. ` +
    (busiest ? `Highest ${formatQty(toPlain(max))} on ${busiest.day} ${month}. ` : 'No loads yet. ') +
    `${formatQty(toPlain(days[days.length - 1]?.litres ?? { v: BigInt(0), s: 0 }))} so far today.`
  return (
    <section className="panel panel-pad" style={{ flex: '7 1 520px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 8 }}>
        <h2 style={{ fontSize: 15, marginRight: 'auto' }}>Litres loaded per day</h2>
        <span className="muted" style={{ fontSize: 13 }}>1 to {days.length} {month} · thousand litres</span>
      </div>
      <div role="img" aria-label={label} style={{ display: 'flex', alignItems: 'flex-end', gap: days.length > 20 ? 4 : 10, height: 284, paddingTop: 8, borderBottom: '1px solid var(--border)' }}>
        {days.map((d) => {
          const n = Number(toPlain(d.litres))
          const h = maxN ? Math.max(2, Math.round((n / maxN) * 220)) : 2
          const isToday = d.day === days.length
          return (
            <div key={d.day} style={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', gap: 6 }}>
              <span className="mono" style={{ fontSize: days.length > 20 ? 10 : 12, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>{thousands(d.litres)}</span>
              <div style={{ width: '100%', maxWidth: 44, height: h, borderRadius: '6px 6px 2px 2px', background: isToday ? 'var(--accent)' : 'var(--chart)' }} />
              <span style={{ fontSize: 12, color: 'var(--muted)' }}>{d.day}</span>
            </div>
          )
        })}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 24px', color: 'var(--muted)', fontSize: 13 }}>
        <span><span aria-hidden="true" style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: 'var(--chart)', marginRight: 6 }} />Earlier days</span>
        <span><span aria-hidden="true" style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: 'var(--accent)', marginRight: 6 }} />Today, {formatDate(today)}</span>
        <span style={{ marginLeft: 'auto' }}>{busiest ? `Busiest day: ${busiest.day} ${month}, ${formatQty(toPlain(max))} L` : 'No loads this month yet'}</span>
      </div>
    </section>
  )
}
