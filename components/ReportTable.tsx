import { formatDate } from '@/lib/dates'
import { formatMoney, formatQty, formatRate } from '@/lib/money'
import type { Cell, Column, Report } from '@/lib/reports'

export function show(kind: Column['kind'], v: Cell): string {
  if (v === null || v === undefined || v === '') return ''
  switch (kind) {
    case 'money': return formatMoney(v)
    case 'qty': return formatQty(v)
    case 'rate': return formatRate(v)
    case 'date': return formatDate(String(v))
    default: return String(v)
  }
}
const isNum = (k: Column['kind']) => k === 'money' || k === 'qty' || k === 'rate' || k === 'int'

export function ReportTable({ report }: { report: Report }) {
  const { columns, rows, totals } = report
  return (
    <div className="table-wrap">
      <table className="report-table">
        <thead>
          <tr>{columns.map((c) => <th key={c.key} className={isNum(c.kind) ? 'num' : undefined}>{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={r.style ? `row-${r.style}` : undefined}>
              {columns.map((c) => (
                <td key={c.key} className={isNum(c.kind) ? 'num' : undefined} style={c.kind === 'date' ? { whiteSpace: 'nowrap' } : undefined}>
                  {show(c.kind, r.cells[c.key] ?? null)}
                </td>
              ))}
            </tr>
          ))}
          {rows.length === 0 ? <tr><td colSpan={columns.length} className="muted">Nothing to show for these settings.</td></tr> : null}
        </tbody>
        {totals && rows.length ? (
          <tfoot>
            <tr className="row-total">
              {columns.map((c, i) => (
                <td key={c.key} className={isNum(c.kind) ? 'num' : undefined}>{i === 0 ? 'Total' : show(c.kind, totals[c.key] ?? null)}</td>
              ))}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  )
}
