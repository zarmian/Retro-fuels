import ExcelJS from 'exceljs'
import { formatDate } from '@/lib/dates'
import { readParams, runReport, type Cell, type Column } from '@/lib/reports'
import { requireSession } from '@/lib/session'

const FORMATS: Partial<Record<NonNullable<Column['kind']>, string>> = {
  money: '#,##0.00', qty: '#,##0', rate: '0.00', int: '0',
}

function value(kind: Column['kind'], v: Cell): string | number | null {
  if (v === null || v === undefined || v === '') return null
  if (kind === 'money' || kind === 'qty' || kind === 'rate' || kind === 'int') return Number(v)
  if (kind === 'date') return formatDate(String(v))
  return String(v)
}

export async function GET(request: Request) {
  const session = await requireSession()
  if (session.role === 'entry') return new Response('Reports are for the Owner, Accounts and Viewer roles.', { status: 403 })
  const s = Object.fromEntries(new URL(request.url).searchParams)
  const { def, report } = await runReport(s.r ?? '', readParams(s))
  if (!report) return new Response(`${def.title} is not built yet.`, { status: 404 })

  const wb = new ExcelJS.Workbook()
  wb.creator = 'Retro Fuels'
  const ws = wb.addWorksheet(def.title.slice(0, 31))
  ws.addRow([report.title]).font = { bold: true, size: 14 }
  if (report.subtitle) ws.addRow([report.subtitle])
  ws.addRow([])
  const header = ws.addRow(report.columns.map((c) => c.label))
  header.font = { bold: true }
  for (const r of report.rows) {
    const row = ws.addRow(report.columns.map((c) => value(c.kind, r.cells[c.key] ?? null)))
    if (r.style === 'heading' || r.style === 'total') row.font = { bold: true }
    if (r.style === 'info') row.font = { italic: true }
  }
  if (report.totals && report.rows.length) {
    const t = ws.addRow(report.columns.map((c, i) => (i === 0 ? 'Total' : value(c.kind, report.totals![c.key] ?? null))))
    t.font = { bold: true }
  }
  for (const n of report.notes ?? []) ws.addRow([n]).font = { italic: true }
  report.columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1)
    col.width = Math.min(48, Math.max(12, c.label.length + 4, ...report.rows.map((r) => String(r.cells[c.key] ?? '').length + 2)))
    if (c.kind && FORMATS[c.kind]) col.numFmt = FORMATS[c.kind]!
  })
  const buffer = await wb.xlsx.writeBuffer()
  const name = `${report.title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-')}.xlsx`
  return new Response(buffer as ArrayBuffer, {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="${name}"`,
    },
  })
}
