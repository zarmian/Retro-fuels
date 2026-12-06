// Roles from the handover, section 11.
export type Role = 'owner' | 'accounts' | 'entry' | 'viewer'

export const ROLES: { value: Role; label: string; canDo: string }[] = [
  { value: 'owner', label: 'Owner', canDo: 'Everything, including users, settings, voiding and reports' },
  { value: 'accounts', label: 'Accounts', canDo: 'Enter and edit loads, payments, bank entries; mark tallies; reports' },
  { value: 'entry', label: 'Entry', canDo: 'Enter loads and payments; cannot edit posted entries or see company totals' },
  { value: 'viewer', label: 'Viewer', canDo: 'Read-only' },
]

export function roleLabel(role: Role | null | undefined): string {
  return ROLES.find((r) => r.value === role)?.label ?? 'No role'
}
