import { BottomBar } from '@/components/BottomBar'
import { SideNav } from '@/components/SideNav'
import { requireSession, roleLabel } from '@/lib/session'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession()
  return (
    <div className="shell">
      <SideNav name={session.name} role={roleLabel(session.role)} isOwner={session.role === 'owner'} />
      <div className="main">{children}</div>
      <BottomBar />
    </div>
  )
}
