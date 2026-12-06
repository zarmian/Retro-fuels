import { NewParty } from '../../parties/NewParty'

export const metadata = { title: 'New customer · Retro Fuels' }

export default function Page() {
  return <NewParty kind="customer" />
}
