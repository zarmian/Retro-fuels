import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from 'pg'
import { addLogin, asUser, connect } from './helpers'

let db: Client
let owner: string
let accounts: string
let entry: string
let noRole: string

beforeAll(async () => {
  db = await connect()
  owner = await addLogin(db, 'md-owner@test.local')
  accounts = await addLogin(db, 'md-accounts@test.local')
  entry = await addLogin(db, 'md-entry@test.local')
  noRole = await addLogin(db, 'md-norole@test.local')
  for (const [id, role] of [[owner, 'owner'], [accounts, 'accounts'], [entry, 'entry']]) {
    await db.query('insert into public.user_profiles (user_id, name, role) values ($1, $2, $3)', [id, role, role])
  }
})

afterAll(async () => {
  await db.end()
})

describe('starting lists', () => {
  it('has the products, places, bank accounts and defaults seen in the owner files', async () => {
    const r = await asUser(db, entry, async () => ({
      products: (await db.query('select code from public.products order by code')).rows.map((x) => x.code),
      origins: (await db.query('select count(*)::int as n from public.origins')).rows[0].n,
      destinations: (await db.query('select count(*)::int as n from public.destinations')).rows[0].n,
      banks: (await db.query("select count(*)::int as n from public.bank_accounts where kind = 'bank'")).rows[0].n,
      cash: (await db.query("select code from public.bank_accounts where kind = 'cash'")).rows.map((x) => x.code),
      creditDays: (await db.query("select value::int as v from public.app_settings where key = 'default_credit_days'")).rows[0].v,
    }))
    expect(r).toEqual({ products: ['HSD', 'PMG'], origins: 3, destinations: 7, banks: 11, cash: ['CASH IN HAND'], creditDays: 7 })
  })

  it('cannot be read without a role', async () => {
    const r = await asUser(db, noRole, () => db.query('select * from public.products'))
    expect(r.rows).toEqual([])
    await asUser(db, null, async () => {
      await expect(db.query('select * from public.products')).rejects.toThrow(/permission denied/)
    })
  })
})

describe('freight settings by date', () => {
  const at = (method: string, key: string, on: string) =>
    asUser(db, entry, async () => {
      const r = await db.query('select value::float as value, base from public.rate_setting($1, $2, $3)', [method, key, on])
      return r.rows[0]
    })

  it('customer method uses the old rates before 5 July 2023 (example D, 20 Dec 2022)', async () => {
    expect(await at('customer', 'commission', '2022-12-20')).toEqual({ value: 8, base: 'freight' })
    expect(await at('customer', 'wht', '2022-12-20')).toEqual({ value: 3.5, base: 'freight' })
    expect(await at('customer', 'sales_tax', '2022-12-20')).toEqual({ value: 0, base: 'freight' })
  })

  it('customer method uses the new rates from 5 July 2023 (example E)', async () => {
    expect(await at('customer', 'sales_tax', '2023-07-05')).toEqual({ value: 15, base: 'freight' })
    expect(await at('customer', 'commission', '2023-07-05')).toEqual({ value: 8, base: 'freight_plus_sales_tax' })
    expect(await at('customer', 'wht', '2023-07-05')).toEqual({ value: 2.5, base: 'freight_plus_sales_tax' })
    expect(await at('customer', 'wht', '2023-07-04')).toEqual({ value: 3.5, base: 'freight' })
  })

  it('keeps the vendor method separate (example F)', async () => {
    expect(await at('vendor', 'wht', '2024-09-01')).toEqual({ value: 2, base: 'freight_plus_sales_tax' })
    expect(await at('vendor', 'sales_tax_share', '2024-09-01')).toEqual({ value: 50, base: 'sales_tax' })
    expect(await at('vendor', 'commission', '2024-09-01')).toBeUndefined()
  })

  it('lets the owner add a change that starts on a date, leaving earlier dates alone', async () => {
    await asUser(db, owner, async () => {
      await db.query(
        "insert into public.rate_settings (method, key, base, value, effective_from) values ('customer', 'wht', 'freight_plus_sales_tax', 3, '2025-01-01')",
      )
      const before = await db.query("select value::float as v from public.rate_setting('customer', 'wht', '2024-12-31')")
      const after = await db.query("select value::float as v from public.rate_setting('customer', 'wht', '2025-01-01')")
      expect([before.rows[0].v, after.rows[0].v]).toEqual([2.5, 3])
    })
  })

  it('refuses two values for the same setting on the same date', async () => {
    await asUser(db, owner, async () => {
      await expect(
        db.query(
          "insert into public.rate_settings (method, key, base, value, effective_from) values ('customer', 'wht', 'freight', 9, null)",
        ),
      ).rejects.toThrow(/duplicate key/)
    })
  })

  it('does not let anyone but the owner change settings', async () => {
    await asUser(db, accounts, async () => {
      await expect(
        db.query("insert into public.rate_settings (method, key, base, value, effective_from) values ('vendor', 'wht', 'freight', 1, '2030-01-01')"),
      ).rejects.toThrow(/row-level security/)
    })
    const r = await asUser(db, accounts, () =>
      db.query("update public.app_settings set value = 10 where key = 'default_credit_days'"),
    )
    expect(r.rowCount).toBe(0)
  })
})

describe('customers and vendors', () => {
  it('lets Accounts add a party that is both customer and vendor, and audits it', async () => {
    await asUser(db, accounts, async () => {
      const r = await db.query(
        "insert into public.parties (name, is_customer, is_vendor, credit_days_as_customer, credit_days_as_vendor, tags) values ('Hascol', true, true, 7, 7, '{GROUP}') returning id, created_by",
      )
      expect(r.rows[0].created_by).toBe(accounts)
      await db.query('reset role') // the audit log is for the owner's eyes; read it as the database
      const a = await db.query("select action, user_id from public.audit_log where table_name = 'parties' and row_id = $1", [r.rows[0].id])
      expect(a.rows).toEqual([{ action: 'insert', user_id: accounts }])
    })
  })

  it('does not let Entry or Viewer add customers', async () => {
    await asUser(db, entry, async () => {
      await expect(db.query("insert into public.parties (name, is_customer) values ('X', true)")).rejects.toThrow(/row-level security/)
    })
  })

  it('refuses a party that is neither customer nor vendor', async () => {
    await asUser(db, owner, async () => {
      await expect(db.query("insert into public.parties (name) values ('Nobody')")).rejects.toThrow(/check constraint/)
    })
  })

  it('refuses the same name twice, whatever the capitals and spaces', async () => {
    await asUser(db, owner, async () => {
      await db.query("insert into public.parties (name, is_customer) values ('Sheikh Azhar C/O Kh. Zahid', true)")
      await expect(
        db.query("insert into public.parties (name, is_customer) values (' sheikh azhar c/o kh. zahid', true)"),
      ).rejects.toThrow(/duplicate key/)
    })
  })

  it('keeps other spellings unique across all parties', async () => {
    await asUser(db, owner, async () => {
      const a = await db.query("insert into public.parties (name, is_customer) values ('Omar Mehdi', true) returning id")
      const b = await db.query("insert into public.parties (name, is_customer) values ('Soomro', true) returning id")
      await db.query("insert into public.party_aliases (party_id, alias) values ($1, 'OMER MEHDI')", [a.rows[0].id])
      await expect(
        db.query("insert into public.party_aliases (party_id, alias) values ($1, 'omer mehdi')", [b.rows[0].id]),
      ).rejects.toThrow(/duplicate key/)
    })
  })

  it('records a C/O party under another party, but not under itself', async () => {
    await asUser(db, owner, async () => {
      const main = await db.query("insert into public.parties (name, is_customer) values ('Kh. Zahid', true) returning id")
      const sub = await db.query(
        "insert into public.parties (name, is_customer, parent_party_id) values ('Sheikh Azhar', true, $1) returning id",
        [main.rows[0].id],
      )
      await expect(
        db.query('update public.parties set parent_party_id = id where id = $1', [sub.rows[0].id]),
      ).rejects.toThrow(/check constraint/)
    })
  })

  it('never deletes a party, tanker or bank account', async () => {
    for (const table of ['parties', 'tankers', 'bank_accounts', 'rate_settings']) {
      await asUser(db, owner, async () => {
        await expect(db.query(`delete from public.${table}`)).rejects.toThrow(/permission denied/)
      })
    }
  })
})

describe('lists', () => {
  it('lets the owner add a tanker and refuses the same registration twice', async () => {
    await asUser(db, owner, async () => {
      await db.query("insert into public.tankers (registration) values ('TLG-637')")
      await expect(db.query("insert into public.tankers (registration) values ('tlg-637 ')")).rejects.toThrow(/duplicate key/)
    })
  })

  it('does not let Accounts change the lists', async () => {
    await asUser(db, accounts, async () => {
      await expect(db.query("insert into public.tankers (registration) values ('JQ-0809')")).rejects.toThrow(/row-level security/)
    })
    const r = await asUser(db, accounts, () => db.query("update public.products set active = false where code = 'PMG'"))
    expect(r.rowCount).toBe(0)
  })
})
