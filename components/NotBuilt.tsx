import { TopBar } from './TopBar'

/** Placeholder for a screen that later build steps add. */
export function NotBuilt({ title, step }: { title: string; step: string }) {
  return (
    <>
      <TopBar title={title} />
      <main className="content">
        <section className="panel panel-pad">
          <p style={{ margin: 0 }}>Not built yet.</p>
          <p className="muted" style={{ margin: '4px 0 0' }}>This screen comes in {step}.</p>
        </section>
      </main>
    </>
  )
}
