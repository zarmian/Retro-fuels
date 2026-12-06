import { ROLES, type Role } from '@/lib/roles'

export function RoleChoice({ value }: { value?: Role | null }) {
  return (
    <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
      <legend style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-2)', marginBottom: 4 }}>Role</legend>
      {ROLES.map((r) => (
        <label key={r.value} className="check" style={{ alignItems: 'flex-start', paddingTop: 8 }}>
          <input type="radio" name="role" value={r.value} defaultChecked={value === r.value} required
            style={{ width: 20, height: 20, flex: '0 0 20px', marginTop: 1, accentColor: 'var(--accent)' }} />
          <span>
            <span style={{ fontWeight: 600 }}>{r.label}</span>
            <span className="muted" style={{ display: 'block', fontSize: 13 }}>{r.canDo}</span>
          </span>
        </label>
      ))}
    </fieldset>
  )
}
