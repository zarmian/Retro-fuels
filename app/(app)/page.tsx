import { TopBar } from '@/components/TopBar'
import { formatLongDate } from '@/lib/dates'

export default function DashboardPage() {
  return (
    <>
      <TopBar title="Dashboard" sub={formatLongDate()} />
      <main className="content">
        <section className="panel panel-pad">
          <p style={{ margin: 0 }}>Nothing entered yet.</p>
          <p className="muted" style={{ margin: '4px 0 0' }}>
            Money position, needs attention and today&apos;s activity appear here once loads and payments can be
            entered (build steps 3 and 6).
          </p>
        </section>
      </main>
    </>
  )
}
