import Link from 'next/link'
import { notFound } from 'next/navigation'
import { formatDate } from '@/lib/dates'
import { fetchAll } from '@/lib/fetch-all'
import { formatPlain } from '@/lib/format'
import { headingDifferences } from '@/lib/import/headings'
import { KIND_LABEL, ROW_LABEL } from '@/lib/import/labels'
import type { SheetSummary } from '@/lib/import/sheets'
import { formatMoney, formatQty } from '@/lib/money'
import { requireRole } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'

export const metadata = { title: 'Import · Retro Fuels' }

const PAGE = 200
type Data = Record<string, unknown>
type Row = { row_no: number; kind: string; data: Data; problems: string[] }

const s = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v))
const rate = (base: unknown, adj: unknown) => s(base) ? [s(base), ...((adj as string[]) ?? []).map((a) => (a.startsWith('-') ? a : `+${a}`))].join(' ') : null

/** The row in a line, the way it reads in Excel. */
function describe(kind: string, d: Data): string {
  const date = (v: unknown) => (s(v) ? formatDate(String(v)) : null)
  const parts = kind === 'bank_entry' || (kind === 'opening' && 'particulars' in d)
    ? [date(d.date), s(d.particulars), s(d.instrument), s(d.bank), d.money_in ? `in ${formatMoney(String(d.money_in))}` : null,
        d.money_out ? `out ${formatMoney(String(d.money_out))}` : null]
    : [
        date(d.loading_date), s(d.tanker), s(d.supplier), s(d.customer), d.loading_qty ? `${formatQty(String(d.loading_qty))} L` : null,
        rate(d.purchase_base, d.purchase_adjustments) ? `buy ${rate(d.purchase_base, d.purchase_adjustments)}` : null,
        rate(d.sell_base, d.sell_adjustments) ? `sell ${rate(d.sell_base, d.sell_adjustments)}` : null,
        s(d.depositor), s(d.bank), s(d.reference) ? `ref ${d.reference}` : null,
        d.amount ? formatMoney(String(d.amount)) : null, date(d.date), s(d.note),
        kind === 'opening' && d.balance ? `balance ${formatMoney(String(d.balance))}` : null,
      ]
  return parts.filter(Boolean).join(' · ')
}

export default async function SheetPage({ params, searchParams }: {
  params: Promise<{ run: string; sheet: string }>; searchParams: Promise<{ all?: string; page?: string }>
}) {
  await requireRole('owner')
  const { run: runId, sheet: sheetId } = await params
  const q = await searchParams
  const all = q.all === '1'
  const page = Math.max(1, Number(q.page) || 1)
  const supabase = await createClient()
  const { data: sheet } = await supabase.from('import_sheets')
    .select('id, run_id, file_name, sheet_name, kind, title, header_row, headings, reason, summary, row_count, done')
    .eq('id', sheetId).eq('run_id', runId).maybeSingle()
  if (!sheet) notFound()
  const m = sheet.summary as SheetSummary | null
  const others = await fetchAll<{ id: string; kind: string; headings: Record<string, string> | null }>((from, to) =>
    supabase.from('import_sheets').select('id, kind, headings').eq('run_id', runId).order('id').range(from, to))
  const diff = headingDifferences(others).get(sheetId)

  let rowsQuery = supabase.from('import_rows').select('row_no, kind, data, problems', { count: 'exact' }).eq('sheet_id', sheetId)
  if (!all) rowsQuery = rowsQuery.neq('problems', '{}')
  const { data: rows, count } = await rowsQuery.order('row_no').range((page - 1) * PAGE, page * PAGE - 1)
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE))
  const link = (p: number, a = all) => `/settings/import/${runId}/sheets/${sheetId}?${a ? 'all=1&' : ''}page=${p}`

  return (
    <>
      <section className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'baseline' }}>
          <h2 style={{ fontSize: 15 }}>{sheet.title ?? sheet.sheet_name}</h2>
          <span className="muted" style={{ fontSize: 13 }}>{KIND_LABEL[sheet.kind]} · {sheet.file_name} · sheet {sheet.sheet_name}{sheet.header_row ? ` · headings on row ${sheet.header_row}` : ''}</span>
          <Link href={`/settings/import/${runId}`} className="muted" style={{ fontSize: 13, marginLeft: 'auto' }}>Back to the import</Link>
        </div>
        {sheet.reason ? <div className="message message-warning">{sheet.reason}</div> : null}
        {!sheet.done ? <div className="message message-warning">Not finished: choose this file again on the import page to carry on.</div> : null}
        {m ? (
          <p style={{ margin: 0, fontSize: 14 }}>
            {Object.keys(ROW_LABEL).filter((k) => m.counts[k as keyof typeof m.counts]).map((k) => `${ROW_LABEL[k]} ${formatPlain(m.counts[k as keyof typeof m.counts]!)}`).join(', ')}.
            {m.opening ? ` Opening ${formatMoney(m.opening)}.` : ''}
            {' '}Closing in Excel {formatMoney(m.closingShown) || 'none'}, recalculated {formatMoney(m.closingComputed)}
            {m.difference && m.difference !== '0' ? <>, <strong>difference {formatMoney(m.difference)}</strong></> : ', the same'}.
          </p>
        ) : null}
        {diff ? (
          <div className="message message-warning">
            Headings differ from the usual {KIND_LABEL[sheet.kind]?.toLowerCase()}.
            {diff.missing.length ? ` Missing: ${diff.missing.join(', ')}.` : ''}
            {diff.extra.length ? ` Extra: ${diff.extra.join(', ')}.` : ''}
            {diff.moved.length ? ` In another column: ${diff.moved.join(', ')}.` : ''}
          </div>
        ) : null}
      </section>

      {m && (m.above.length || m.footer.length || m.tallies.length) ? (
        <section className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
          {m.above.length ? <><h2 style={{ fontSize: 15 }}>Above the headings</h2>{m.above.map((l) => <div key={l.row}><span className="muted">Row {l.row}:</span> {l.text}</div>)}</> : null}
          {m.footer.length ? <><h2 style={{ fontSize: 15 }}>Totals and lines below (not imported, kept for reference)</h2>{m.footer.map((l) => <div key={l.row}><span className="muted">Row {l.row}:</span> {l.text}</div>)}</> : null}
          {m.tallies.length ? <><h2 style={{ fontSize: 15 }}>Tally notes</h2>{m.tallies.map((l) => <div key={l.row}><span className="muted">Row {l.row}:</span> {l.text}</div>)}</> : null}
        </section>
      ) : null}

      <section className="panel table-wrap">
        <div className="panel-head">
          <h2>{all ? 'All rows' : 'Rows to look at'}</h2>
          <span className="muted" style={{ fontSize: 13 }}>{formatPlain(count ?? 0)}</span>
          <Link href={link(1, !all)} style={{ fontSize: 13, marginLeft: 'auto' }}>{all ? 'Show only rows to look at' : 'Show all rows'}</Link>
        </div>
        {rows?.length ? (
          <table>
            <thead><tr><th className="num">Row</th><th>Kind</th><th>In Excel</th><th className="num">Balance in Excel</th><th>To look at</th></tr></thead>
            <tbody>
              {(rows as Row[]).map((r) => (
                <tr key={r.row_no}>
                  <td className="num">{r.row_no}</td>
                  <td>{ROW_LABEL[r.kind] ?? r.kind}</td>
                  <td style={{ fontSize: 13 }}>{describe(r.kind, r.data)}</td>
                  <td className="num">{formatMoney(s(r.data.shown_balance))}</td>
                  <td style={{ fontSize: 13 }}>{r.problems.join(' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="muted" style={{ margin: '0 18px 16px' }}>{all ? 'No rows.' : 'Nothing to look at on this sheet.'}</p>}
        {pages > 1 ? (
          <div style={{ display: 'flex', gap: 12, padding: '12px 18px', fontSize: 13 }}>
            {page > 1 ? <Link href={link(page - 1)}>Previous</Link> : null}
            <span className="muted">Page {page} of {pages}</span>
            {page < pages ? <Link href={link(page + 1)}>Next</Link> : null}
          </div>
        ) : null}
      </section>
    </>
  )
}
