'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const TABS = [
  { href: '/settings', label: 'Rates and lists' },
  { href: '/settings/users', label: 'Users and roles' },
  { href: '/settings/import', label: 'Import from Excel' },
]

export function SettingsTabs() {
  const pathname = usePathname()
  return (
    <nav aria-label="Settings" className="panel tabs">
      {TABS.map((t) => {
        const current = t.href === '/settings' ? pathname === t.href : pathname.startsWith(t.href)
        return (
          <Link key={t.href} href={t.href} className="tab" aria-current={current ? 'page' : undefined}>
            {t.label}
          </Link>
        )
      })}
    </nav>
  )
}
