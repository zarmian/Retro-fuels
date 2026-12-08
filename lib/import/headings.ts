// Flags sheets whose column headings differ from the usual layout for their kind of sheet.
export type HeadingDiff = { missing: string[]; extra: string[]; moved: string[] }
type SheetHeads = { id: string; kind: string; headings: Record<string, string> | null }
type Head = { key: string; col: string; text: string }

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Headings in column order. A heading used twice ("Loading Qty") is told apart by its count. */
function heads(h: Record<string, string>): Head[] {
  const seen = new Map<string, number>()
  return Object.entries(h).map(([col, text]) => {
    const n = (seen.get(norm(text)) ?? 0) + 1
    seen.set(norm(text), n)
    return { key: `${norm(text)}#${n}`, col, text }
  })
}
const signature = (h: Record<string, string>) => heads(h).map((x) => `${x.col}=${x.key}`).join('|')

/** For each sheet that differs from the most common layout of its kind: what is missing, extra or in another column. */
export function headingDifferences(sheets: SheetHeads[]): Map<string, HeadingDiff> {
  const out = new Map<string, HeadingDiff>()
  for (const kind of new Set(sheets.filter((s) => s.headings).map((s) => s.kind))) {
    const group = sheets.filter((s) => s.kind === kind && s.headings)
    const tally = new Map<string, { n: number; h: Record<string, string> }>()
    for (const s of group) {
      const t = tally.get(signature(s.headings!))
      if (t) t.n++; else tally.set(signature(s.headings!), { n: 1, h: s.headings! })
    }
    const usual = [...tally.values()].sort((a, b) => b.n - a.n)[0].h
    const usualHeads = heads(usual)
    const usualAt = new Map(usualHeads.map((x) => [x.key, x.col]))
    for (const s of group) {
      if (signature(s.headings!) === signature(usual)) continue
      const mine = heads(s.headings!)
      const keys = new Set(mine.map((x) => x.key))
      out.set(s.id, {
        missing: usualHeads.filter((x) => !keys.has(x.key)).map((x) => `${x.text} (${x.col})`),
        extra: mine.filter((x) => !usualAt.has(x.key)).map((x) => `${x.text} (${x.col})`),
        moved: mine.filter((x) => usualAt.has(x.key) && usualAt.get(x.key) !== x.col)
          .map((x) => `${x.text} (${usualAt.get(x.key)} → ${x.col})`),
      })
    }
  }
  return out
}
