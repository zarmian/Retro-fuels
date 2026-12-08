// One list of every name used across the imported sheets, for the owner to check (handover section 16).
import type { NameCount } from './sheets'

export type MergedName = { name: string; spellings: string[]; roles: Record<string, number>; sheets: string[]; total: number }

/** The same name in any case or spacing counts once. Sorted by name, so near spellings sit together. */
export function mergeNames(sheets: { title: string; names: NameCount[] }[]): MergedName[] {
  const byKey = new Map<string, MergedName>()
  for (const s of sheets) {
    for (const n of s.names) {
      const key = n.name.toUpperCase().replace(/\s+/g, ' ').trim()
      let m = byKey.get(key)
      if (!m) byKey.set(key, (m = { name: key, spellings: [], roles: {}, sheets: [], total: 0 }))
      if (!m.spellings.includes(n.name)) m.spellings.push(n.name)
      m.roles[n.role] = (m.roles[n.role] ?? 0) + n.count
      if (!m.sheets.includes(s.title)) m.sheets.push(s.title)
      m.total += n.count
    }
  }
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name))
}
