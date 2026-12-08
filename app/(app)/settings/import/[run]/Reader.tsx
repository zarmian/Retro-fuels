'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { formatPlain } from '@/lib/format'
import { stageFiles, type Progress } from '@/lib/import/stage'
import { createClient } from '@/lib/supabase/browser'

export function Reader({ runId }: { runId: string }) {
  const router = useRouter()
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [finished, setFinished] = useState(false)

  useEffect(() => {
    if (!busy) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [busy])

  async function run() {
    setBusy(true); setError(null); setFinished(false)
    try {
      await stageFiles(createClient(), runId, files, setProgress)
      setFinished(true)
    } catch (e) {
      setError(`${e instanceof Error ? e.message : String(e)} Choose the same files and press Read again to carry on from here.`)
    } finally {
      setBusy(false)
      router.refresh()
    }
  }

  const mb = files.reduce((n, f) => n + f.size, 0) / 1048576
  return (
    <div className="form">
      {error ? <div role="alert" className="message message-error">{error}</div> : null}
      {finished ? <div role="status" className="message message-ok">All sheets read.</div> : null}
      <div className="form-row">
        <div className="field">
          <label htmlFor="import-files">Excel files (.xlsx)</label>
          <input id="import-files" type="file" multiple accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            disabled={busy} onChange={(e) => setFiles([...(e.target.files ?? [])])} />
          <div className="hint">
            {files.length ? `${files.length} file${files.length > 1 ? 's' : ''}, ${mb.toFixed(1)} MB.` : 'Choose one or more files.'} Keep this page open while it reads.
          </div>
        </div>
        <div style={{ flex: 'none' }}>
          <button type="button" className="btn-main" disabled={busy || !files.length} onClick={run}>{busy ? 'Reading' : 'Read'}</button>
        </div>
      </div>
      {busy && progress ? (
        <div role="status" className="message">
          File {progress.fileNo} of {progress.files}: {progress.file}. Sheet {progress.sheetNo} of {progress.sheets}: {progress.sheet}.
          {' '}{formatPlain(progress.saved)} of {formatPlain(progress.rows)} rows saved.
        </div>
      ) : null}
    </div>
  )
}
