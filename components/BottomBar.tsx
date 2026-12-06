'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { isCurrent } from './nav-items'

const ITEMS = [
  { href: '/', label: 'Home' },
  { href: '/loads', label: 'Loads' },
  { href: '/customers', label: 'Customers' },
  { href: '/more', label: 'More' },
]
const ON_MORE = ['/payments', '/vendors', '/bank', '/unclaimed', '/reports', '/settings', '/more']

export function BottomBar() {
  const pathname = usePathname()
  const current = (href: string) =>
    href === '/more' ? ON_MORE.some((h) => isCurrent(pathname, h)) : isCurrent(pathname, href)
  return (
    <nav aria-label="Main" className="bottom-bar">
      {ITEMS.map((item) => (
        <Link key={item.href} href={item.href} className="bottom-link" aria-current={current(item.href) ? 'page' : undefined}>
          {item.label}
        </Link>
      ))}
    </nav>
  )
}
