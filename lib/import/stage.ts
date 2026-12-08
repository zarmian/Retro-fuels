// Reads workbooks in the browser and saves every sheet and row to the import holding area, in batches.
// Safe to run again with the same files: finished sheets are skipped and a half-saved sheet carries on.
import type { SupabaseClient } from '@supabase/supabase-js'
import { readSheet } from './sheets'
import { blobSource, Workbook } from './xlsx'

export const BATCH = 1000
export type Progress = { file: string; fileNo: number; files: number; sheet: string; sheetNo: number; sheets: number; saved: number; rows: number }

async function retry<T>(what: string, fn: () => PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  let last = ''
  for (let i = 0; i < 4; i++) {
    if (i) await new Promise((r) => setTimeout(r, 1000 * 2 ** i))
    try {
      const { data, error } = await fn()
      if (!error) return data
      last = error.message
      if (/row-level security|permission denied|duplicate key|violates/.test(last)) break // will not get better
    } catch (e) {
      last = e instanceof Error ? e.message : String(e)
    }
  }
  throw new Error(`${what}: ${last}`)
}

export async function stageFiles(db: SupabaseClient, runId: string, files: File[], onProgress: (p: Progress) => void) {
  for (const [fi, file] of files.entries()) {
    const wb = await Workbook.open(blobSource(file))
    for (const [si, sheet] of wb.sheets.entries()) {
      const at = { file: file.name, fileNo: fi + 1, files: files.length, sheet: sheet.name, sheetNo: si + 1, sheets: wb.sheets.length }
      const existing = await retry('Checking the sheet', () => db.from('import_sheets')
        .select('id, file_size, done, row_count').eq('run_id', runId).eq('file_name', file.name).eq('sheet_name', sheet.name).maybeSingle())
      if (existing && existing.file_size !== file.size) {
        throw new Error(`${file.name} is not the same file that was read before (its size has changed). Start a new import for it.`)
      }
      if (existing?.done) { onProgress({ ...at, saved: existing.row_count, rows: existing.row_count }); continue }

      const result = readSheet(await wb.readSheet(sheet), sheet.name, (n) => wb.serialToIso(n))
      const rows = result.rows
      onProgress({ ...at, saved: 0, rows: rows.length })
      const sheetId: string = existing?.id ?? (await retry('Saving the sheet', () => db.from('import_sheets').insert({
        run_id: runId, file_name: file.name, file_size: file.size, sheet_name: sheet.name, position: si + 1,
        kind: result.kind, title: result.title, header_row: result.headerRow, headings: result.headings,
        reason: result.reason ?? null, summary: result.summary, row_count: rows.length,
      }).select('id').single()))!.id

      // Batches are saved in row order, so everything up to the last saved row is already there.
      const last = await retry('Checking saved rows', () => db.from('import_rows')
        .select('row_no').eq('sheet_id', sheetId).order('row_no', { ascending: false }).limit(1).maybeSingle())
      let saved = last ? rows.findIndex((r) => r.row > last.row_no) : 0
      if (saved < 0) saved = rows.length
      while (saved < rows.length) {
        const batch = rows.slice(saved, saved + BATCH)
        await retry('Saving rows', () => db.from('import_rows').upsert(
          batch.map((r) => ({ sheet_id: sheetId, row_no: r.row, kind: r.kind, data: r.data, problems: r.problems })),
          { onConflict: 'sheet_id,row_no', ignoreDuplicates: true },
        ))
        saved += batch.length
        onProgress({ ...at, saved, rows: rows.length })
      }
      await retry('Finishing the sheet', () => db.from('import_sheets').update({ done: true }).eq('id', sheetId))
    }
  }
}
