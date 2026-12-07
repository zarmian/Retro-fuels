// The live totals on the load form must match the database. Figures from handover section 14.
import { describe, expect, it } from 'vitest'
import { computeLoad, formatMoney, formatQty, formatRate, parseAdjustments, parseDec, round, toPlain } from '../lib/money'

const plain = (d: ReturnType<typeof parseDec>) => (d ? toPlain(d) : null)

describe('money sums', () => {
  it('A: 50,000 L, 260.94 - 3 - 10.2 against 250.78', () => {
    const f = computeLoad({ loadingQty: '50,000', purchaseBase: '260.94', purchaseAdjustments: '-3 -10.2', deliveredQty: '50000', sellBase: '250.78', sellAdjustments: '' })
    expect([plain(f.purchasingRate), plain(f.totalPayable), plain(f.totalReceivable), plain(f.shortageQty), plain(f.rateGain)])
      .toEqual(['247.74', '12387000', '12539000', '0', '152000'])
  })

  it('B: sold at 250.78 - 1 + 7.45', () => {
    const f = computeLoad({ loadingQty: '50000', purchaseBase: '247.74', purchaseAdjustments: '', deliveredQty: '50000', sellBase: '250.78', sellAdjustments: '-1 +7.45' })
    expect([plain(f.sellingRate), plain(f.totalReceivable), plain(f.rateGain)]).toEqual(['257.23', '12861500', '474500'])
  })

  it('C: 48,000 L at 250.63 - 3.25 against 250.78', () => {
    const f = computeLoad({ loadingQty: '48000', purchaseBase: '250.63', purchaseAdjustments: '-3.25', deliveredQty: '48000', sellBase: '250.78', sellAdjustments: '' })
    expect([plain(f.totalPayable), plain(f.totalReceivable), plain(f.rateGain)]).toEqual(['11874240', '12037440', '163200'])
  })

  it('D: 208.8 - 0.8352 and 208.88 - 0.62664, kept exact', () => {
    const f = computeLoad({ loadingQty: '50000', purchaseBase: '208.8', purchaseAdjustments: '-0.8352', deliveredQty: '50000', sellBase: '208.88', sellAdjustments: '-0.62664' })
    expect([plain(f.purchasingRate), plain(f.totalPayable), plain(f.sellingRate), plain(f.totalReceivable), plain(f.rateGain)])
      .toEqual(['207.9648', '10398240', '208.25336', '10412668', '14428'])
  })

  it('F: 40,000 L at 245.69 against 251.72', () => {
    const f = computeLoad({ loadingQty: '40000', purchaseBase: '245.69', purchaseAdjustments: '', deliveredQty: '40000', sellBase: '251.72', sellAdjustments: '' })
    expect([plain(f.totalPayable), plain(f.totalReceivable), plain(f.rateGain)]).toEqual(['9827600', '10068800', '241200'])
  })

  it('rounds each amount to the paisa, halves away from zero', () => {
    expect(toPlain(round(parseDec('616085.285')!, 2))).toBe('616085.29')
    expect(toPlain(round(parseDec('-0.005')!, 2))).toBe('-0.01')
    expect(toPlain(round(parseDec('20369.375')!, 2))).toBe('20369.38')
  })
})

describe('reading and showing figures', () => {
  it('reads adjustments as typed in Excel', () => {
    expect(parseAdjustments('-3 -10.2')).toEqual(['-3', '-10.2'])
    expect(parseAdjustments('-1+7.45')).toEqual(['-1', '7.45'])
    expect(parseAdjustments('  ')).toEqual([])
    expect(parseAdjustments('3')).toBeNull()
    expect(parseAdjustments('-3 abc')).toBeNull()
  })

  it('shows money to the paisa only when there are paisa', () => {
    expect(formatMoney('12387000.00')).toBe('12,387,000')
    expect(formatMoney('616085.28')).toBe('616,085.28')
    expect(formatMoney('616085.2')).toBe('616,085.20')
    expect(formatMoney(-700000)).toBe('-700,000')
  })

  it('shows rates to 2 decimals and litres in full', () => {
    expect(formatRate('207.964800')).toBe('207.96')
    expect(formatRate('257.23')).toBe('257.23')
    expect(formatQty('49950.000')).toBe('49,950')
  })
})
