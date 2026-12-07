import Link from 'next/link'
import { notFound } from 'next/navigation'
import { LISTS } from '@/lib/lists'
import { requireRole } from '@/lib/session'
import { createClient } from '@/lib/supabase/server'
import { ListForm } from './ListForm'

export default async function ListPage({ params, searchParams }: {
  params: Promise<{ list: string }>
  searchParams: Promise<{ edit?: string }>
}) {
  await requireRole('owner')
  const { list } = await params
  const { edit } = await searchParams
  const config = LISTS[list]
  if (!config) notFound()
  const supabase = await createClient()
  const columns = ['id', 'active', ...config.fields.map((f) => f.name)].join(', ')
  let query = supabase.from(config.table).select(columns).order(config.order)
  if (config.only) query = query.eq(config.only.column, config.only.value)
  const { data, error } = await query
  const rows = (data ?? []) as unknown as Record<string, string | boolean | null>[]
  const editing = edit ? rows.find((r) => r.id === edit) : undefined

  return (
    <>
      <div><Link href="/settings" className="back-link">← Rates and lists</Link></div>
      <section className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 style={{ fontSize: 15 }}>{editing ? `Change ${config.one}` : `Add a ${config.one}`}</h2>
        {config.note ? <p className="muted" style={{ margin: 0, fontSize: 13 }}>{config.note}</p> : null}
        <ListForm key={editing ? String(editing.id) : 'new'} list={list} item={editing} />
      </section>
      <section className="panel table-wrap">
        <div className="panel-head"><h2>{config.title}</h2><span className="muted" style={{ fontSize: 13 }}>{rows.length} in all</span></div>
        {error ? <div className="message message-error" style={{ margin: '0 18px 16px' }}>{error.message}</div> : null}
        <table>
          <thead>
            <tr>
              {config.fields.map((f) => <th key={f.name} className={f.name === 'notes' ? 'hide-phone' : undefined}>{f.label}</th>)}
              <th>Status</th>
              <th><span className="muted">Change</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={String(r.id)}>
                {config.fields.map((f) => (
                  <td key={f.name} className={[f.mono ? 'mono' : '', f.name === 'notes' ? 'hide-phone muted' : ''].join(' ')}
                    style={f.required && !f.options ? { fontWeight: 600 } : undefined}>
                    {f.options ? f.options.find((o) => o.value === r[f.name])?.label : String(r[f.name] ?? '')}
                  </td>
                ))}
                <td>{r.active ? <span className="pill pill-ok">In use</span> : <span className="pill">Switched off</span>}</td>
                <td><Link href={`/settings/lists/${list}?edit=${r.id}`} className="btn btn-small">Edit</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  )
}
