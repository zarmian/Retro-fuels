// Step 4: bank and cash. Money in and out under a category, transfers, un-claimed deposits and matching.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from 'pg'
import { addLogin, connect } from './helpers'

let db: Client
const user: Record<string, string> = {}
const ref: Record<string, string> = {}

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
const saveEntry = async (who: string, p: Record<string, unknown>) =>
  (await as<{ id: string }>(who, 'select public.save_bank_entry($1::jsonb) as id', [JSON.stringify(p)]))[0].id
const savePayment = async (who: string, p: Record<string, unknown>) =>
  (await as<{ id: string }>(who, 'select public.save_payment($1::jsonb) as id', [JSON.stringify(p)]))[0].id
const bank = async (code: string) =>
  (await db.query(`select b.balance::text from public.bank_balances b join public.bank_accounts a on a.id = b.bank_account_id where a.code = $1`, [code])).rows[0].balance
const accountTotal = async (code: string) =>
  (await db.query(`select coalesce(sum(debit - credit), 0)::text as t from public.journal_lines l join public.accounts a on a.id = l.account_id where a.code = $1`, [code])).rows[0].t
const category = async (name: string) => (await db.query('select id from public.accounts where name = $1', [name])).rows[0].id

beforeAll(async () => {
  db = await connect()
  for (const role of ['owner', 'accounts', 'entry', 'viewer']) {
    const id = await addLogin(db, `${role}@bank.test`)
    await db.query('insert into public.user_profiles (user_id, name, role) values ($1, $2, $3)', [id, role, role])
    user[role] = id
  }
  for (const code of ['HBL-8555', 'MCB-7498', 'CASH IN HAND']) {
    ref[code] = (await db.query('select id from public.bank_accounts where code = $1', [code])).rows[0].id
  }
  ref.customer = (await db.query(
    "insert into public.parties (name, is_customer, credit_days_as_customer) values ('Soomro', true, 7) returning id",
  )).rows[0].id
})

afterAll(async () => {
  await db.end()
})

describe('categories', () => {
  it('has the main sheet headings as categories, including pumps, loans and salary', async () => {
    const r = await db.query('select name from public.accounts where not system and active order by name')
    const names = r.rows.map((x) => x.name)
    for (const n of ['Salary', 'Loan payable', 'Loan receivable', 'Investment in Al-Makkah pump', 'Bank charges', 'Personal expenses (withdrawal)']) {
      expect(names).toContain(n)
    }
  })

  it('lets the owner add a category, but not change a system account', async () => {
    await as('owner', "insert into public.accounts (name, type, section) values ('Pump rent', 'expense', 'Rate G/L, withdraw, comm & exp')")
    const r = await as('owner', "update public.accounts set name = 'x' where code = 'customer_receivable'")
    expect(r).toEqual([])
    expect((await db.query("select name from public.accounts where code = 'customer_receivable'")).rows[0].name).toBe('Receivable from customers')
    await expect(as('accounts', "insert into public.accounts (name, type) values ('Nope', 'expense')")).rejects.toThrow(/row-level security/)
  })
})

describe('bank entries', () => {
  it('money in and money out move the bank and the category', async () => {
    await saveEntry('accounts', { kind: 'in', entry_date: '2024-07-01', bank_account_id: ref['HBL-8555'], account_id: await category('Capital investment'), amount: '5000000', particulars: 'Farid Sb' })
    ref.salary = await saveEntry('accounts', { kind: 'out', entry_date: '2024-07-02', bank_account_id: ref['HBL-8555'], account_id: await category('Salary'), amount: '250000', instrument: 'CHQ 1001' })
    expect(await bank('HBL-8555')).toBe('4750000.00')
    const salary = (await db.query(
      `select sum(debit)::text as d from public.journal_lines l join public.accounts a on a.id = l.account_id where a.name = 'Salary'`,
    )).rows[0].d
    expect(salary).toBe('250000.00')
  })

  it('a transfer moves money between two Retro accounts, e.g. a petty cash top-up', async () => {
    ref.transfer = await saveEntry('accounts', { kind: 'transfer', entry_date: '2024-07-03', bank_account_id: ref['HBL-8555'], to_bank_account_id: ref['CASH IN HAND'], amount: '50000', instrument: 'CHQ 1002' })
    expect([await bank('HBL-8555'), await bank('CASH IN HAND')]).toEqual(['4700000.00', '50000.00'])
    await saveEntry('accounts', { kind: 'out', entry_date: '2024-07-04', bank_account_id: ref['CASH IN HAND'], account_id: await category('Staff entertainment'), amount: '3500' })
    expect(await bank('CASH IN HAND')).toBe('46500.00')
  })

  it('shows an account its entries with the running balance', async () => {
    const rows = await as<Record<string, string>>('viewer',
      'select entry_date::text, money_in::text, money_out::text, balance::text, particulars, instrument from public.bank_ledger($1)', [ref['HBL-8555']])
    expect(rows.map((r) => [r.entry_date, r.particulars, r.money_in, r.money_out, r.balance, r.instrument])).toEqual([
      ['2024-07-01', 'Capital investment · Farid Sb', '5000000.00', '0.00', '5000000.00', null],
      ['2024-07-02', 'Salary', '0.00', '250000.00', '4750000.00', 'CHQ 1001'],
      ['2024-07-03', 'Transfer to CASH IN HAND', '0.00', '50000.00', '4700000.00', 'CHQ 1002'],
    ])
  })

  it('reverses and reposts a changed entry, and voids by reversing', async () => {
    await saveEntry('accounts', { id: ref.salary, kind: 'out', entry_date: '2024-07-02', bank_account_id: ref['HBL-8555'], account_id: await category('Salary'), amount: '260000', instrument: 'CHQ 1001' })
    expect(await bank('HBL-8555')).toBe('4690000.00')
    await as('owner', "select public.void_bank_entry($1, 'Paid twice')", [ref.salary])
    expect(await bank('HBL-8555')).toBe('4950000.00')
  })

  it('is for Owner and Accounts only; only the Owner voids', async () => {
    await expect(saveEntry('entry', { kind: 'in' })).rejects.toThrow(/Only the Owner or Accounts can enter bank entries/)
    await expect(as('accounts', "select public.void_bank_entry($1, 'x')", [ref.transfer])).rejects.toThrow(/Only the Owner can void/)
  })

  it('refuses customer, vendor and bank control accounts as a category, and a transfer to the same account', async () => {
    const receivable = (await db.query("select id from public.accounts where code = 'customer_receivable'")).rows[0].id
    await expect(saveEntry('accounts', { kind: 'in', entry_date: '2024-07-05', bank_account_id: ref['HBL-8555'], account_id: receivable, amount: '1' }))
      .rejects.toThrow(/Choose what the money was for/)
    await expect(saveEntry('accounts', { kind: 'transfer', entry_date: '2024-07-05', bank_account_id: ref['HBL-8555'], to_bank_account_id: ref['HBL-8555'], amount: '1' }))
      .rejects.toThrow(/two different accounts/)
  })
})

describe('un-claimed deposits', () => {
  it('holds a deposit with no payer in suspense, inside the bank balance', async () => {
    const before = Number(await bank('MCB-7498'))
    ref.unclaimed = await savePayment('entry', {
      kind: 'unclaimed', payment_date: '2024-07-05', bank_account_id: ref['MCB-7498'], reference: '3168026', amount: '1000000',
    })
    expect(Number(await bank('MCB-7498')) - before).toBe(1000000)
    expect(await accountTotal('unclaimed_suspense')).toBe('-1000000.00')
  })

  it('moves to the customer ledger once matched: suspense cleared, customer credited, bank unchanged', async () => {
    const bankBefore = await bank('MCB-7498')
    await expect(as('entry', 'select public.match_unclaimed($1, $2)', [ref.unclaimed, ref.customer])).rejects.toThrow(/Only the Owner or Accounts/)
    await as('accounts', 'select public.match_unclaimed($1, $2)', [ref.unclaimed, ref.customer])
    expect(await bank('MCB-7498')).toBe(bankBefore)
    expect(await accountTotal('unclaimed_suspense')).toBe('0.00')
    const ledger = (await db.query("select entry_date::text, credit::text, other_party from public.party_ledger($1, 'customer')", [ref.customer])).rows
    expect(ledger).toEqual([{ entry_date: '2024-07-05', credit: '1000000.00', other_party: 'Retro Fuels' }])
    const p = (await db.query('select kind, matched_at is not null as matched, matched_by from public.payments where id = $1', [ref.unclaimed])).rows[0]
    expect(p).toEqual({ kind: 'customer_to_retro', matched: true, matched_by: user.accounts })
    await expect(as('accounts', 'select public.match_unclaimed($1, $2)', [ref.unclaimed, ref.customer])).rejects.toThrow(/no longer un-claimed/)
  })
})

describe('the books', () => {
  it('add up by account for the trial balance, and by party and bank for the main summary', async () => {
    const tb = await as<{ code: string; account_name: string; balance: string }>('viewer',
      "select code, account_name, balance::text from public.account_balances('2024-12-31', false)")
    const total = tb.reduce((t, r) => t + Number(r.balance), 0)
    expect(total).toBe(0)
    expect(tb.find((r) => r.account_name === 'Staff entertainment')?.balance).toBe('3500.00')
    const detail = await as<{ code: string; bank_code: string | null; party_name: string | null; balance: string }>('viewer',
      "select code, bank_code, party_name, balance::text from public.account_balances('2024-12-31', true) where code in ('bank_and_cash', 'customer_receivable')")
    expect(detail.find((r) => r.bank_code === 'MCB-7498')?.balance).toBe('1000000.00')
    expect(detail.find((r) => r.party_name === 'Soomro')?.balance).toBe('-1000000.00')
    const before = await as<{ n: number }>('viewer', "select count(*)::int as n from public.account_balances('2024-06-30', false)")
    expect(before[0].n).toBe(0)
  })

  it('give each ledger row a fixed number for reading long ledgers in pages', async () => {
    const rows = await as<{ seq: string }>('viewer', 'select seq::text from public.bank_ledger($1)', [ref['HBL-8555']])
    expect(rows.map((r) => r.seq)).toEqual(rows.map((_, i) => String(i + 1)))
  })

  it('still balance overall', async () => {
    const r = (await db.query('select sum(debit)::text as d, sum(credit)::text as c from public.journal_lines')).rows[0]
    expect(r.d).toBe(r.c)
  })
})
