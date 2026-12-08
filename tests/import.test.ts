// The import reader, on small made-up workbooks laid out like the owner's sheets.
import ExcelJS from 'exceljs'
import { describe, expect, test } from 'vitest'
import { bytesSource, Workbook } from '../lib/import/xlsx'
import { readSheet } from '../lib/import/sheets'
import { headingDifferences } from '../lib/import/headings'

type Value = ExcelJS.CellValue
async function open(build: (wb: ExcelJS.Workbook) => void) {
  const wb = new ExcelJS.Workbook()
  build(wb)
  const buf = await wb.xlsx.writeBuffer()
  return Workbook.open(bytesSource(new Uint8Array(buf as ArrayBuffer)))
}
const f = (formula: string, result: string | number): Value => ({ formula, result } as Value)
const put = (ws: ExcelJS.Worksheet, row: number, cells: Record<string, Value>) => {
  for (const [col, v] of Object.entries(cells)) ws.getCell(`${col}${row}`).value = v
}
const day = (iso: string) => new Date(`${iso}T00:00:00Z`)
async function read(build: (wb: ExcelJS.Workbook) => void, sheet = 0) {
  const wb = await open(build)
  return readSheet(await wb.readSheet(wb.sheets[sheet]), wb.sheets[sheet].name, (n) => wb.serialToIso(n))
}

const LEDGER_HEADS: Record<string, string> = {
  A: 'Sr#', B: 'Loading Date', C: 'Reporting Date', D: 'Tanker #', E: 'Product', F: 'Origin', G: 'Destination',
  H: 'Supplier', I: 'Loading Qty', J: 'Purchasing Rate', K: 'Total Payable', L: 'Customer Name', M: 'Customer Parties',
  N: 'Delivered Qty', O: 'Selling Rate', P: 'Total Receivable', S: 'Depositor Name', T: 'Bank', U: 'Mode',
  V: 'Ref & Cheque #', W: 'Amount', X: 'Date', Y: 'Net Payable', AB: 'Due Date', AE: 'Loading Qty', AF: 'Freight Rate',
}

function vendorLedger(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet('TEST')
  put(ws, 1, { A: 'TEST OIL (PVT) LTD', Y: f('Y10+5000', '  8,105,000 ') })
  put(ws, 2, LEDGER_HEADS)
  put(ws, 3, { I: 1000, W: 500, Y: 1000000 }) // carried forward from the previous ledger
  put(ws, 4, {
    A: 1, B: day('2024-09-01'), C: day('2024-09-03'), D: 'ABC-123', E: 'PMG', F: 'PQ', G: 'CITY', H: 'TEST',
    I: 40000, J: f('251.69-6', '  245.69 '), K: f('I4*J4', '  9,827,600 '), L: 'CUST A', N: 40000,
    O: f('251.72-4', '  247.72 '), Y: f('+Y3+K4-W4', '  10,827,600 '), AB: f('+C4+7', '10/Sep/24'), AC: 'TALLY OK 5-SEP',
    AE: f('+I4', '40,000'), AF: 12.46,
  })
  put(ws, 5, { S: 'PAYER ONE', T: 'HBL', U: 'ONLINE', V: 12345678901, W: 2000000, X: day('2024-09-04'), Y: f('+Y4+K5-W5', '  8,827,600 ') })
  put(ws, 6, { S: 'STN', T: 'HBL', U: 'ONLINE', W: -571660, X: '05-Sep-24', Y: f('+Y5+K6-W6', '  9,399,260 ') })
  put(ws, 7, { T: 'RATE DIFFERENCE ADJUSTED', W: 100000, X: '6/9/2024', Y: f('+Y6+K7-W7', '  9,299,260 ') })
  // A note in the Tanker column, and a balance that is 100,000 off from here on.
  put(ws, 8, { D: 'NEW BUY DISC RS=6/- & SELL', S: 'PAYER TWO', T: 'MCB', W: 299260, X: day('2024-09-07'), Y: f('+Y7+K8-W8', '  9,100,000 ') })
  put(ws, 9, { S: 'payer one', T: 'HBL', W: 1000000, X: day('2024-09-08'), Y: f('+Y8+K9-W9', '  8,100,000 ') })
  put(ws, 10, { I: f('SUM(I3:I9)', '  41,000 '), W: f('SUM(W3:W9)', '  3,399,100 '), Y: f('+Y9', '  8,100,000 ') })
  put(ws, 11, { A: 'PREVIOUS LEDGER' })
}

describe('workbook reader', () => {
  test('reads sheet names, typed values, formulas and their saved results', async () => {
    const wb = await open((b) => {
      const ws = b.addWorksheet('ONE & TWO')
      put(ws, 1, { A: 'text', B: 12.5, C: f('B1*2', '  25 '), D: day('2024-07-01'), E: true })
      ws.getCell('A2').value = f('B1+1', 13.5)
      ws.getCell('A3').value = { sharedFormula: 'A2', result: 14.5 } as Value
      b.addWorksheet('EMPTY')
    })
    expect(wb.sheets.map((s) => s.name)).toEqual(['ONE & TWO', 'EMPTY'])
    const rows = await wb.readSheet(wb.sheets[0])
    expect(rows[0]).toEqual({ row: 1, cells: { A: { v: 'text' }, B: { v: 12.5 }, C: { v: '  25 ', f: 'B1*2' }, D: { v: 45474 }, E: { v: true } } })
    expect(wb.serialToIso(45474)).toBe('2024-07-01')
    expect(rows[1].cells.A).toEqual({ v: 13.5, f: 'B1+1' })
    expect(rows[2].cells.A.f).toBe('B1+1') // a shared formula takes its master's text
    expect(await wb.readSheet(wb.sheets[1])).toEqual([])
  })

  test('refuses a file that is not a workbook', async () => {
    await expect(Workbook.open(bytesSource(new TextEncoder().encode('not a zip')))).rejects.toThrow()
  })
})

describe('vendor ledger', () => {
  test('classifies each row and recalculates the balance from what was typed', async () => {
    const r = await read(vendorLedger)
    expect(r.kind).toBe('vendor_ledger')
    expect(r.title).toBe('TEST OIL (PVT) LTD')
    expect(r.headerRow).toBe(2)
    expect(r.rows.map((x) => [x.row, x.kind])).toEqual([
      [3, 'opening'], [4, 'load'], [5, 'payment'], [6, 'freight_adjustment'], [7, 'adjustment'], [8, 'payment'], [9, 'payment'],
    ])
    const s = r.summary!
    expect(s.opening).toBe('1000000')
    expect(s.closingComputed).toBe('8000000')
    expect(s.closingShown).toBe('8100000')
    expect(s.difference).toBe('-100000')
    expect(s.firstDate).toBe('2024-09-01')
    expect(s.lastDate).toBe('2024-09-08')
  })

  test('keeps rates as base and adjustments, and reference numbers as digits', async () => {
    const r = await read(vendorLedger)
    const load = r.rows.find((x) => x.row === 4)!
    expect(load.problems).toEqual([])
    expect(load.data).toMatchObject({
      loading_date: '2024-09-01', reporting_date: '2024-09-03', tanker: 'ABC-123', supplier: 'TEST', customer: 'CUST A',
      loading_qty: '40000', delivered_qty: '40000', purchase_base: '251.69', purchase_adjustments: ['-6'],
      sell_base: '251.72', sell_adjustments: ['-4'], freight_rate: '12.46', shown_balance: '10827600',
    })
    expect(r.rows.find((x) => x.row === 5)!.data).toMatchObject({ depositor: 'PAYER ONE', reference: '12345678901', amount: '2000000', date: '2024-09-04' })
    expect(r.rows.find((x) => x.row === 6)!.data).toMatchObject({ amount: '-571660', date: '2024-09-05' })
    expect(r.rows.find((x) => x.row === 7)!.data).toMatchObject({ bank: 'RATE DIFFERENCE ADJUSTED', date: '2024-09-06' })
    expect(r.rows.find((x) => x.row === 8)!.data).toMatchObject({ note: 'NEW BUY DISC RS=6/- & SELL', depositor: 'PAYER TWO' })
  })

  test('flags the row where the sheet balance goes wrong, once', async () => {
    const r = await read(vendorLedger)
    expect(r.rows.find((x) => x.row === 8)!.problems).toEqual(['Balance differs from the sheet by -100000 from this row.'])
    expect(r.rows.find((x) => x.row === 9)!.problems).toEqual([])
    expect(r.summary!.problemRows).toBe(1)
  })

  test('collects names, tally notes, and the lines above the headings and after the totals', async () => {
    const s = (await read(vendorLedger)).summary!
    expect(s.names).toEqual([
      { name: 'PAYER ONE', role: 'paid by', count: 2 },
      { name: 'TEST', role: 'this vendor', count: 1 },
      { name: 'CUST A', role: 'customer', count: 1 },
      { name: 'PAYER TWO', role: 'paid by', count: 1 },
    ])
    expect(s.tallies).toEqual([{ row: 4, text: 'TALLY OK 5-SEP' }])
    expect(s.above).toEqual([{ row: 1, text: 'A: TEST OIL (PVT) LTD | Y: =Y10+5000 8,105,000' }])
    expect(s.footer.map((x) => x.row)).toEqual([10, 11])
  })

  test('a load with no quantity is kept, valued at zero, and flagged', async () => {
    const r = await read((wb) => {
      vendorLedger(wb)
      const ws = wb.getWorksheet('TEST')!
      ws.spliceRows(5, 0, [])
      put(ws, 5, { B: day('2024-09-02'), D: 'XYZ-9', H: 'TEST', J: 250, L: 'CUST B', O: 251, Y: f('+Y4+K5-W5', '  10,827,600 ') })
    })
    const load = r.rows.find((x) => x.row === 5)!
    expect(load.kind).toBe('load')
    expect(load.problems).toEqual(['No loading quantity.', 'No delivered quantity.'])
    expect(r.summary!.closingComputed).toBe('8000000')
  })

  test('rows with only a date are kept as notes; bad dates and numbers are flagged', async () => {
    const r = await read((wb) => {
      vendorLedger(wb)
      const ws = wb.getWorksheet('TEST')!
      ws.spliceRows(10, 0, [], [])
      put(ws, 10, { B: day('2024-09-09'), Y: f('+Y9', '  8,100,000 ') })
      put(ws, 11, { S: 'PAYER ONE', W: 'abc', X: '31/31/24', Y: f('+Y10', '  8,100,000 ') })
    })
    expect(r.rows.find((x) => x.row === 10)).toMatchObject({ kind: 'note', problems: [] })
    expect(r.rows.find((x) => x.row === 11)!.problems).toEqual([
      'Amount is not a number: abc', 'Date is not a date: 31/31/24', 'No amount.', 'No date.',
    ])
  })

  test('a ledger missing a needed heading is skipped with the reason', async () => {
    const r = await read((wb) => {
      vendorLedger(wb)
      wb.getWorksheet('TEST')!.getCell('W2').value = 'Total'
    })
    expect(r.kind).toBe('skipped')
    expect(r.reason).toBe('Column headings not found: amount.')
  })
})

describe('customer ledger', () => {
  test('uses delivered qty x selling rate, and points out rates typed on the row below', async () => {
    const r = await read((wb) => {
      const ws = wb.addWorksheet('CUST ')
      put(ws, 1, { A: 'SHEIKH TEST' })
      put(ws, 2, { ...LEDGER_HEADS, L: 'Customer', Y: 'Net Receivable' })
      put(ws, 3, {
        A: 1, B: day('2022-12-20'), D: 'TLG-1', H: 'VENDOR B', I: 50000, J: f('209-1.04', '  207.96 '), L: 'SHEIKH TEST',
        N: 49990, O: f('209-0.74664', '  208.25 '), Y: f('+P3-W3', '  10,410,585 '),
      })
      put(ws, 4, { S: 'VENDOR A', T: 'HBL', U: 'ONLINE', V: 1, W: 410585, X: day('2022-12-21'), Y: f('+Y3+P4-W4', '  10,000,000 ') })
      put(ws, 5, { B: day('2022-12-22'), D: 'TLG-2', H: 'VENDOR A', I: 48000, L: 'SHEIKH TEST', N: 48000, Y: f('+Y4+P5-W5', '  10,000,000 ') })
      put(ws, 6, { J: f('255.5-4.5', '  251 '), O: f('256-1', '  255 '), S: 'VENDOR A', T: 'MBL', V: 1001, X: day('2022-12-23'), Y: f('+Y5+P6-W6', '  10,000,000 ') })
    })
    expect(r.kind).toBe('customer_ledger')
    expect(r.title).toBe('SHEIKH TEST')
    expect(r.summary!.opening).toBeNull()
    // 49,990 x 208.25336 = 10,410,585.4664, rounded to the paisa.
    expect(r.summary!.closingComputed).toBe('10000000.47')
    expect(r.rows.find((x) => x.row === 3)!.problems).toEqual([])
    expect(r.rows.find((x) => x.row === 5)!.problems).toContain('Rates look like they are on row 6.')
    expect(r.rows.find((x) => x.row === 6)!.problems).toContain('These rates look like they belong to the load on row 5.')
    expect(r.summary!.names.map((n) => `${n.role}:${n.name}`)).toEqual(['this customer:SHEIKH TEST', 'paid to:VENDOR A', 'vendor:VENDOR B', 'vendor:VENDOR A'])
  })
})

describe('bank sheets', () => {
  const heads = { B: 'Date', C: 'Particulars', D: 'Instrument #', E: 'Debit Amount', F: 'Credit Amount', G: 'Balance Amount' }
  test('a bank sheet: debit is money in, credit is money out', async () => {
    const r = await read((wb) => {
      const ws = wb.addWorksheet('HBL-1234')
      put(ws, 1, { B: 'RETRO FUELS' })
      put(ws, 6, heads)
      put(ws, 7, { B: day('2024-07-01'), C: 'OPENING BALANCE', E: 1000, G: f('+E7-F7', '  1,000 ') })
      put(ws, 8, { B: day('2024-07-02'), C: 'FROM CUSTOMER', D: 'IBFT', E: 5000, G: f('+G7+E8-F8', '  6,000 ') })
      put(ws, 9, { B: day('2024-07-03'), C: 'TO VENDOR', F: 2500, G: f('+G8+E9-F9', '  3,500 ') })
      put(ws, 10, { B: day('2024-07-04'), C: 'NOTE ONLY', G: f('+G9+E10-F10', '  3,000 ') })
    })
    expect(r.kind).toBe('bank')
    expect(r.title).toBe('HBL-1234')
    expect(r.rows.map((x) => x.kind)).toEqual(['opening', 'bank_entry', 'bank_entry', 'bank_entry'])
    expect(r.rows[1].data).toMatchObject({ date: '2024-07-02', particulars: 'FROM CUSTOMER', instrument: 'IBFT', money_in: '5000', money_out: null })
    expect(r.summary).toMatchObject({ opening: '1000', closingComputed: '3500', closingShown: '3000', difference: '500' })
    expect(r.rows[3].problems).toEqual(['No amount.', 'Balance differs from the sheet by 500 from this row.'])
  })

  test('the un-claimed sheet: credit adds, debit takes out', async () => {
    const r = await read((wb) => {
      const ws = wb.addWorksheet('UN-CLAIMED ')
      put(ws, 6, { ...heads, H: 'Bank Name' })
      put(ws, 7, { B: day('2024-07-01'), C: 'OPENING BALANCE', F: 6000, G: '  6,000 ' })
      put(ws, 8, { B: day('2024-07-02'), C: 'UNKNOWN DEPOSIT', F: 400, H: 'MCB', G: '  6,400 ' })
      put(ws, 9, { B: day('2024-07-03'), C: 'CLAIMED BY CUST A', E: 1000, H: 'MCB', G: '  5,400 ' })
    })
    expect(r.kind).toBe('unclaimed')
    expect(r.title).toBe('UN-CLAIMED')
    expect(r.summary).toMatchObject({ opening: '6000', closingComputed: '5400', difference: '0', problemRows: 0 })
    expect(r.rows[1].data).toMatchObject({ bank: 'MCB', money_in: '400' })
  })

  test('other sheets are skipped with the reason', async () => {
    const r = await read((wb) => put(wb.addWorksheet('MAIN'), 1, { A: 'SUMMARY', B: 5 }))
    expect(r.kind).toBe('skipped')
    expect(r.title).toBe('SUMMARY')
    expect(r.reason).toMatch(/^Not a ledger or bank sheet/)
  })
})

describe('heading check', () => {
  const usual = { A: 'Sr#', I: 'Loading Qty', W: 'Amount', AE: 'Loading Qty' }
  test('flags sheets that differ from the most common layout of their kind', () => {
    const d = headingDifferences([
      { id: 'a', kind: 'vendor_ledger', headings: usual },
      { id: 'b', kind: 'vendor_ledger', headings: { ...usual, A: 'SR #' } }, // same after tidying
      { id: 'c', kind: 'vendor_ledger', headings: { A: 'Sr#', I: 'Loading Qty', X: 'Amount', AF: 'Freight Rate' } },
      { id: 'd', kind: 'customer_ledger', headings: { A: 'Sr. No.' } }, // alone in its kind
      { id: 'e', kind: 'skipped', headings: null },
    ])
    expect([...d.keys()]).toEqual(['c'])
    expect(d.get('c')).toEqual({ missing: ['Loading Qty (AE)'], extra: ['Freight Rate (AF)'], moved: ['Amount (W → X)'] })
  })
})

describe('edge rows', () => {
  test('an opening row with only a balance, and a row with only an unreadable date', async () => {
    const r = await read((wb) => {
      const ws = wb.addWorksheet('V')
      put(ws, 2, LEDGER_HEADS)
      put(ws, 3, { Y: 500000 })
      put(ws, 4, { X: 'someday' })
      put(ws, 5, { S: 'PAYER', W: 100000, X: day('2024-09-01'), Y: f('+Y4+K5-W5', '  400,000 ') })
    })
    expect(r.rows.map((x) => [x.row, x.kind, x.problems])).toEqual([
      [3, 'opening', []], [4, 'note', ['Date is not a date: someday']], [5, 'payment', []],
    ])
    expect(r.summary).toMatchObject({ opening: '500000', closingComputed: '400000', difference: '0' })
  })
})
