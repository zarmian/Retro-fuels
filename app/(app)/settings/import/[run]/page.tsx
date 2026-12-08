import Link from 'next/link'
import { notFound } from 'next/navigation'
import { formatDate } from '@/lib/dates'
import { fetchAll } from '@/lib/fetch-all'
import { formatPlain } from '@/lib/format'
import { headingDifferences } from '@/lib/import/headings'
import { KIND_LABEL } from '@/lib/import/labels'
import { mergeNames } from '@/lib/import/names'
import type { SheetSummary } from '@/lib/import/sheets'
import { formatMoney } from '@/lib/money'
import { requireRole } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'
import { DeleteRun } from './DeleteRun'
import { Reader } from './Reader'

export const metadata = { title: 'Import · Retro Fuels' }

type Sheet = {
  id: string; file_name: string; sheet_name: string; position: number; kind: string; title: string | null
  headings: Record<string, string> | null; reason: string | null; summary: SheetSummary | null; row_count: number; done: boolean
}

export default async function RunPage({ params }: { params: Promise<{ run: string }> }) {
  await requireRole('owner')
  const { run: runId } = await params
  const supabase = await createClient()
  const { data: run } = await supabase.from('import_runs').select('id, name, created_at').eq('id', runId).maybeSingle()
  if (!run) notFound()
  const sheets = await fetchAll<Sheet>((from, to) => supabase.from('import_sheets')
    .select('id, file_name, sheet_name, position, kind, title, headings, reason, summary, row_count, done')
    .eq('run_id', runId).order('file_name').order('position').range(from, to))
  const differs = headingDifferences(sheets)
  const ledgers = sheets.filter((s) => s.kind.endsWith('_ledger') && s.summary)
  const names = mergeNames(ledgers.map((s) => ({ title: s.title ?? s.sheet_name, names: s.summary!.names })))
  const totalRows = sheets.reduce((n, s) => n + s.row_count, 0)
  const problemRows = sheets.reduce((n, s) => n + (s.summary?.problemRows ?? 0), 0)
  const open = sheets.filter((s) => !s.done)

  return (
    <>
      <section className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'baseline' }}>
          <h2 style={{ fontSize: 15 }}>{run.name}</h2>
          <span className="muted" style={{ fontSize: 13 }}>Started {formatDate(run.created_at)}</span>
          <Link href="/settings/import" className="muted" style={{ fontSize: 13, marginLeft: 'auto' }}>All imports</Link>
        </div>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          Sheets {formatPlain(sheets.length)}, rows {formatPlain(totalRows)}, rows to look at {formatPlain(problemRows)}.
          {open.length ? ` ${open.length} sheets not finished: choose the same files again to carry on.` : ''}
        </p>
        <Reader runId={runId} />
      </section>

      {sheets.length ? (
        <section className="panel table-wrap">
          <div className="panel-head"><h2>Sheets</h2></div>
          <table>
            <thead>
              <tr>
                <th>Sheet</th><th>Kind</th><th>Dates</th><th className="num">Rows</th><th className="num">Opening</th>
                <th className="num">Closing in Excel</th><th className="num">Closing recalculated</th><th className="num">Difference</th>
                <th className="num">To look at</th><th>Headings</th>
              </tr>
            </thead>
            <tbody>
              {sheets.map((s) => {
                const m = s.summary
                const diff = m?.difference && m.difference !== '0' ? m.difference : null
                return (
                  <tr key={s.id}>
                    <td>
                      <Link href={`/settings/import/${runId}/sheets/${s.id}`} style={{ fontWeight: 600 }}>{s.title ?? s.sheet_name}</Link>
                      <div className="muted" style={{ fontSize: 12 }}>{s.file_name} · {s.sheet_name}{s.done ? '' : ' · not finished'}</div>
                    </td>
                    <td>{KIND_LABEL[s.kind] ?? s.kind}{s.reason ? <div className="muted" style={{ fontSize: 12 }}>{s.reason}</div> : null}</td>
                    <td className="muted" style={{ whiteSpace: 'nowrap' }}>{m?.firstDate ? `${formatDate(m.firstDate)} to ${formatDate(m.lastDate)}` : ''}</td>
                    <td className="num">{formatPlain(s.row_count)}</td>
                    <td className="num">{formatMoney(m?.opening)}</td>
                    <td className="num">{formatMoney(m?.closingShown)}</td>
                    <td className="num">{m ? formatMoney(m.closingComputed) : ''}</td>
                    <td className="num">{diff ? <span className="pill pill-error">{formatMoney(diff)}</span> : m ? '0' : ''}</td>
                    <td className="num">{m?.problemRows ? <span className="pill pill-warning">{formatPlain(m.problemRows)}</span> : m ? '0' : ''}</td>
                    <td>{differs.has(s.id) ? <span className="pill pill-warning">Different</span> : s.headings ? 'Usual' : ''}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
      ) : null}

      {names.length ? (
        <section className="panel table-wrap">
          <div className="panel-head">
            <h2>Names</h2>
            <span className="muted" style={{ fontSize: 13 }}>{formatPlain(names.length)} different names in the ledgers. Approving and merging them comes next.</span>
          </div>
          <table>
            <thead><tr><th>Name</th><th>Spelt as</th><th>Used as</th><th className="num">Times</th><th>Sheets</th></tr></thead>
            <tbody>
              {names.map((n) => (
                <tr key={n.name}>
                  <td style={{ fontWeight: 600 }}>{n.name}</td>
                  <td className="muted">{n.spellings.length > 1 ? n.spellings.join(', ') : ''}</td>
                  <td>{Object.entries(n.roles).map(([r, c]) => `${r} ${formatPlain(c)}`).join(', ')}</td>
                  <td className="num">{formatPlain(n.total)}</td>
                  <td className="muted">{n.sheets.length > 3 ? `${n.sheets.length} sheets` : n.sheets.join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      <section className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 style={{ fontSize: 15 }}>Delete this import</h2>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>Removes it from the holding area. Your books are not touched.</p>
        <DeleteRun runId={runId} sheetIds={sheets.map((s) => s.id)} />
      </section>
    </>
  )
}
