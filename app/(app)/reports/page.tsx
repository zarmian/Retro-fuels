import Link from 'next/link'
import { PrintButton } from '@/components/PrintButton'
import { ReportTable } from '@/components/ReportTable'
import { TopBar } from '@/components/TopBar'
import { getOptions } from '@/lib/options'
import { readParams, REPORTS, runReport } from '@/lib/reports'
import { requireSession } from '@/lib/session'

export const metadata = { title: 'Reports · Retro Fuels' }

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const session = await requireSession()
  if (session.role === 'entry') {
    return (<><TopBar title="Reports" /><main className="content"><div className="message message-warning">Reports are for the Owner, Accounts and Viewer roles.</div></main></>)
  }
  const s = await searchParams
  const key = REPORTS.some((r) => r.key === s.r) ? s.r : 'daily'
  const params = readParams(s)
  const [{ def, report }, options] = await Promise.all([runReport(key, params), getOptions()])
  const groups = [...new Set(REPORTS.filter((r) => !r.hidden).map((r) => r.group))]
  const query = new URLSearchParams(Object.entries({ r: key, ...params }).filter(([, v]) => v) as [string, string][])

  return (
    <>
      <TopBar title="Reports" />
      <main className="content">
        <div className="split">
          <nav aria-label="Reports" className="panel report-list" style={{ flex: '1 1 240px' }}>
            {groups.map((g) => (
              <div key={g} style={{ padding: '12px 0 4px' }}>
                <div className="muted" style={{ fontSize: 12, fontWeight: 600, padding: '0 18px 4px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{g}</div>
                {REPORTS.filter((r) => r.group === g && !r.hidden).map((r) => (
                  <Link key={r.key} href={`/reports?r=${r.key}`} className="nav-link" aria-current={r.key === key ? 'page' : undefined}
                    style={{ margin: '0 8px', minHeight: 40 }}>
                    {r.title}{r.later ? <span className="muted" style={{ fontSize: 12, marginLeft: 'auto' }}>later</span> : null}
                  </Link>
                ))}
              </div>
            ))}
          </nav>
          <section className="panel report-body" style={{ flex: '999 1 600px', minWidth: 0 }}>
            <div className="panel-head report-head">
              <div style={{ marginRight: 'auto' }}>
                <h2 style={{ fontSize: 16 }}>{report?.title ?? def.title}</h2>
                {report?.subtitle ? <div className="muted" style={{ fontSize: 13 }}>{report.subtitle}</div> : null}
              </div>
              {report ? (
                <span className="no-print" style={{ display: 'flex', gap: 8 }}>
                  <PrintButton />
                  <a href={`/reports/xlsx?${query}`} className="btn">Excel</a>
                </span>
              ) : null}
            </div>
            {def.params.length ? (
              <form className="filters no-print" method="get">
                <input type="hidden" name="r" value={key} />
                {def.params.includes('customer') ? (
                  <div className="field">
                    <label htmlFor="customer">Customer</label>
                    <select id="customer" name="customer" defaultValue={params.customer ?? ''} required>
                      <option value="" disabled>Choose</option>
                      {options.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>
                ) : null}
                {def.params.includes('vendor') ? (
                  <div className="field">
                    <label htmlFor="vendor">Vendor</label>
                    <select id="vendor" name="vendor" defaultValue={params.vendor ?? ''} required>
                      <option value="" disabled>Choose</option>
                      {options.vendors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>
                ) : null}
                {def.params.includes('from') ? <div className="field"><label htmlFor="from">From</label><input id="from" name="from" type="date" defaultValue={params.from} /></div> : null}
                {def.params.includes('to') ? <div className="field"><label htmlFor="to">To</label><input id="to" name="to" type="date" defaultValue={params.to} /></div> : null}
                {def.params.includes('as_of') ? <div className="field"><label htmlFor="as_of">As of</label><input id="as_of" name="as_of" type="date" defaultValue={params.as_of} /></div> : null}
                <button type="submit" className="btn">Show</button>
              </form>
            ) : null}
            {report ? <ReportTable report={report} /> : (
              <p className="muted" style={{ margin: 0, padding: '0 18px 18px' }}>Not built yet. This report comes in {def.later}.</p>
            )}
            {report?.notes?.length ? (
              <div style={{ padding: '12px 18px 16px' }}>
                {report.notes.map((n) => <p key={n} className="muted" style={{ margin: '0 0 4px', fontSize: 13 }}>{n}</p>)}
              </div>
            ) : null}
          </section>
        </div>
      </main>
    </>
  )
}
