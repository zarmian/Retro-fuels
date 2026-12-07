import { TopBar } from '@/components/TopBar'
import { formatLongDate } from '@/lib/dates'

export default function DashboardPage() {
  return (
    <>
      <TopBar title="Dashboard" sub={formatLongDate()} />
      <main className="content">
        <section className="panel panel-pad">
          <p style={{ margin: 0 }}>Not built yet.</p>
          <p className="muted" style={{ margin: '4px 0 0' }}>
            Money position, needs attention and today&apos;s activity come in step 6. Loads, payments and ledgers work now.
          </p>
        </section>
      </main>
    </>
  )
}
