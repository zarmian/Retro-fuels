import pg, { Client } from 'pg'

// Dates come back as YYYY-MM-DD text, not as JavaScript dates in the machine's time zone.
pg.types.setTypeParser(1082, (v: string) => v)
import { inject } from 'vitest'

/** A fresh database with every migration applied, for one test file. */
export async function connect(): Promise<Client> {
  const { host, port } = inject('pg')
  const name = `t_${Math.random().toString(36).slice(2, 10)}`
  const admin = new Client({ host, port, user: 'postgres', database: 'postgres' })
  await admin.connect()
  await admin.query(`create database ${name} template template_retro`)
  await admin.end()
  const client = new Client({ host, port, user: 'postgres', database: name })
  await client.connect()
  return client
}

/** Adds a login (as Supabase Auth would) and returns its id. */
export async function addLogin(db: Client, email: string): Promise<string> {
  const r = await db.query('insert into auth.users (email) values ($1) returning id', [email])
  return r.rows[0].id
}

/** Runs fn as a signed-in user (role authenticated, with that user id), inside a transaction that is rolled back. */
export async function asUser<T>(db: Client, userId: string | null, fn: () => Promise<T>): Promise<T> {
  await db.query('begin')
  try {
    await db.query(`set local role ${userId ? 'authenticated' : 'anon'}`)
    await db.query("select set_config('request.jwt.claims', $1, true)", [
      userId ? JSON.stringify({ sub: userId, role: 'authenticated' }) : '',
    ])
    return await fn()
  } finally {
    await db.query('rollback')
  }
}

/** Like asUser, but commits, so deferred checks run. */
export async function asUserCommit(db: Client, userId: string, fn: () => Promise<void>): Promise<void> {
  await db.query('begin')
  try {
    await db.query('set local role authenticated')
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: 'authenticated' })])
    await fn()
    await db.query('commit')
  } catch (e) {
    await db.query('rollback')
    throw e
  }
}
