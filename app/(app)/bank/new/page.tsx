import Link from 'next/link'
import { TopBar } from '@/components/TopBar'
import { getBalances } from '@/lib/balances'
import { todayIso } from '@/lib/dates'
import { getOptions } from '@/lib/options'
import { requireRole } from '@/lib/session'
import { BankEntryForm } from '../BankEntryForm'

export const metadata = { title: 'New bank entry · Retro Fuels' }

export default async function NewBankEntryPage({ searchParams }: { searchParams: Promise<{ saved?: string; account?: string; kind?: string }> }) {
  await requireRole('owner', 'accounts')
  const { saved, account, kind } = await searchParams
  const [options, balances] = await Promise.all([getOptions(), getBalances()])
  return (
    <>
      <TopBar title="New bank entry" sub={<Link href="/bank">Bank and cash</Link>} />
      <main className="content">
        {saved ? <div role="status" className="message message-ok">Entry saved. <Link href={`/bank/entries/${saved}`}>Open it</Link></div> : null}
        <BankEntryForm
          key={saved ?? 'new'}
          values={{ entry_date: todayIso(), bank_account_id: account ?? null, kind: kind === 'transfer' ? 'transfer' : 'out' }}
          banks={options.banks}
          categories={options.categories}
          balances={Object.fromEntries(balances.banks)}
          showBalances
          readOnly={false}
        />
      </main>
    </>
  )
}
