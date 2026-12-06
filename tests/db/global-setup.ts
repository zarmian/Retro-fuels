// Starts a throwaway Postgres, loads the Supabase stub and every migration, and shares its address with the tests.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from 'pg'
import type { TestProject } from 'vitest/node'

function pgBin(name: string): string {
  const root = '/usr/lib/postgresql'
  if (existsSync(root)) {
    const versions = readdirSync(root).sort((a, b) => Number(b) - Number(a))
    for (const v of versions) {
      const p = join(root, v, 'bin', name)
      if (existsSync(p)) return p
    }
  }
  return name
}

export default async function setup(project: TestProject) {
  const dir = mkdtempSync(join(tmpdir(), 'retro-pg-'))
  const data = join(dir, 'data')
  const port = 54000 + Math.floor(Math.random() * 1000)
  const asPostgres = process.getuid?.() === 0 ? ['-u', 'postgres'] : []
  const run = (cmd: string, args: string[]) =>
    asPostgres.length
      ? execFileSync('runuser', [...asPostgres, '--', cmd, ...args], { stdio: 'pipe' })
      : execFileSync(cmd, args, { stdio: 'pipe' })

  if (asPostgres.length) execFileSync('chown', ['postgres', dir])
  run(pgBin('initdb'), ['-D', data, '-U', 'postgres', '--auth=trust', '-E', 'UTF8'])
  run(pgBin('pg_ctl'), ['-D', data, '-l', join(dir, 'log'), '-o', `-p ${port} -k ${dir} -c listen_addresses=''`, '-w', 'start'])

  // Build a template database once; each test file gets its own copy of it (see helpers.connect).
  const admin = new Client({ host: dir, port, user: 'postgres', database: 'postgres' })
  await admin.connect()
  await admin.query('create database template_retro')
  await admin.end()
  const client = new Client({ host: dir, port, user: 'postgres', database: 'template_retro' })
  await client.connect()
  await client.query(readFileSync(join(import.meta.dirname, 'supabase-stub.sql'), 'utf8'))
  const migrations = join(import.meta.dirname, '..', '..', 'supabase', 'migrations')
  for (const f of readdirSync(migrations).filter((f) => f.endsWith('.sql')).sort()) {
    await client.query(readFileSync(join(migrations, f), 'utf8'))
  }
  await client.end()

  project.provide('pg', { host: dir, port })

  return () => {
    run(pgBin('pg_ctl'), ['-D', data, '-m', 'immediate', 'stop'])
    rmSync(dir, { recursive: true, force: true })
  }
}

declare module 'vitest' {
  export interface ProvidedContext {
    pg: { host: string; port: number }
  }
}
