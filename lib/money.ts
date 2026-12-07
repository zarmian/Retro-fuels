// Exact decimal arithmetic for money, litres and rates, using whole numbers (BigInt) underneath.
// Used for the live totals on the screen; the database does the same sums when saving.

export type Dec = { v: bigint; s: number } // value = v / 10^s

const TEN = BigInt(10)
const pow10 = (n: number) => TEN ** BigInt(n)

/** Reads "1,234.56", "-3", "+7.45" or "−10.2". Returns null if it is not a number. */
export function parseDec(text: string | number | null | undefined): Dec | null {
  if (text === null || text === undefined) return null
  const t = String(text).trim().replace(/,/g, '').replace(/−/g, '-').replace(/\s+/g, '')
  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(t)
  if (!m || (m[2] === '' && (m[3] ?? '') === '')) return null
  const frac = m[3] ?? ''
  const v = BigInt((m[2] || '0') + frac)
  return { v: m[1] === '-' ? -v : v, s: frac.length }
}

function align(a: Dec, b: Dec): [bigint, bigint, number] {
  const s = Math.max(a.s, b.s)
  return [a.v * pow10(s - a.s), b.v * pow10(s - b.s), s]
}
export const add = (a: Dec, b: Dec): Dec => { const [x, y, s] = align(a, b); return { v: x + y, s } }
export const sub = (a: Dec, b: Dec): Dec => { const [x, y, s] = align(a, b); return { v: x - y, s } }
export const mul = (a: Dec, b: Dec): Dec => ({ v: a.v * b.v, s: a.s + b.s })
export const isZero = (a: Dec) => a.v === BigInt(0)
export const isNegative = (a: Dec) => a.v < BigInt(0)
export const sum = (xs: Dec[]): Dec => xs.reduce(add, { v: BigInt(0), s: 0 })

/** Rounds to a number of decimal places, halves away from zero (as Postgres round() does). */
export function round(a: Dec, places: number): Dec {
  if (a.s <= places) return { v: a.v * pow10(places - a.s), s: places }
  const d = pow10(a.s - places)
  const neg = a.v < BigInt(0)
  const abs = neg ? -a.v : a.v
  let q = abs / d
  if ((abs % d) * BigInt(2) >= d) q += BigInt(1)
  return { v: neg ? -q : q, s: places }
}

export function compare(a: Dec, b: Dec): number {
  const [x, y] = align(a, b)
  return x < y ? -1 : x > y ? 1 : 0
}

/** Plain text with the trailing zeros after the point dropped: 247.740000 -> "247.74". */
export function toPlain(a: Dec): string {
  const neg = a.v < BigInt(0)
  const digits = (neg ? -a.v : a.v).toString().padStart(a.s + 1, '0')
  const int = a.s ? digits.slice(0, -a.s) : digits
  const frac = (a.s ? digits.slice(-a.s) : '').replace(/0+$/, '')
  return (neg && (int !== '0' || frac) ? '-' : '') + int + (frac ? '.' + frac : '')
}

function group(plain: string): string {
  const neg = plain.startsWith('-')
  const [int, frac] = (neg ? plain.slice(1) : plain).split('.')
  return (neg ? '-' : '') + int.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (frac ? '.' + frac : '')
}

/** Money as saved, to the paisa: 12,387,000 or 616,085.28. Paisa are shown only when there are any. */
export function formatMoney(value: string | number | null | undefined): string {
  const d = parseDec(value)
  if (!d) return ''
  const r = round(d, 2)
  const plain = toPlain(r)
  const [int, frac] = plain.split('.')
  return group(frac ? `${int}.${frac.padEnd(2, '0')}` : int)
}

/** Litres: 50,000 or 49,950.5. */
export function formatQty(value: string | number | null | undefined): string {
  const d = parseDec(value)
  return d ? group(toPlain(d)) : ''
}

/** Rates in lists, to 2 decimals: 207.9648 -> 207.96. */
export function formatRate(value: string | number | null | undefined, places = 2): string {
  const d = parseDec(value)
  if (!d) return ''
  const r = round(d, places)
  const plain = toPlain(r)
  const [int, frac = ''] = plain.split('.')
  return group(`${int}.${frac.padEnd(places, '0')}`)
}

/** Reads adjustments typed as in Excel after the base price: "-3 -10.2" or "-1 +7.45". */
export function parseAdjustments(text: string): string[] | null {
  const t = text.replace(/−/g, '-').replace(/,/g, '').trim()
  if (t === '') return []
  if (!/^([+-]\s*\d*\.?\d+\s*)+$/.test(t)) return null
  return [...t.matchAll(/([+-])\s*(\d*\.?\d+)/g)].map((m) => (m[1] === '-' ? '-' : '') + m[2])
}

export type LoadFigures = {
  purchasingRate: Dec | null
  sellingRate: Dec | null
  totalPayable: Dec | null
  totalReceivable: Dec | null
  shortageQty: Dec | null
  shortageAmount: Dec | null
  rateGain: Dec | null
  perLitre: Dec | null
}

/** The load sums of handover 6.1, rounded to the paisa as they are saved. */
export function computeLoad(input: {
  loadingQty: string
  purchaseBase: string
  purchaseAdjustments: string
  deliveredQty?: string
  sellBase?: string
  sellAdjustments?: string
}): LoadFigures {
  const lq = parseDec(input.loadingQty)
  const pb = parseDec(input.purchaseBase)
  const pa = parseAdjustments(input.purchaseAdjustments)
  const dq = parseDec(input.deliveredQty ?? '')
  const sb = parseDec(input.sellBase ?? '')
  const sa = parseAdjustments(input.sellAdjustments ?? '')
  const purchasingRate = pb && pa ? add(pb, sum(pa.map((x) => parseDec(x)!))) : null
  const sellingRate = sb && sa ? add(sb, sum(sa.map((x) => parseDec(x)!))) : null
  const totalPayable = lq && purchasingRate ? round(mul(lq, purchasingRate), 2) : null
  const totalReceivable = dq && sellingRate ? round(mul(dq, sellingRate), 2) : null
  const shortageQty = lq && dq ? sub(lq, dq) : null
  const shortageAmount = shortageQty && sellingRate ? round(mul(shortageQty, sellingRate), 2) : null
  const perLitre = sellingRate && purchasingRate ? sub(sellingRate, purchasingRate) : null
  const rateGain = perLitre && lq ? round(mul(perLitre, lq), 2) : null
  return { purchasingRate, sellingRate, totalPayable, totalReceivable, shortageQty, shortageAmount, rateGain, perLitre }
}
