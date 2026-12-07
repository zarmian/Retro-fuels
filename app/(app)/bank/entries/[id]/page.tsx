import Link from 'next/link'
import { notFound } from 'next/navigation'
import { TopBar } from '@/components/TopBar'
import { getBalances } from '@/lib/balances'
import { formatDate } from '@/lib/dates'
import { formatMoney } from '@/lib/money'
import { getOptions } from '@/lib/options'
import { requireSession } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'
import { VoidForm } from '../../../loads/VoidForm'
import { voidBankEntry } from '../../actions'
import { BankEntryForm } from '../../BankEntryForm'

export const metadata = { title: 'Bank entry · Retro Fuels' }

export default async function BankEntryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const session = await requireSession()
  if (session.role === 'entry') notFound()
  const { id } = await params
  const { saved } = await searchParams
  const supabase = await createClient()
  const { data: b } = await supabase.from('bank_entries').select('*').eq('id', id).maybeSingle()
  if (!b) notFound()
  const [options, balances] = await Promise.all([getOptions(), getBalances()])
  const canEdit = b.status !== 'void' && (session.role === 'owner' || session.role === 'accounts')
  const what = b.kind === 'transfer' ? 'Transfer' : b.kind === 'in' ? 'Money in' : 'Money out'
  return (
    <>
      <TopBar title={`${what} ${formatMoney(b.amount)}`} sub={<><Link href={`/bank?account=${b.bank_account_id}`}>Bank and cash</Link> · {formatDate(b.entry_date)} · {b.status === 'void' ? 'Void' : 'Posted'}</>} />
      <main className="content">
        {saved ? <div role="status" className="message message-ok">Saved.</div> : null}
        {b.status === 'void' ? <div className="message message-warning">Void: {b.void_reason}</div> : null}
        <BankEntryForm
          values={{
            id: b.id, kind: b.kind, entry_date: b.entry_date, bank_account_id: b.bank_account_id, to_bank_account_id: b.to_bank_account_id,
            account_id: b.account_id, amount: String(b.amount), particulars: b.particulars, instrument: b.instrument,
          }}
          banks={options.banks}
          categories={options.categories}
          balances={Object.fromEntries(balances.banks)}
          showBalances
          readOnly={!canEdit}
        />
        {session.role === 'owner' && b.status !== 'void' ? <VoidForm id={b.id} action={voidBankEntry} what="entry" /> : null}
      </main>
    </>
  )
}
