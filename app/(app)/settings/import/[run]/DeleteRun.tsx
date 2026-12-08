'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { createClient } from '@/lib/supabase/browser'

// Sheet by sheet, so a large import is never one long delete.
export function DeleteRun({ runId, sheetIds }: { runId: string; sheetIds: string[] }) {
  const router = useRouter()
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(0)
  const [error, setError] = useState<string | null>(null)

  async function remove() {
    setBusy(true); setError(null)
    const db = createClient()
    try {
      for (const [i, id] of sheetIds.entries()) {
        const { error: e } = await db.from('import_sheets').delete().eq('id', id)
        if (e) throw new Error(e.message)
        setDone(i + 1)
      }
      const { error: e } = await db.from('import_runs').delete().eq('id', runId)
      if (e) throw new Error(e.message)
      router.push('/settings/import')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }

  return (
    <div className="form">
      {error ? <div role="alert" className="message message-error">{error}</div> : null}
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
        <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} disabled={busy} /> Yes, delete this import
      </label>
      <div>
        <button type="button" className="btn" disabled={!sure || busy} onClick={remove}>
          {busy ? `Deleting, ${done} of ${sheetIds.length} sheets` : 'Delete'}
        </button>
      </div>
    </div>
  )
}
