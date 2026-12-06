import Link from 'next/link'
import { TopBar } from '@/components/TopBar'
import { NAV_ITEMS } from '@/components/nav-items'
import { requireSession, roleLabel } from '@/lib/session'
import { signOut } from '@/app/actions'

export const metadata = { title: 'More · Retro Fuels' }

const ON_BOTTOM_BAR = ['/', '/loads', '/customers']

export default async function MorePage() {
  const session = await requireSession()
  const items = NAV_ITEMS.filter(
    (i) => !ON_BOTTOM_BAR.includes(i.href) && (i.href !== '/settings' || session.role === 'owner'),
  )
  return (
    <>
      <TopBar title="More" sub={`${session.name} · ${roleLabel(session.role)}`} />
      <main className="content">
        <nav aria-label="More" className="panel link-list">
          {items.map((i) => (
            <Link key={i.href} href={i.href}>{i.icon}{i.label}</Link>
          ))}
          <form action={signOut}>
            <button type="submit">Sign out</button>
          </form>
        </nav>
      </main>
    </>
  )
}
