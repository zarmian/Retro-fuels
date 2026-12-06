import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from 'pg'
import { addLogin, asUser, asUserCommit, connect } from './helpers'

let db: Client
let owner: string
let accounts: string
let newcomer: string

beforeAll(async () => {
  db = await connect()
  owner = await addLogin(db, 'owner@test.local')
  accounts = await addLogin(db, 'accounts@test.local')
  newcomer = await addLogin(db, 'newcomer@test.local')
  // The first owner is set up directly in the database, as it will be on the live system.
  await db.query("insert into public.user_profiles (user_id, name, role) values ($1, 'Owner', 'owner')", [owner])
  await db.query("insert into public.user_profiles (user_id, name, role) values ($1, 'Accounts', 'accounts')", [accounts])
})

afterAll(async () => {
  await db.end()
})

describe('logins and roles', () => {
  it('lets the owner give a login a role, and stamps and audits it', async () => {
    await asUser(db, owner, async () => {
      await db.query("insert into public.user_profiles (user_id, name, role) values ($1, 'New', 'entry')", [newcomer])
      const p = await db.query('select created_by, updated_by, role from public.user_profiles where user_id = $1', [newcomer])
      expect(p.rows[0]).toEqual({ created_by: owner, updated_by: owner, role: 'entry' })
      const a = await db.query(
        "select action, user_id, after ->> 'role' as role, before from public.audit_log where table_name = 'user_profiles' and row_id = $1",
        [newcomer],
      )
      expect(a.rows).toEqual([{ action: 'insert', user_id: owner, role: 'entry', before: null }])
    })
  })

  it('records the row before and after a change', async () => {
    await asUser(db, owner, async () => {
      await db.query("update public.user_profiles set role = 'viewer' where user_id = $1", [accounts])
      const a = await db.query(
        "select before ->> 'role' as was, after ->> 'role' as now from public.audit_log where row_id = $1 and action = 'update'",
        [accounts],
      )
      expect(a.rows).toEqual([{ was: 'accounts', now: 'viewer' }])
    })
  })

  it('does not let anyone but the owner give out roles', async () => {
    await asUser(db, accounts, async () => {
      await expect(
        db.query("insert into public.user_profiles (user_id, name, role) values ($1, 'New', 'owner')", [newcomer]),
      ).rejects.toThrow(/row-level security/)
    })
    await asUser(db, accounts, async () => {
      const r = await db.query("update public.user_profiles set role = 'owner' where user_id = $1", [accounts])
      expect(r.rowCount).toBe(0)
    })
  })

  it('shows a user only their own profile, and the owner every profile', async () => {
    const mine = await asUser(db, accounts, () => db.query('select user_id from public.user_profiles'))
    expect(mine.rows.map((r) => r.user_id)).toEqual([accounts])
    const all = await asUser(db, owner, () => db.query('select user_id from public.user_profiles'))
    expect(all.rows.length).toBe(2)
  })

  it('gives a signed-out visitor nothing', async () => {
    await asUser(db, null, async () => {
      await expect(db.query('select * from public.user_profiles')).rejects.toThrow(/permission denied/)
    })
  })

  it('gives a login with no role nothing', async () => {
    const r = await asUser(db, newcomer, () => db.query('select app.my_role() as role'))
    expect(r.rows[0].role).toBeNull()
  })

  it('never deletes a profile', async () => {
    await asUser(db, owner, async () => {
      await expect(db.query('delete from public.user_profiles where user_id = $1', [accounts])).rejects.toThrow(
        /permission denied/,
      )
    })
  })

  it('keeps created_by when a row is changed', async () => {
    await asUser(db, owner, async () => {
      await db.query("update public.user_profiles set name = 'Accounts 2' where user_id = $1", [accounts])
      const r = await db.query('select created_by, updated_by from public.user_profiles where user_id = $1', [accounts])
      expect(r.rows[0]).toEqual({ created_by: null, updated_by: owner })
    })
  })

  it('switches off a login so it has no role', async () => {
    await asUser(db, owner, async () => {
      await db.query('update public.user_profiles set active = false where user_id = $1', [accounts])
      await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: accounts })])
      const r = await db.query('select app.my_role() as role')
      expect(r.rows[0].role).toBeNull()
    })
  })
})

describe('there is always an active owner', () => {
  it('refuses to demote or switch off the last owner', async () => {
    await expect(
      asUserCommit(db, owner, async () => {
        await db.query("update public.user_profiles set role = 'accounts' where user_id = $1", [owner])
      }),
    ).rejects.toThrow(/at least one active owner/)
    await expect(
      asUserCommit(db, owner, async () => {
        await db.query('update public.user_profiles set active = false where user_id = $1', [owner])
      }),
    ).rejects.toThrow(/at least one active owner/)
  })

  it('allows it when another owner remains', async () => {
    const second = await addLogin(db, 'second-owner@test.local')
    await asUserCommit(db, owner, async () => {
      await db.query("insert into public.user_profiles (user_id, name, role) values ($1, 'Second', 'owner')", [second])
      await db.query("update public.user_profiles set role = 'viewer' where user_id = $1", [owner])
    })
    const r = await db.query('select role from public.user_profiles where user_id = $1', [owner])
    expect(r.rows[0].role).toBe('viewer')
    // Put things back for the other tests.
    await db.query("update public.user_profiles set role = 'owner' where user_id = $1", [owner])
    await db.query('update public.user_profiles set active = false where user_id = $1', [second])
  })
})

describe('audit log', () => {
  it('can be read by the owner only', async () => {
    const o = await asUser(db, owner, () => db.query('select count(*)::int as n from public.audit_log'))
    expect(o.rows[0].n).toBeGreaterThan(0)
    const a = await asUser(db, accounts, () => db.query('select count(*)::int as n from public.audit_log'))
    expect(a.rows[0].n).toBe(0)
  })

  it('cannot be written or changed through the app', async () => {
    await asUser(db, owner, async () => {
      await expect(
        db.query("insert into public.audit_log (table_name, row_id, action) values ('x', 'y', 'insert')"),
      ).rejects.toThrow(/permission denied/)
    })
    await asUser(db, owner, async () => {
      await expect(db.query('delete from public.audit_log')).rejects.toThrow(/permission denied/)
    })
    await asUser(db, owner, async () => {
      await expect(db.query("update public.audit_log set action = 'delete'")).rejects.toThrow(/permission denied/)
    })
  })
})

describe('list of users', () => {
  it('shows the owner every login, including ones with no role yet', async () => {
    const r = await asUser(db, owner, () => db.query('select email, role from public.list_users()'))
    const byEmail = Object.fromEntries(r.rows.map((x) => [x.email, x.role]))
    expect(byEmail['owner@test.local']).toBe('owner')
    expect(byEmail['newcomer@test.local']).toBeNull()
  })

  it('is refused to anyone else', async () => {
    await asUser(db, accounts, async () => {
      await expect(db.query('select * from public.list_users()')).rejects.toThrow(/Only the owner/)
    })
  })
})
