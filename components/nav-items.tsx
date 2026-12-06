import type { ReactNode } from 'react'

const icon = (children: ReactNode) => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
)

export type NavItem = { href: string; label: string; icon: ReactNode }

export const NAV_ITEMS: NavItem[] = [
  {
    href: '/', label: 'Dashboard',
    icon: icon(<><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>),
  },
  {
    href: '/loads', label: 'Loads',
    icon: icon(<><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7z" /><circle cx="7" cy="18" r="2" /><circle cx="17" cy="18" r="2" /></>),
  },
  { href: '/payments', label: 'Payments', icon: icon(<><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M3 10h18" /></>) },
  { href: '/customers', label: 'Customers', icon: icon(<><circle cx="12" cy="8" r="4" /><path d="M4 20c0-4 4-6 8-6s8 2 8 6" /></>) },
  { href: '/vendors', label: 'Vendors', icon: icon(<path d="M4 21V5l8-3v19M12 9h8v12M2 21h20" />) },
  { href: '/bank', label: 'Bank and cash', icon: icon(<path d="M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18" />) },
  {
    href: '/unclaimed', label: 'Un-claimed payments',
    icon: icon(<><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8M12 17h.01" /></>),
  },
  { href: '/reports', label: 'Reports', icon: icon(<path d="M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-8" />) },
  {
    href: '/settings', label: 'Settings',
    icon: icon(<><circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" /></>),
  },
]

export function isCurrent(pathname: string, href: string): boolean {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(href + '/')
}
