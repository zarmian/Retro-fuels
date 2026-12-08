// Classifies the rows of a ledger or bank sheet from the owner's Excel files (handover sections 5 and 16).
// Excel saved its calculated cells as display text, so every figure is recalculated from what was typed,
// exactly, to the paisa, and each running balance is compared with the sheet's.
import { add, mul, parseDec, round, sub, sum, toPlain, type Dec } from '../money'
import type { Cell, SheetRow } from './xlsx'

export type SheetKind = 'vendor_ledger' | 'customer_ledger' | 'bank' | 'unclaimed' | 'skipped'
export type RowKind = 'opening' | 'load' | 'payment' | 'freight_adjustment' | 'adjustment' | 'note' | 'mixed' | 'bank_entry'
export type StagedRow = { row: number; kind: RowKind; data: Record<string, unknown>; problems: string[] }
export type NameCount = { name: string; role: string; count: number }
export type SheetSummary = {
  counts: Partial<Record<RowKind, number>>
  firstDate: string | null
  lastDate: string | null
  opening: string | null
  closingShown: string | null
  closingComputed: string
  difference: string | null
  problemRows: number
  names: NameCount[]
  tallies: { row: number; text: string }[]
  above: { row: number; text: string }[] // lines above the headings, as typed
  footer: { row: number; text: string }[] // totals and lines after them, kept for reference
}
export type SheetResult = {
  kind: SheetKind; title: string | null; headerRow: number | null; reason?: string
  headings: Record<string, string> | null // column letter -> heading as written
  rows: StagedRow[]; summary: SheetSummary | null
}

const ZERO: Dec = { v: BigInt(0), s: 0 }
const ONE: Dec = { v: BigInt(1), s: 0 }
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const plain = (d: Dec | null | undefined) => (d ? toPlain(d) : null)
const abs = (d: Dec): Dec => (d.v < BigInt(0) ? { v: -d.v, s: d.s } : d)
const atLeast = (a: Dec, b: Dec) => (sub(a, b).v >= BigInt(0))

// Column headings as written in the owner's sheets (after norm). The first column that matches wins,
// so the freight block's second "Loading Qty" is not taken for the load's.
const LEDGER_FIELDS: [string, string[]][] = [
  ['loading_date', ['loading date']], ['reporting_date', ['reporting date']], ['tanker', ['tanker']],
  ['product', ['product']], ['origin', ['origin']], ['destination', ['destination']], ['supplier', ['supplier']],
  ['loading_qty', ['loading qty']], ['purchasing_rate', ['purchasing rate']], ['customer', ['customer name', 'customer']],
  ['delivered_qty', ['delivered qty']], ['selling_rate', ['selling rate']], ['depositor', ['depositor name']],
  ['bank', ['bank']], ['mode', ['mode']], ['reference', ['ref']], ['amount', ['amount']], ['date', ['date']],
  ['balance', ['net payable', 'net receivable']], ['due_date', ['due date']],
  ['freight_rate', ['freight rate']], ['port_expenses', ['port exp']],
]
const BANK_FIELDS: [string, string[]][] = [
  ['date', ['date']], ['particulars', ['particulars']], ['bank', ['bank name']], ['instrument', ['instrument']],
  ['debit', ['debit amount']], ['credit', ['credit amount']], ['balance', ['balance amount']],
]
const LEDGER_REQUIRED = ['loading_date', 'tanker', 'loading_qty', 'purchasing_rate', 'customer', 'delivered_qty',
  'selling_rate', 'depositor', 'amount', 'date', 'balance']

function headingsOf(header: SheetRow): Record<string, string> {
  return Object.fromEntries(Object.entries(header.cells)
    .filter(([, c]) => typeof c.v === 'string' && !c.f && c.v.trim())
    .sort(([a], [b]) => colIndex(a) - colIndex(b))
    .map(([col, c]) => [col, String(c.v).replace(/\s+/g, ' ').trim()]))
}

const colIndex = (c: string) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0)
const colName = (n: number) => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26) } return s }

/** Which column holds each field. An exact heading match is preferred; otherwise a heading that starts with it. */
function mapColumns(header: SheetRow, fields: [string, string[]][]): Record<string, string> {
  const heads = Object.entries(header.cells)
    .filter(([, c]) => typeof c.v === 'string' && !c.f)
    .map(([col, c]) => ({ col, head: norm(String(c.v)) }))
    .sort((a, b) => colIndex(a.col) - colIndex(b.col))
  const used = new Set<string>()
  const map: Record<string, string> = {}
  for (const [field, names] of fields) {
    const hit = heads.find((h) => !used.has(h.col) && names.includes(h.head))
      ?? heads.find((h) => !used.has(h.col) && names.some((n) => h.head.startsWith(n + ' ') || h.head === n))
    if (hit) { map[field] = hit.col; used.add(hit.col) }
  }
  return map
}

function findHeader(rows: SheetRow[], needles: string[][]): SheetRow | undefined {
  return rows.slice(0, 15).find((r) => {
    const heads = Object.values(r.cells).filter((c) => typeof c.v === 'string').map((c) => norm(String(c.v)))
    return needles.every((alts) => alts.some((n) => heads.some((h) => h.startsWith(n))))
  })
}

function titleAbove(rows: SheetRow[], beforeRow: number): string | null {
  for (const r of rows) {
    if (r.row >= beforeRow) break
    const t = Object.entries(r.cells).sort(([a], [b]) => colIndex(a) - colIndex(b))
      .map(([, c]) => (typeof c.v === 'string' && !c.f ? c.v.trim() : ''))
      .find((s) => s.length > 1 && !/^[\d,\s().-]+$/.test(s))
    if (t) return t
  }
  return null
}

// ---- Single cells ------------------------------------------------------------------------------------

const PLAIN = /^\s*[+-]?\s*\d+(\.\d+)?(\s*[+-]\s*\d+(\.\d+)?)*\s*$/

function numberText(n: number): string {
  return Number.isInteger(n) && Math.abs(n) < 1e21 ? BigInt(n).toString() : String(n)
}
/** Typed text, or null for an empty or calculated cell. Numbers come back as plain digits (reference numbers). */
function text(c: Cell | undefined): string | null {
  if (!c || c.f !== undefined || c.v === null || c.v === '') return null
  const s = typeof c.v === 'number' ? numberText(c.v) : String(c.v).replace(/\s+/g, ' ').trim()
  return s === '' ? null : s
}
/** A figure Excel saved as display text: "  9,827,600 ", "  (571,660)", "  -   ". */
function shownNumber(c: Cell | undefined): Dec | null {
  if (!c || c.v === null) return null
  if (typeof c.v === 'number') return parseDec(numberText(c.v))
  const t = String(c.v).trim()
  if (t === '') return null
  if (/^-+$/.test(t)) return ZERO
  const d = parseDec(t.replace(/[(),\s]/g, ''))
  return d && /^\(.*\)$/.test(t) ? { v: -d.v, s: d.s } : d
}
type Typed = { value: Dec; base: Dec; adjustments: Dec[] }
/** A typed number, or a formula made only of numbers like =251.69-6-10 (kept as base and adjustments). */
function typed(c: Cell | undefined): Typed | 'calculated' | 'bad' | null {
  if (!c) return null
  if (c.f !== undefined) {
    const body = c.f.replace(/^=/, '')
    if (!PLAIN.test(body)) return 'calculated'
    const parts = [...body.matchAll(/([+-]?)\s*(\d+(?:\.\d+)?)/g)].map((m) => parseDec((m[1] === '-' ? '-' : '') + m[2])!)
    return { value: sum(parts), base: parts[0], adjustments: parts.slice(1) }
  }
  if (c.v === null || c.v === '') return null
  if (typeof c.v === 'number') { const d = parseDec(numberText(c.v))!; return { value: d, base: d, adjustments: [] } }
  const d = shownNumber(c)
  return d ? { value: d, base: d, adjustments: [] } : 'bad'
}
const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 }
function isoDate(y: number, mo: number, d: number): string | 'bad' {
  const year = y < 100 ? 2000 + y : y
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return 'bad'
  return `${year}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
function dateOf(c: Cell | undefined, toIso: (n: number) => string): string | 'bad' | null {
  if (!c || c.f !== undefined || c.v === null || c.v === '') return null
  if (typeof c.v === 'number') return c.v > 0 && c.v < 80000 ? toIso(c.v) : 'bad'
  const s = String(c.v).trim()
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = /^(\d{1,2})[-/. ]([A-Za-z]{3,4})[-/. ](\d{2,4})$/.exec(s)
  if (m && MONTHS[m[2].toLowerCase()]) return isoDate(Number(m[3]), MONTHS[m[2].toLowerCase()], Number(m[1]))
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(s)
  if (m) return isoDate(Number(m[3]), Number(m[2]), Number(m[1]))
  return 'bad'
}

// ---- Whole sheets ------------------------------------------------------------------------------------

export function readSheet(rows: SheetRow[], sheetName: string, toIso: (n: number) => string): SheetResult {
  const ledgerHeader = findHeader(rows, [['loading date'], ['net payable', 'net receivable']])
  if (ledgerHeader) return readLedger(rows, ledgerHeader, toIso)
  const bankHeader = findHeader(rows, [['particulars'], ['balance amount'], ['debit amount'], ['credit amount']])
  if (bankHeader) return readBank(rows, bankHeader, sheetName, toIso)
  return {
    kind: 'skipped', title: titleAbove(rows, Infinity), headerRow: null, headings: null, rows: [], summary: null,
    reason: rows.length
      ? 'Not a ledger or bank sheet: no headings like Loading Date and Net Payable, or Particulars and Balance Amount.'
      : 'Empty sheet.',
  }
}

/** Tracks the sheet's running balance against ours and notes each row where the gap changes by a rupee or more. */
class BalanceCheck {
  running: Dec | null = null
  private gap: Dec = ZERO
  shown: Dec | null = null
  start(d: Dec) { this.running = d }
  move(by: Dec) { this.running = add(this.running ?? ZERO, by) }
  compare(shown: Dec | null, problems: string[]) {
    if (!shown || this.running === null) return
    this.shown = shown
    const gap = sub(this.running, shown)
    if (atLeast(abs(sub(gap, this.gap)), ONE)) {
      problems.push(`Balance differs from the sheet by ${toPlain(round(gap, 2))} from this row.`)
    }
    this.gap = gap
  }
}

/** A whole row as text, formulas included: "A: TITLE | Y: =Y500+1000 25,000". */
function rowText(r: SheetRow): string {
  return Object.entries(r.cells).sort(([a], [b]) => colIndex(a) - colIndex(b))
    .map(([c, v]) => `${c}: ${v.f !== undefined ? `=${v.f.replace(/^=/, '')} ` : ''}${v.v ?? ''}`.replace(/\s+/g, ' ').trim())
    .join(' | ').slice(0, 500)
}

function summarise(rows: StagedRow[], names: Map<string, NameCount>, tallies: SheetSummary['tallies'],
  above: SheetRow[], footer: SheetSummary['footer'], dates: string[], opening: string | null, check: BalanceCheck): SheetSummary {
  const counts: SheetSummary['counts'] = {}
  for (const r of rows) counts[r.kind] = (counts[r.kind] ?? 0) + 1
  const sorted = [...dates].sort()
  const computed = check.running ?? ZERO
  return {
    counts, firstDate: sorted[0] ?? null, lastDate: sorted[sorted.length - 1] ?? null, opening,
    closingShown: plain(check.shown), closingComputed: toPlain(computed),
    difference: check.shown ? toPlain(round(sub(computed, check.shown), 2)) : null,
    problemRows: rows.filter((r) => r.problems.length).length,
    names: [...names.values()].sort((a, b) => b.count - a.count), tallies,
    above: above.map((r) => ({ row: r.row, text: rowText(r) })), footer,
  }
}

function readLedger(rows: SheetRow[], header: SheetRow, toIso: (n: number) => string): SheetResult {
  const col = mapColumns(header, LEDGER_FIELDS)
  const isCustomer = norm(String(header.cells[col.balance]?.v ?? '')).startsWith('net receivable')
  const kind: SheetKind = isCustomer ? 'customer_ledger' : 'vendor_ledger'
  const title = titleAbove(rows, header.row)
  const missing = LEDGER_REQUIRED.filter((f) => !col[f])
  if (missing.length) {
    return { kind: 'skipped', title, headerRow: header.row, headings: headingsOf(header), rows: [], summary: null, reason: `Column headings not found: ${missing.join(', ')}.` }
  }
  const notesCol = col.due_date ? colName(colIndex(col.due_date) + 1) : null
  const cell = (r: SheetRow, f: string) => (col[f] ? r.cells[col[f]] : undefined)

  const out: StagedRow[] = []
  const names = new Map<string, NameCount>()
  const addName = (n: string | null, role: string) => {
    if (!n) return
    const key = `${role}|${n.toUpperCase()}`
    const e = names.get(key)
    if (e) e.count++; else names.set(key, { name: n, role, count: 1 })
  }
  const tallies: SheetSummary['tallies'] = []
  const footer: SheetSummary['footer'] = []
  const dates: string[] = []
  const check = new BalanceCheck()
  let opening: string | null = null
  let inFooter = false

  for (const r of rows) {
    if (r.row <= header.row) continue
    const first = r.cells.A && typeof r.cells.A.v === 'string' ? r.cells.A.v.trim() : ''
    const isTotals = /^(previous|new) ledger/i.test(first) ||
      ['loading_qty', 'amount', 'delivered_qty'].some((f) => /^=?\s*\+?\s*sum\s*\(/i.test(cell(r, f)?.f ?? ''))
    if (inFooter || isTotals) {
      inFooter = true
      const t = rowText(r)
      if (t) footer.push({ row: r.row, text: t })
      continue
    }
    if (notesCol && text(r.cells[notesCol])) tallies.push({ row: r.row, text: text(r.cells[notesCol])! })

    const problems: string[] = []
    const d = (f: string, label: string) => {
      const x = dateOf(cell(r, f), toIso)
      if (x === 'bad') { problems.push(`${label} is not a date: ${String(cell(r, f)?.v)}`); return null }
      return x
    }
    const n = (f: string, label: string) => {
      const x = typed(cell(r, f))
      if (x === 'bad') { problems.push(`${label} is not a number: ${String(cell(r, f)?.v)}`); return null }
      return x === 'calculated' ? null : x
    }
    const t = (f: string) => text(cell(r, f))

    const loadingDate = d('loading_date', 'Loading date'), reportingDate = d('reporting_date', 'Reporting date')
    const tanker = t('tanker'), product = t('product'), origin = t('origin'), destination = t('destination')
    const supplier = t('supplier'), customer = t('customer')
    const loadingQty = n('loading_qty', 'Loading qty'), deliveredQty = n('delivered_qty', 'Delivered qty')
    const buy = n('purchasing_rate', 'Purchasing rate'), sell = n('selling_rate', 'Selling rate')
    const depositor = t('depositor'), bank = t('bank'), mode = t('mode'), reference = t('reference')
    const amount = n('amount', 'Amount'), payDate = d('date', 'Date')
    const balanceCell = cell(r, 'balance')
    const shown = shownNumber(balanceCell)

    // A sentence in the Tanker column ("NEW BUY DISC RS=6/- & NEW SELL DISC") is a note, not a tanker.
    const note = tanker && (tanker.length > 15 || tanker.split(' ').length >= 3) ? tanker : null
    const hasLoad = Boolean((tanker && !note) || loadingQty || deliveredQty || buy || sell || customer || supplier || product || origin || destination)
    const hasPay = Boolean(depositor || amount || bank || reference || payDate || mode)

    // The carried-forward "previous ledger" row: a typed balance (often with totals), no date or tanker.
    if (!out.length && check.running === null && !loadingDate && !tanker && shown && balanceCell?.f === undefined) {
      check.start(shown)
      opening = toPlain(shown)
      out.push({ row: r.row, kind: 'opening', problems, data: { balance: opening, loading_qty: plain(loadingQty?.value), amount: plain(amount?.value) } })
      continue
    }
    if (!hasLoad && !hasPay && !note && !loadingDate && !reportingDate && !problems.length) continue

    let kind: RowKind
    if (hasLoad && hasPay) kind = 'mixed'
    else if (hasLoad) kind = 'load'
    else if (!hasPay) kind = 'note'
    else if (depositor && /\b(STR|STN)\b/i.test(depositor)) kind = 'freight_adjustment'
    else if (!depositor && bank && (bank.length > 12 || /\s/.test(bank))) kind = 'adjustment'
    else kind = 'payment'

    const data: Record<string, unknown> = {}
    if (note) data.note = note
    if (kind === 'note' && !note) data.note = 'Only a date on this row, nothing else.'
    if (kind === 'note') Object.assign(data, { loading_date: loadingDate, reporting_date: reportingDate })
    if (kind === 'load' || kind === 'mixed') {
      Object.assign(data, {
        loading_date: loadingDate, reporting_date: reportingDate, tanker: note ? null : tanker, product, origin, destination, supplier, customer,
        loading_qty: plain(loadingQty?.value), delivered_qty: plain(deliveredQty?.value),
        purchase_base: plain(buy?.base), purchase_adjustments: buy ? buy.adjustments.map(toPlain) : [],
        sell_base: plain(sell?.base), sell_adjustments: sell ? sell.adjustments.map(toPlain) : [],
        freight_rate: t('freight_rate'), port_expenses: t('port_expenses'),
      })
      if (!loadingDate) problems.push('No loading date.')
      if (!loadingQty) problems.push('No loading quantity.')
      if (!buy) problems.push('No purchasing rate.')
      if (!sell) problems.push('No selling rate.')
      if (!deliveredQty) problems.push('No delivered quantity.')
      addName(supplier, isCustomer ? 'vendor' : 'this vendor')
      addName(customer, isCustomer ? 'this customer' : 'customer')
      // As the sheet: payable = loading qty x purchasing rate; receivable = delivered qty x selling rate.
      const qty = isCustomer ? deliveredQty?.value : loadingQty?.value
      const rate = isCustomer ? sell?.value : buy?.value
      if (qty && rate) check.move(round(mul(qty, rate), 2))
    }
    if (kind === 'payment' || kind === 'freight_adjustment' || kind === 'adjustment' || kind === 'mixed') {
      Object.assign(data, { depositor, bank, mode, reference, amount: plain(amount?.value), date: payDate })
      if (!amount) problems.push(reference ? 'Reference but no amount.' : 'No amount.')
      if (!payDate) problems.push('No date.')
      if (kind === 'payment' || kind === 'mixed') addName(depositor, isCustomer ? 'paid to' : 'paid by')
      if (amount) check.move({ v: -amount.value.v, s: amount.value.s })
    }
    if (kind === 'mixed') problems.push('Load and payment details on the same row.')
    check.compare(shown, problems)
    data.shown_balance = plain(shown)
    out.push({ row: r.row, kind, data, problems })
    if (loadingDate) dates.push(loadingDate)
    if (payDate) dates.push(payDate)
  }
  // A load with quantities but no rates, followed by a row with rates but no quantities: Excel valued both at zero.
  for (let i = 0; i + 1 < out.length; i++) {
    const a = out[i].data, b = out[i + 1].data
    if (out[i].kind === 'load' && a.loading_qty && !a.purchase_base && !a.sell_base &&
        (b.purchase_base || b.sell_base) && !b.loading_qty && !b.delivered_qty) {
      out[i].problems.push(`Rates look like they are on row ${out[i + 1].row}.`)
      out[i + 1].problems.push(`These rates look like they belong to the load on row ${out[i].row}.`)
    }
  }
  return { kind, title, headerRow: header.row, headings: headingsOf(header), rows: out, summary: summarise(out, names, tallies, rows.filter((r) => r.row < header.row), footer, dates, opening, check) }
}

function readBank(rows: SheetRow[], header: SheetRow, sheetName: string, toIso: (n: number) => string): SheetResult {
  const col = mapColumns(header, BANK_FIELDS)
  const kind: SheetKind = col.bank ? 'unclaimed' : 'bank'
  const out: StagedRow[] = []
  const dates: string[] = []
  const check = new BalanceCheck()
  let opening: string | null = null
  for (const r of rows) {
    if (r.row <= header.row) continue
    const g = (f: string) => (col[f] ? r.cells[col[f]] : undefined)
    const problems: string[] = []
    const date = dateOf(g('date'), toIso)
    const particulars = text(g('particulars'))
    const debit = typed(g('debit')), credit = typed(g('credit'))
    const dr = typeof debit === 'object' && debit ? debit.value : null
    const cr = typeof credit === 'object' && credit ? credit.value : null
    if (!date && !particulars && !dr && !cr) continue
    if (date === 'bad') problems.push(`Date is not a date: ${String(g('date')?.v)}`)
    if (debit === 'bad' || credit === 'bad') problems.push('An amount is not a number.')
    // Bank sheets: debit is money in, credit money out. Un-claimed sheet: credit adds, debit takes out.
    const moneyIn = kind === 'bank' ? dr : cr
    const moneyOut = kind === 'bank' ? cr : dr
    const shown = shownNumber(g('balance'))
    const isOpening = particulars !== null && /^opening balance/i.test(particulars)
    if (isOpening) {
      check.start(sub(moneyIn ?? ZERO, moneyOut ?? ZERO))
      opening = plain(check.running)
    } else {
      if (!moneyIn && !moneyOut) problems.push('No amount.')
      check.move(sub(moneyIn ?? ZERO, moneyOut ?? ZERO))
    }
    check.compare(shown, problems)
    out.push({
      row: r.row, kind: isOpening ? 'opening' : 'bank_entry', problems,
      data: {
        date: date === 'bad' ? null : date, particulars, instrument: text(g('instrument')), bank: text(g('bank')),
        money_in: plain(moneyIn), money_out: plain(moneyOut), shown_balance: plain(shown),
      },
    })
    if (date && date !== 'bad') dates.push(date)
  }
  return { kind, title: sheetName.trim(), headerRow: header.row, headings: headingsOf(header), rows: out, summary: summarise(out, new Map(), [], rows.filter((r) => r.row < header.row), [], dates, opening, check) }
}
