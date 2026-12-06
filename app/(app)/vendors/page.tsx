import { PartyList } from '../parties/PartyList'

export const metadata = { title: 'Vendors · Retro Fuels' }

export default async function VendorsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  return <PartyList kind="vendor" search={await searchParams} />
}
