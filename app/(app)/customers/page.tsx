import { PartyList } from '../parties/PartyList'

export const metadata = { title: 'Customers · Retro Fuels' }

export default async function CustomersPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  return <PartyList kind="customer" search={await searchParams} />
}
