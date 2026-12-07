import Link from 'next/link'
import { TopBar } from '@/components/TopBar'
import { todayIso } from '@/lib/dates'
import { getOptions } from '@/lib/options'
import { requireSession } from '@/lib/session'
import { LoadForm } from '../LoadForm'

export const metadata = { title: 'New load · Retro Fuels' }

export default async function NewLoadPage({ searchParams }: { searchParams: Promise<{ saved?: string; customer?: string; vendor?: string }> }) {
  const session = await requireSession()
  const { saved, customer, vendor } = await searchParams
  if (session.role === 'viewer') {
    return (<><TopBar title="New load" /><main className="content"><div className="message message-warning">Your role is read-only.</div></main></>)
  }
  const options = await getOptions()
  return (
    <>
      <TopBar title="New load" sub={<Link href="/loads">Loads</Link>} />
      <main className="content">
        {saved ? <div role="status" className="message message-ok">Load saved. <Link href={`/loads/${saved}`}>Open it</Link></div> : null}
        <LoadForm key={saved ?? 'new'} values={{ loading_date: todayIso(), customer_id: customer ?? '', vendor_id: vendor ?? '' }} options={options} readOnly={false} />
      </main>
    </>
  )
}
