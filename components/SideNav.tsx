'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { NAV_ITEMS, isCurrent } from './nav-items'
import { signOut } from '@/app/actions'

export function SideNav({ name, role, isOwner }: { name: string; role: string; isOwner: boolean }) {
  const pathname = usePathname()
  return (
    <nav aria-label="Main" className="side-nav">
      <div className="brand">
        <span aria-hidden="true" className="brand-mark">R</span>
        <span className="brand-name">Retro Fuels</span>
      </div>
      <div className="nav-list">
        {NAV_ITEMS.filter((item) => item.href !== '/settings' || isOwner).map((item) => (
          <Link key={item.href} href={item.href} className="nav-link"
            aria-current={isCurrent(pathname, item.href) ? 'page' : undefined}>
            {item.icon}
            {item.label}
          </Link>
        ))}
      </div>
      <div className="nav-user">
        <div>
          <div className="nav-user-name">{name}</div>
          <div className="muted" style={{ fontSize: 13 }}>{role}</div>
        </div>
        <form action={signOut}>
          <button type="submit" className="link-button">Sign out</button>
        </form>
      </div>
    </nav>
  )
}
