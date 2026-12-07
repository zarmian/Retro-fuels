import { Ledger } from '../../parties/Ledger'

export const metadata = { title: 'Vendor ledger · Retro Fuels' }

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ view?: string; all?: string }> }) {
  const { id } = await params
  const { view, all } = await searchParams
  return <Ledger id={id} side="vendor" view={view} all={all} />
}
