// The import holding area: owner only, safe to retry, and a run is deleted with all it holds.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from 'pg'
import { addLogin, connect } from './helpers'

let db: Client
const user: Record<string, string> = {}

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
const newRun = async () => (await as<{ id: string }>('owner', "insert into public.import_runs (name) values ('Test run') returning id"))[0].id
const newSheet = async (run: string, name = 'VENDOR A') => (await as<{ id: string }>('owner',
  `insert into public.import_sheets (run_id, file_name, file_size, sheet_name, position, kind, title, header_row, headings, summary, row_count)
   values ($1, 'LEDGERS.xlsx', 1234, $2, 1, 'vendor_ledger', 'TEST OIL', 2, '{"B":"Loading Date"}', '{"problemRows":1}', 2) returning id`,
  [run, name]))[0].id
const addRows = (who: string, sheet: string) => as(who,
  `insert into public.import_rows (sheet_id, row_no, kind, data, problems)
   values ($1, 3, 'opening', '{"balance":"100"}', '{}'), ($1, 4, 'load', '{"tanker":"ABC-1"}', '{"No loading quantity."}')
   on conflict do nothing`, [sheet])

beforeAll(async () => {
  db = await connect()
  for (const role of ['owner', 'accounts', 'entry', 'viewer']) {
    const id = await addLogin(db, `${role}@import.test`)
    await db.query('insert into public.user_profiles (user_id, name, role) values ($1, $2, $3)', [id, role, role])
    user[role] = id
  }
})
afterAll(async () => { await db.end() })

describe('import holding area', () => {
  it('the owner saves a run, its sheets and rows; saving the same rows again changes nothing', async () => {
    const run = await newRun()
    const sheet = await newSheet(run)
    await addRows('owner', sheet)
    await addRows('owner', sheet)
    const rows = await as<{ row_no: number; problems: string[] }>('owner', 'select row_no, problems from public.import_rows where sheet_id = $1 order by row_no', [sheet])
    expect(rows).toEqual([{ row_no: 3, problems: [] }, { row_no: 4, problems: ['No loading quantity.'] }])
    await as('owner', 'update public.import_sheets set done = true where id = $1', [sheet])
    const [s] = await as<{ done: boolean; created_by: string }>('owner', 'select done, created_by from public.import_sheets where id = $1', [sheet])
    expect(s).toEqual({ done: true, created_by: user.owner })
  })

  it('no other role can read or write it', async () => {
    const run = await newRun()
    const sheet = await newSheet(run)
    await addRows('owner', sheet)
    for (const who of ['accounts', 'entry', 'viewer']) {
      expect(await as(who, 'select * from public.import_runs')).toEqual([])
      expect(await as(who, 'select * from public.import_rows')).toEqual([])
      await expect(as(who, "insert into public.import_runs (name) values ('x')")).rejects.toThrow(/row-level security/)
      await expect(addRows(who, sheet)).rejects.toThrow(/row-level security/)
      expect(await as(who, 'delete from public.import_runs where id = $1 returning id', [run])).toEqual([])
    }
  })

  it('a sheet name appears once per file in a run', async () => {
    const run = await newRun()
    await newSheet(run)
    await expect(newSheet(run)).rejects.toThrow(/duplicate key/)
  })

  it('saved figures cannot be changed, only done', async () => {
    const run = await newRun()
    const sheet = await newSheet(run)
    await expect(as('owner', "update public.import_sheets set summary = '{}' where id = $1", [sheet])).rejects.toThrow(/permission denied/)
    await addRows('owner', sheet)
    await expect(as('owner', "update public.import_rows set data = '{}' where sheet_id = $1", [sheet])).rejects.toThrow(/permission denied/)
  })

  it('deleting a run deletes its sheets and rows, and the audit trail keeps the run', async () => {
    const run = await newRun()
    const sheet = await newSheet(run)
    await addRows('owner', sheet)
    await as('owner', 'delete from public.import_runs where id = $1', [run])
    expect((await db.query('select count(*)::int as n from public.import_sheets where run_id = $1', [run])).rows[0].n).toBe(0)
    expect((await db.query('select count(*)::int as n from public.import_rows where sheet_id = $1', [sheet])).rows[0].n).toBe(0)
    const audit = await db.query("select action from public.audit_log where table_name = 'import_runs' and row_id = $1 order by id", [run])
    expect(audit.rows.map((r) => r.action)).toEqual(['insert', 'delete'])
  })
})
