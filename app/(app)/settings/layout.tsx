import { TopBar } from '@/components/TopBar'
import { requireRole } from '@/lib/session'
import { SettingsTabs } from './SettingsTabs'

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  await requireRole('owner')
  return (
    <>
      <TopBar title="Settings" />
      <main className="content">
        <SettingsTabs />
        {children}
      </main>
    </>
  )
}
