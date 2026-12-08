import Link from 'next/link'
import { formatDate } from '@/lib/dates'
import { fetchAll } from '@/lib/fetch-all'
import { formatPlain } from '@/lib/format'
import { requireRole } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'
import { StartRun } from './StartRun'

export const metadata = { title: 'Import · Retro Fuels' }

type Run = { id: string; name: string; created_at: string }
type Sheet = { run_id: string; done: boolean; row_count: number }

export default async function ImportPage() {
  await requireRole('owner')
  const supabase = await createClient()
  const { data: runs, error } = await supabase.from('import_runs').select('id, name, created_at').order('created_at', { ascending: false })
  const sheets = await fetchAll<Sheet>((from, to) =>
    supabase.from('import_sheets').select('run_id, done, row_count').order('id').range(from, to))
  const per = (id: string) => sheets.filter((s) => s.run_id === id)

  return (
    <>
      <section className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 style={{ fontSize: 15 }}>Import from Excel</h2>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          Your Excel files are read on this computer and every row goes into a holding area, not your books.
          You then see each sheet&apos;s totals, the names used and the rows that need fixing. Nothing is posted yet.
        </p>
      </section>

      <section className="panel table-wrap">
        <div className="panel-head"><h2>Imports</h2></div>
        {error ? <div className="message message-error" style={{ margin: '0 18px 16px' }}>{error.message}</div> : null}
        {runs?.length ? (
          <table>
            <thead><tr><th>Name</th><th>Started</th><th className="num">Sheets</th><th className="num">Rows</th><th>Status</th></tr></thead>
            <tbody>
              {(runs as Run[]).map((r) => {
                const s = per(r.id)
                const open = s.filter((x) => !x.done).length
                return (
                  <tr key={r.id}>
                    <td style={{ fontWeight: 600 }}><Link href={`/settings/import/${r.id}`}>{r.name}</Link></td>
                    <td className="muted">{formatDate(r.created_at)}</td>
                    <td className="num">{formatPlain(s.length)}</td>
                    <td className="num">{formatPlain(s.reduce((n, x) => n + x.row_count, 0))}</td>
                    <td>{!s.length ? <span className="pill">No files yet</span>
                      : open ? <span className="pill pill-warning">{open} not finished</span>
                      : <span className="pill pill-ok">Read</span>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        ) : <p className="muted" style={{ margin: '0 18px 16px' }}>No imports yet.</p>}
      </section>

      <section className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h2 style={{ fontSize: 15 }}>Start a new import</h2>
        <StartRun />
      </section>
    </>
  )
}
