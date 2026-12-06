import { LoginForm } from './LoginForm'

export const metadata = { title: 'Sign in · Retro Fuels' }

export default function LoginPage() {
  return (
    <main className="center-page">
      <div className="panel center-card">
        <div className="brand" style={{ padding: 0 }}>
          <span aria-hidden="true" className="brand-mark">R</span>
          <h1 className="brand-name">Retro Fuels</h1>
        </div>
        <LoginForm />
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          No login? Ask the owner to add you.
        </p>
      </div>
    </main>
  )
}
