// Reads .xlsx workbooks one sheet at a time, in the browser or in Node, without loading the whole file.
// An .xlsx file is a zip of XML files; this reads the zip's table of contents, then only the parts it needs.

export type Source = { size: number; read(offset: number, length: number): Promise<Uint8Array> }
export type Cell = { v: string | number | boolean | null; f?: string }
export type SheetRow = { row: number; cells: Record<string, Cell> }
export type SheetInfo = { name: string; path: string }

/** A browser File or Blob as a source. */
export function blobSource(blob: Blob): Source {
  return { size: blob.size, read: async (o, n) => new Uint8Array(await blob.slice(o, o + n).arrayBuffer()) }
}

/** Bytes already in memory as a source (tests). */
export function bytesSource(bytes: Uint8Array): Source {
  return { size: bytes.length, read: async (o, n) => bytes.subarray(o, o + n) }
}

type Entry = { name: string; method: number; compressedSize: number; offset: number }

const u16 = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8)
const u32 = (b: Uint8Array, i: number) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0

async function readEntries(src: Source): Promise<Map<string, Entry>> {
  const tailLength = Math.min(src.size, 65557)
  const tail = await src.read(src.size - tailLength, tailLength)
  let eocd = -1
  for (let i = tail.length - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) throw new Error('This is not an .xlsx file (no zip directory found).')
  const count = u16(tail, eocd + 10)
  const cdSize = u32(tail, eocd + 12)
  const cdOffset = u32(tail, eocd + 16)
  if (cdOffset === 0xffffffff || count === 0xffff) throw new Error('This workbook is too large for this reader (over 4 GB).')
  const cd = await src.read(cdOffset, cdSize)
  const entries = new Map<string, Entry>()
  const decoder = new TextDecoder()
  for (let i = 0, n = 0; n < count; n++) {
    if (u32(cd, i) !== 0x02014b50) throw new Error('The workbook\'s zip directory is damaged.')
    const nameLength = u16(cd, i + 28), extraLength = u16(cd, i + 30), commentLength = u16(cd, i + 32)
    const name = decoder.decode(cd.subarray(i + 46, i + 46 + nameLength))
    entries.set(name, { name, method: u16(cd, i + 10), compressedSize: u32(cd, i + 20), offset: u32(cd, i + 42) })
    i += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function readText(src: Source, entries: Map<string, Entry>, name: string): Promise<string | null> {
  const e = entries.get(name)
  if (!e) return null
  const head = await src.read(e.offset, 30)
  if (u32(head, 0) !== 0x04034b50) throw new Error(`The part ${name} is damaged.`)
  const start = e.offset + 30 + u16(head, 26) + u16(head, 28)
  const raw = await src.read(start, e.compressedSize)
  const bytes = e.method === 0 ? raw : e.method === 8 ? await inflateRaw(raw) : null
  if (!bytes) throw new Error(`The part ${name} uses an unsupported compression.`)
  return new TextDecoder().decode(bytes)
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
export function unescapeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTITIES[e.toLowerCase()])
}
const attr = (attrs: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1]
const texts = (xml: string) => [...xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>|<t\b[^>]*\/>/g)].map((m) => unescapeXml(m[1] ?? '')).join('')

export function colToIndex(col: string): number {
  let n = 0
  for (const ch of col) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n
}

export class Workbook {
  private constructor(private src: Source, private entries: Map<string, Entry>, readonly sheets: SheetInfo[],
    private strings: string[], readonly date1904: boolean) {}

  static async open(src: Source): Promise<Workbook> {
    const entries = await readEntries(src)
    const wbXml = await readText(src, entries, 'xl/workbook.xml')
    if (!wbXml) throw new Error('This is not an Excel workbook (.xlsx).')
    const rels = (await readText(src, entries, 'xl/_rels/workbook.xml.rels')) ?? ''
    const targets = new Map([...rels.matchAll(/<Relationship\b([^>]*)\/?>/g)].map((m) => [attr(m[1], 'Id') ?? '', attr(m[1], 'Target') ?? '']))
    const sheets = [...wbXml.matchAll(/<sheet\b([^>]*)\/?>/g)].map((m) => {
      const target = targets.get(attr(m[1], 'r:id') ?? '') ?? ''
      const path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`
      return { name: unescapeXml(attr(m[1], 'name') ?? ''), path }
    })
    const sst = await readText(src, entries, 'xl/sharedStrings.xml')
    const strings = sst ? [...sst.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)].map((m) => texts(m[1] ?? '')) : []
    return new Workbook(src, entries, sheets, strings, /\bdate1904="(1|true)"/.test(wbXml))
  }

  /** Every non-empty row of one sheet, with each cell's value and formula (if any). */
  async readSheet(sheet: SheetInfo): Promise<SheetRow[]> {
    const xml = await readText(this.src, this.entries, sheet.path)
    if (xml === null) return []
    const shared = new Map<string, string>() // shared formula masters, by si
    const out: SheetRow[] = []
    for (const rm of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const rowNo = Number(attr(rm[1], 'r'))
      if (!rm[2]) continue
      const cells: Record<string, Cell> = {}
      for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(cm[1], 'r') ?? ''
        const col = ref.replace(/\d+$/, '')
        const type = attr(cm[1], 't')
        const inner = cm[2] ?? ''
        const vText = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1]
        let v: Cell['v'] = null
        if (type === 's') v = vText === undefined ? null : this.strings[Number(vText)] ?? null
        else if (type === 'inlineStr') v = texts(inner)
        else if (type === 'str' || type === 'e') v = vText === undefined ? null : unescapeXml(vText)
        else if (type === 'b') v = vText === '1'
        else v = vText === undefined || vText === '' ? null : Number(vText)
        const fm = /<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/.exec(inner)
        let f: string | undefined
        if (fm) {
          const si = attr(fm[1], 'si')
          if (fm[2]) { f = unescapeXml(fm[2]); if (si !== undefined) shared.set(si, f) } else if (si !== undefined) f = shared.get(si)
        }
        if (v === null && f === undefined) continue
        cells[col] = f === undefined ? { v } : { v, f }
      }
      if (Object.keys(cells).length) out.push({ row: rowNo, cells })
    }
    return out
  }

  /** An Excel date serial as YYYY-MM-DD. */
  serialToIso(serial: number): string {
    const ms = Math.round(serial * 86400000) + (this.date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30))
    return new Date(ms).toISOString().slice(0, 10)
  }
}
