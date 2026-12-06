/**
 * Numbers for display, worked on as text so no rounding error creeps in.
 * Adds thousands separators and drops trailing zeros after the point: 1500 -> 1,500; 2.500000 -> 2.5.
 */
export function formatPlain(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return ''
  const s = String(value)
  const negative = s.startsWith('-')
  const [int, frac = ''] = (negative ? s.slice(1) : s).split('.')
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const fraction = frac.replace(/0+$/, '')
  return (negative ? '-' : '') + grouped + (fraction ? '.' + fraction : '')
}

/** Splits "GROUP, OFFICE , Farid" into ['GROUP', 'OFFICE', 'Farid'], dropping blanks and repeats. */
export function parseTags(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const t of text.split(',').map((x) => x.trim()).filter(Boolean)) {
    if (!seen.has(t.toLowerCase())) {
      seen.add(t.toLowerCase())
      out.push(t)
    }
  }
  return out
}

/** Turns a database error into words for the person at the screen. */
export function friendlyError(message: string): string {
  if (/duplicate key/.test(message)) return 'That is already in the list.'
  if (/row-level security|permission denied/.test(message)) return 'Your role cannot make this change.'
  return message
}
