// Step 3: loads, payments and the books. Figures are the worked examples in handover section 14.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from 'pg'
import { addLogin, connect } from './helpers'

let db: Client
const user: Record<string, string> = {}
const party: Record<string, string> = {}
const ref: Record<string, string> = {}

/** Runs one statement as a signed-in user and commits, so the balance check at commit runs too. */
async function as<T = Record<string, unknown>>(who: string, sql: string, params: unknown[] = []): Promise<T[]> {
  await db.query('begin')
  try {
    await db.query('set local role authenticated')
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user[who] })])
    const r = await db.query(sql, params)
    await db.query('commit')
    return r.rows as T[]
  } catch (e) {
    await db.query('rollback')
    throw e
  }
}

const saveLoad = async (who: string, load: Record<string, unknown>) =>
  (await as<{ id: string }>(who, 'select public.save_load($1::jsonb) as id', [JSON.stringify(load)]))[0].id
const savePayment = async (who: string, p: Record<string, unknown>) =>
  (await as<{ id: string }>(who, 'select public.save_payment($1::jsonb) as id', [JSON.stringify(p)]))[0].id
const load = async (id: string) => (await db.query('select * from public.loads where id = $1', [id])).rows[0]
const lines = async (entryId: string) =>
  (
    await db.query(
      `select a.code, p.name as party, l.debit::text, l.credit::text
       from public.journal_lines l join public.accounts a on a.id = l.account_id
       left join public.parties p on p.id = l.party_id
       where l.entry_id = $1 order by a.code`,
      [entryId],
    )
  ).rows
const balances = async (name: string) =>
  (
    await db.query(
      `select b.net_receivable::text, b.net_payable::text, b.overdue::text, b.due_next_7_days::text
       from public.party_balances b join public.parties p on p.id = b.party_id where p.name = $1`,
      [name],
    )
  ).rows[0]
const bankTotal = async () =>
  (await db.query(`select coalesce(sum(debit - credit), 0)::text as t from public.journal_lines l
    join public.accounts a on a.id = l.account_id where a.code = 'bank_and_cash'`)).rows[0].t

const trip = (over: Record<string, unknown> = {}) => ({
  tanker: 'TLG-637', product_id: ref.PMG, origin_id: ref.PQ, destination_id: ref.Chakpirana, ...over,
})

beforeAll(async () => {
  db = await connect()
  for (const role of ['owner', 'accounts', 'entry', 'viewer']) {
    user[role] = await (async () => {
      const id = await addLogin(db, `${role}@lp.test`)
      await db.query('insert into public.user_profiles (user_id, name, role) values ($1, $2, $3)', [id, role, role])
      return id
    })()
  }
  for (const [name, isCustomer, isVendor] of [
    ['Euro Oil (Pvt) Ltd', false, true],
    ['Hascol', false, true],
    ['Bakri', false, true],
    ['Sheikh Azhar C/O Kh. Zahid', true, false],
    ['Malik Munir Pakpattan', true, false],
  ] as const) {
    const r = await db.query(
      `insert into public.parties (name, is_customer, is_vendor, credit_days_as_customer, credit_days_as_vendor)
       values ($1, $2, $3, case when $2 then 7 end, case when $3 then 7 end) returning id`,
      [name, isCustomer, isVendor],
    )
    party[name.split(' ')[0]] = r.rows[0].id
  }
  ref.PMG = (await db.query("select id from public.products where code = 'PMG'")).rows[0].id
  ref.PQ = (await db.query("select id from public.origins where name = 'PQ'")).rows[0].id
  ref.Chakpirana = (await db.query("select id from public.destinations where name = 'Chakpirana'")).rows[0].id
  ref.Vehari = (await db.query("select id from public.destinations where name = 'Vehari'")).rows[0].id
  ref.HBL = (await db.query("select id from public.bank_accounts where code = 'HBL-8555'")).rows[0].id
})

afterAll(async () => {
  await db.end()
})

describe('worked examples (handover section 14)', () => {
  it('A: Sheikh Azhar, 22 Jun 2024, TLG-637, Euro, rate typed as 260.94 - 3 - 10.2', async () => {
    const id = await saveLoad('entry', {
      ...trip(), loading_date: '2024-06-22', reporting_date: '2024-06-25',
      vendor_id: party.Euro, loading_qty: '50000', purchase_base: '260.94', purchase_adjustments: ['-3', '-10.2'],
      customer_id: party.Sheikh, delivered_qty: '50000', sell_base: '250.78',
    })
    ref.A = id
    const l = await load(id)
    expect({
      rate: l.purchasing_rate, payable: l.total_payable, receivable: l.total_receivable, shortage: l.shortage_qty,
      gain: l.rate_gain, due: l.customer_due_date, status: l.status,
    }).toEqual({
      rate: '247.740000', payable: '12387000.00', receivable: '12539000.00', shortage: '0.000',
      gain: '152000.00', due: '2024-07-02', status: 'posted',
    })
    expect(l.gain_per_litre).toBe('3.040000')
    expect(await lines(l.journal_entry_id)).toEqual([
      { code: 'customer_receivable', party: 'Sheikh Azhar C/O Kh. Zahid', debit: '12539000.00', credit: '0.00' },
      { code: 'rate_gain', party: null, debit: '0.00', credit: '152000.00' },
      { code: 'vendor_payable', party: 'Euro Oil (Pvt) Ltd', debit: '0.00', credit: '12387000.00' },
    ])
  })

  it('C: Sheikh Azhar, 23 Jun 2024, TLZ-937, Hascol, 48,000 L at 250.63 - 3.25', async () => {
    const id = await saveLoad('entry', {
      ...trip({ tanker: 'TLZ-937' }), loading_date: '2024-06-23', reporting_date: '2024-06-25',
      vendor_id: party.Hascol, loading_qty: '48000', purchase_base: '250.63', purchase_adjustments: ['-3.25'],
      customer_id: party.Sheikh, delivered_qty: '48000', sell_base: '250.78',
    })
    ref.C = id
    const l = await load(id)
    expect([l.purchasing_rate, l.total_payable, l.total_receivable, l.rate_gain]).toEqual([
      '247.380000', '11874240.00', '12037440.00', '163200.00',
    ])
  })

  it('H: Sheikh Azhar pays Euro 700,000 directly (MBL, ONLINE, 822317, 26 Jun 2024): both ledgers fall, no bank moves', async () => {
    const bankBefore = await bankTotal()
    const before = { azhar: await balances('Sheikh Azhar C/O Kh. Zahid'), euro: await balances('Euro Oil (Pvt) Ltd') }
    ref.H = await savePayment('entry', {
      kind: 'customer_to_vendor', payment_date: '2024-06-26', customer_id: party.Sheikh, vendor_id: party.Euro,
      counter_bank: 'MBL', mode: 'ONLINE', reference: '822317', amount: '700000',
    })
    const after = { azhar: await balances('Sheikh Azhar C/O Kh. Zahid'), euro: await balances('Euro Oil (Pvt) Ltd') }
    expect(Number(before.azhar.net_receivable) - Number(after.azhar.net_receivable)).toBe(700000)
    expect(Number(before.euro.net_payable) - Number(after.euro.net_payable)).toBe(700000)
    expect(await bankTotal()).toBe(bankBefore)
  })

  it('B: Sheikh Azhar, 28 Jun 2024, sold at 250.78 - 1 + 7.45 = 257.23', async () => {
    const id = await saveLoad('entry', {
      ...trip(), loading_date: '2024-06-28', vendor_id: party.Euro, loading_qty: '50000',
      purchase_base: '247.74', customer_id: party.Sheikh, delivered_qty: '50000',
      sell_base: '250.78', sell_adjustments: ['-1', '+7.45'],
    })
    ref.B = id
    const l = await load(id)
    expect([l.selling_rate, l.total_payable, l.total_receivable, l.rate_gain, l.customer_due_date]).toEqual([
      '257.230000', '12387000.00', '12861500.00', '474500.00', null,
    ])
  })

  it('D: Bakri, 20 Dec 2022, rates typed as 208.8 - 0.8352 and 208.88 - 0.62664', async () => {
    const id = await saveLoad('accounts', {
      ...trip(), loading_date: '2022-12-20', vendor_id: party.Bakri, loading_qty: '50000',
      purchase_base: '208.8', purchase_adjustments: ['-0.8352'],
      customer_id: party.Sheikh, delivered_qty: '50000', sell_base: '208.88', sell_adjustments: ['-0.62664'],
    })
    const l = await load(id)
    expect([l.purchasing_rate, l.total_payable, l.selling_rate, l.total_receivable, l.rate_gain]).toEqual([
      '207.964800', '10398240.00', '208.253360', '10412668.00', '14428.00',
    ])
    // Keep the Azhar ledger to examples A, B, C and H for the checks below.
    await as('owner', "select public.void_load($1, 'Test of example D only')", [id])
  })

  it('F: Euro ledger, 1 Sep 2024, JQ-0809, PQ to Vehari, sold to Malik Munir', async () => {
    const id = await saveLoad('entry', {
      ...trip({ tanker: 'JQ-0809', destination_id: ref.Vehari }), loading_date: '2024-09-01', reporting_date: '2024-09-03',
      vendor_id: party.Euro, loading_qty: '40000', purchase_base: '245.69',
      customer_id: party.Malik, delivered_qty: '40000', sell_base: '251.72',
    })
    const l = await load(id)
    expect([l.total_payable, l.total_receivable, l.rate_gain, l.customer_due_date]).toEqual([
      '9827600.00', '10068800.00', '241200.00', '2024-09-10',
    ])
  })
})

describe('ledgers', () => {
  it('shows Sheikh Azhar one row per load or payment, with the running balance', async () => {
    const rows = await as<Record<string, string>>(
      'viewer',
      `select entry_date::text, source_type, tanker, other_party, debit::text, credit::text, balance::text, reference
       from public.party_ledger($1, 'customer')`,
      [party.Sheikh],
    )
    expect(rows.map((r) => [r.entry_date, r.source_type, r.debit, r.credit, r.balance])).toEqual([
      ['2024-06-22', 'load', '12539000.00', '0.00', '12539000.00'],
      ['2024-06-23', 'load', '12037440.00', '0.00', '24576440.00'],
      ['2024-06-26', 'payment', '0.00', '700000.00', '23876440.00'],
      ['2024-06-28', 'load', '12861500.00', '0.00', '36737940.00'],
    ])
    expect(rows[2]).toMatchObject({ other_party: 'Euro Oil (Pvt) Ltd', reference: '822317' })
  })

  it('shows Euro who paid it, and its payable balance', async () => {
    const rows = await as<Record<string, string>>(
      'viewer',
      `select entry_date::text, source_type, other_party, debit::text, credit::text, balance::text
       from public.party_ledger($1, 'vendor')`,
      [party.Euro],
    )
    expect(rows.map((r) => [r.entry_date, r.other_party, r.credit, r.debit, r.balance])).toEqual([
      ['2024-06-22', 'Sheikh Azhar C/O Kh. Zahid', '12387000.00', '0.00', '12387000.00'],
      ['2024-06-26', 'Sheikh Azhar C/O Kh. Zahid', '0.00', '700000.00', '11687000.00'],
      ['2024-06-28', 'Sheikh Azhar C/O Kh. Zahid', '12387000.00', '0.00', '24074000.00'],
      ['2024-09-01', 'Malik Munir Pakpattan', '9827600.00', '0.00', '33901600.00'],
    ])
  })

  it('sets payments against the oldest loads first and works out what is overdue', async () => {
    const rows = (
      await db.query(
        'select load_id, unpaid::text, pay_status, overdue from public.customer_load_status where customer_id = $1',
        [party.Sheikh],
      )
    ).rows
    const byLoad = Object.fromEntries(rows.map((r) => [r.load_id, [r.unpaid, r.pay_status, r.overdue]]))
    expect(byLoad[ref.A]).toEqual(['11839000.00', 'part_paid', true])
    expect(byLoad[ref.C]).toEqual(['12037440.00', 'unpaid', true])
    expect(byLoad[ref.B]).toEqual(['12861500.00', 'unpaid', false]) // not reported, so no due date yet
    expect(await balances('Sheikh Azhar C/O Kh. Zahid')).toEqual({
      net_receivable: '36737940.00', net_payable: '0', overdue: '23876440.00', due_next_7_days: '0',
    })
  })
})

describe('loads', () => {
  it('posts a shortage: customer pays for delivered litres, the shortage is charged to Shortages', async () => {
    const id = await saveLoad('entry', {
      ...trip({ tanker: 'TST-001' }), loading_date: '2024-07-01', vendor_id: party.Hascol, loading_qty: '50000',
      purchase_base: '248', customer_id: party.Malik, delivered_qty: '49950', sell_base: '250',
    })
    const l = await load(id)
    expect([l.shortage_qty, l.shortage_amount, l.total_receivable, l.rate_gain]).toEqual(['50.000', '12500.00', '12487500.00', '100000.00'])
    expect((await lines(l.journal_entry_id)).find((x) => x.code === 'shortages')).toMatchObject({ debit: '12500.00' })
  })

  it('puts a paisa left over by rounding into the rounding account, so the entry balances', async () => {
    const id = await saveLoad('entry', {
      ...trip({ tanker: 'TST-002' }), loading_date: '2024-07-01', vendor_id: party.Hascol, loading_qty: '48000.125',
      purchase_base: '247.111115', customer_id: party.Malik, delivered_qty: '47990.115', sell_base: '250.123457',
    })
    const l = await load(id)
    expect((await lines(l.journal_entry_id)).find((x) => x.code === 'rounding')).toMatchObject({ credit: '0.01' })
  })

  it('saves a load with no customer as unsold and posts nothing until it is sold', async () => {
    const before = await balances('Hascol')
    const id = await saveLoad('entry', {
      ...trip({ tanker: 'TST-003' }), loading_date: '2024-07-02', vendor_id: party.Hascol, loading_qty: '48000', purchase_base: '250',
    })
    let l = await load(id)
    expect([l.status, l.journal_entry_id, l.total_payable]).toEqual(['unsold', null, '12000000.00'])
    expect(await balances('Hascol')).toEqual(before)

    await saveLoad('entry', {
      id, ...trip({ tanker: 'TST-003' }), loading_date: '2024-07-02', vendor_id: party.Hascol, loading_qty: '48000',
      purchase_base: '250', customer_id: party.Malik, delivered_qty: '48000', sell_base: '252',
    })
    l = await load(id)
    expect(l.status).toBe('posted')
    expect(Number((await balances('Hascol')).net_payable) - Number(before.net_payable)).toBe(12000000)
  })

  it('reverses and reposts a changed load, and the ledger still shows it once', async () => {
    const before = await load(ref.A)
    await saveLoad('accounts', {
      id: ref.A, ...trip(), loading_date: '2024-06-22', reporting_date: '2024-06-25',
      vendor_id: party.Euro, loading_qty: '50000', purchase_base: '260.94', purchase_adjustments: ['-3', '-10.2'],
      customer_id: party.Sheikh, delivered_qty: '50000', sell_base: '251.78',
    })
    const after = await load(ref.A)
    expect(after.total_receivable).toBe('12589000.00')
    expect(after.journal_entry_id).not.toBe(before.journal_entry_id)
    const old = (await db.query('select status from public.journal_entries where id = $1', [before.journal_entry_id])).rows[0]
    expect(old.status).toBe('reversed')
    const rows = (await db.query("select source_id from public.party_ledger($1, 'customer') where source_id = $2", [party.Sheikh, ref.A])).rows
    expect(rows).toHaveLength(1)
    expect((await balances('Sheikh Azhar C/O Kh. Zahid')).net_receivable).toBe('36787940.00')
  })

  it('keeps the same entry when a posted load is saved with no change to its amounts', async () => {
    const before = await load(ref.C)
    await saveLoad('accounts', {
      id: ref.C, ...trip({ tanker: 'TLZ-937' }), loading_date: '2024-06-23', reporting_date: '2024-06-25',
      vendor_id: party.Hascol, loading_qty: '48000', purchase_base: '250.63', purchase_adjustments: ['-3.25'],
      customer_id: party.Sheikh, delivered_qty: '48000', sell_base: '250.78', notes: 'checked',
    })
    expect((await load(ref.C)).journal_entry_id).toBe(before.journal_entry_id)
  })

  it('lets only Owner or Accounts change a posted load, and only the Owner void one', async () => {
    await expect(
      saveLoad('entry', {
        id: ref.C, ...trip({ tanker: 'TLZ-937' }), loading_date: '2024-06-23', vendor_id: party.Hascol,
        loading_qty: '48000', purchase_base: '250', customer_id: party.Sheikh, delivered_qty: '48000', sell_base: '250',
      }),
    ).rejects.toThrow(/Only the Owner or Accounts/)
    await expect(as('accounts', "select public.void_load($1, 'x')", [ref.C])).rejects.toThrow(/Only the Owner can void/)
    await expect(as('owner', "select public.void_load($1, ' ')", [ref.C])).rejects.toThrow(/Give a reason/)
  })

  it('does not let a Viewer enter anything', async () => {
    await expect(saveLoad('viewer', { ...trip(), loading_date: '2024-07-01' })).rejects.toThrow(/cannot enter loads/)
    await expect(savePayment('viewer', { kind: 'customer_to_retro' })).rejects.toThrow(/cannot enter payments/)
  })

  it('says plainly what is missing', async () => {
    await expect(saveLoad('entry', { ...trip(), loading_date: '2024-07-01', vendor_id: party.Euro, loading_qty: '50000' }))
      .rejects.toThrow(/Enter the base price it was bought at/)
    await expect(saveLoad('entry', { ...trip(), loading_date: '2024-07-01', vendor_id: party.Euro, loading_qty: 'abc' }))
      .rejects.toThrow(/Loading qty must be a number/)
    await expect(saveLoad('entry', {
      ...trip(), loading_date: '2024-07-01', vendor_id: party.Euro, loading_qty: '50000', purchase_base: '250',
      customer_id: party.Sheikh, delivered_qty: '50000',
    })).rejects.toThrow(/Enter the base price it was sold at/)
    await expect(saveLoad('entry', {
      ...trip(), loading_date: '2024-07-01', vendor_id: party.Sheikh, loading_qty: '50000', purchase_base: '250',
    })).rejects.toThrow(/Choose the vendor/)
  })

  it('adds a new tanker to the list when its number is typed for the first time', async () => {
    const r = await db.query("select count(*)::int as n from public.tankers where registration in ('TLG-637', 'TLZ-937', 'JQ-0809')")
    expect(r.rows[0].n).toBe(3)
  })
})

describe('payments', () => {
  it('moves the bank when a customer pays into a Retro account, and when Retro pays a vendor', async () => {
    const bank0 = Number(await bankTotal())
    await savePayment('entry', {
      kind: 'customer_to_retro', payment_date: '2024-06-27', customer_id: party.Sheikh, bank_account_id: ref.HBL,
      mode: 'online', reference: '97833231', amount: '470000',
    })
    expect(Number(await bankTotal()) - bank0).toBe(470000)
    const euro0 = Number((await balances('Euro Oil (Pvt) Ltd')).net_payable)
    await savePayment('accounts', {
      kind: 'retro_to_vendor', payment_date: '2024-06-28', vendor_id: party.Euro, bank_account_id: ref.HBL,
      mode: 'RTGS', reference: '1798/14571943', amount: '400000',
    })
    expect(Number(await bankTotal()) - bank0).toBe(70000)
    expect(euro0 - Number((await balances('Euro Oil (Pvt) Ltd')).net_payable)).toBe(400000)
    const p = (await db.query("select reference, mode from public.payments where reference = '1798/14571943'")).rows[0]
    expect(p).toEqual({ reference: '1798/14571943', mode: 'RTGS' })
  })

  it('refuses a payment with a reference but no amount', async () => {
    await expect(savePayment('entry', {
      kind: 'customer_to_vendor', payment_date: '2024-07-02', customer_id: party.Sheikh, vendor_id: party.Euro,
      reference: '12525285', amount: '',
    })).rejects.toThrow(/Enter the amount/)
  })

  it('lets only Owner or Accounts change a payment; a change reverses and reposts', async () => {
    await expect(savePayment('entry', { id: ref.H, kind: 'customer_to_vendor' })).rejects.toThrow(/Only the Owner or Accounts/)
    await savePayment('accounts', {
      id: ref.H, kind: 'customer_to_vendor', payment_date: '2024-06-26', customer_id: party.Sheikh, vendor_id: party.Euro,
      counter_bank: 'MBL', mode: 'ONLINE', reference: '822317', amount: '750000',
    })
    const rows = (await db.query("select credit::text from public.party_ledger($1, 'customer') where source_id = $2", [party.Sheikh, ref.H])).rows
    expect(rows).toEqual([{ credit: '750000.00' }])
  })

  it('voids a payment by reversing it', async () => {
    const before = Number((await balances('Sheikh Azhar C/O Kh. Zahid')).net_receivable)
    await as('owner', "select public.void_payment($1, 'Entered twice')", [ref.H])
    expect(Number((await balances('Sheikh Azhar C/O Kh. Zahid')).net_receivable) - before).toBe(750000)
    const rows = (await db.query("select 1 from public.party_ledger($1, 'customer') where source_id = $2", [party.Sheikh, ref.H])).rows
    expect(rows).toHaveLength(0)
  })
})

describe('the books', () => {
  it('balance overall: total debits equal total credits', async () => {
    const r = (await db.query('select sum(debit)::text as d, sum(credit)::text as c from public.journal_lines')).rows[0]
    expect(r.d).toBe(r.c)
  })

  it('cannot be written or changed through the app', async () => {
    await expect(as('owner', 'delete from public.journal_lines')).rejects.toThrow(/permission denied/)
    await expect(as('owner', "update public.loads set total_payable = 1")).rejects.toThrow(/permission denied/)
    await expect(as('owner', "insert into public.payments (payment_date, kind, amount) values ('2024-01-01', 'customer_to_retro', 1)"))
      .rejects.toThrow(/permission denied/)
  })

  it('cannot be edited even directly in the database', async () => {
    await expect(db.query('update public.journal_lines set debit = debit + 1')).rejects.toThrow(/cannot be edited/)
    await expect(db.query('delete from public.journal_entries')).rejects.toThrow(/cannot be edited/)
  })

  it('refuses an entry that does not balance', async () => {
    await db.query('begin')
    const e = (await db.query("insert into public.journal_entries (entry_date, source_type, source_id) values ('2024-01-01', 'payment', gen_random_uuid()) returning id")).rows[0].id
    await db.query("select app.add_line($1, 'rate_gain', null, null, 5)", [e])
    await expect(db.query('commit')).rejects.toThrow(/does not balance/)
  })
})
