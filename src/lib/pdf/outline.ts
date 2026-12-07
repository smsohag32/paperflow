import type { PDFDocument, PDFRef, PDFDict } from '@cantoo/pdf-lib'
import { loadPdfDoc, loadPdfLib, savePdf } from './pdflib'
import { closePdf, openPdf } from './pdfjs'

/**
 * Bookmarks (document outline): read the existing tree, detect headings to
 * suggest one, and write a new tree back into the PDF.
 */

export interface OutlineItem {
  id: string
  title: string
  /** Zero-based target page. */
  pageIndex: number
  children: OutlineItem[]
}

let seq = 0
export const newOutlineId = () => `ol-${Date.now().toString(36)}-${(seq++).toString(36)}`

/* ───────────────────────── Read ───────────────────────── */

export async function readOutline(data: Blob | ArrayBuffer | Uint8Array, password?: string): Promise<OutlineItem[]> {
  const pdf = await openPdf(data, { password })
  try {
    const raw = await pdf.getOutline()
    if (!raw) return []
    type RawItem = { title: string; dest: string | unknown[] | null; items: RawItem[] }
    const resolve = async (dest: RawItem['dest']): Promise<number> => {
      try {
        const explicit = typeof dest === 'string' ? await pdf.getDestination(dest) : dest
        if (!Array.isArray(explicit) || explicit.length === 0) return 0
        const target = explicit[0]
        if (typeof target === 'number') return target
        return await pdf.getPageIndex(target as Parameters<typeof pdf.getPageIndex>[0])
      } catch {
        return 0
      }
    }
    const walk = async (items: RawItem[]): Promise<OutlineItem[]> =>
      Promise.all(
        items.map(async (it) => ({
          id: newOutlineId(),
          title: it.title || 'Untitled',
          pageIndex: await resolve(it.dest),
          children: await walk(it.items ?? []),
        })),
      )
    return walk(raw as unknown as RawItem[])
  } finally {
    await closePdf(pdf)
  }
}

/* ───────────────────────── Detect headings ───────────────────────── */

interface Line {
  text: string
  size: number
  y: number
  page: number
}

/**
 * Suggest bookmarks from large-font lines. Works well for reports, theses and
 * e-books with real text; scanned PDFs need OCR first.
 */
export async function detectHeadings(
  data: Blob | ArrayBuffer | Uint8Array,
  opts: { password?: string; maxLevels?: number; onProgress?: (p: number) => void } = {},
): Promise<OutlineItem[]> {
  const pdf = await openPdf(data, { password: opts.password })
  const lines: Line[] = []
  const sizeWeight = new Map<number, number>()
  try {
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p)
      const tc = await page.getTextContent()
      let cur: Line | null = null
      for (const raw of tc.items) {
        if (!('str' in raw)) continue
        const str = raw.str
        const size = Math.round(Math.hypot(raw.transform[2], raw.transform[3]) * 2) / 2
        const y = raw.transform[5]
        if (!str.trim()) {
          if (raw.hasEOL && cur) {
            lines.push(cur)
            cur = null
          }
          continue
        }
        sizeWeight.set(size, (sizeWeight.get(size) ?? 0) + str.length)
        if (cur && Math.abs(cur.y - y) < size * 0.5 && Math.abs(cur.size - size) < 0.6) {
          cur.text += (cur.text.endsWith(' ') || str.startsWith(' ') ? '' : ' ') + str
        } else {
          if (cur) lines.push(cur)
          cur = { text: str, size, y, page: p - 1 }
        }
        if (raw.hasEOL && cur) {
          lines.push(cur)
          cur = null
        }
      }
      if (cur) lines.push(cur)
      page.cleanup()
      opts.onProgress?.(p / pdf.numPages)
    }
  } finally {
    await closePdf(pdf)
  }

  if (sizeWeight.size === 0) return []
  const body = [...sizeWeight.entries()].sort((a, b) => b[1] - a[1])[0][0]
  const candidates = lines
    .map((l) => ({ ...l, text: l.text.replace(/\s+/g, ' ').trim() }))
    .filter((l) => l.size >= body * 1.18 && l.text.length >= 2 && l.text.length <= 120 && /\p{L}/u.test(l.text))

  // Merge consecutive lines of the same heading (wrapped titles).
  const merged: Line[] = []
  for (const l of candidates) {
    const prev = merged[merged.length - 1]
    if (prev && prev.page === l.page && prev.size === l.size && prev.y - l.y < l.size * 1.6 && prev.y > l.y) {
      prev.text = `${prev.text} ${l.text}`
      prev.y = l.y
    } else merged.push({ ...l })
  }

  // Sizes that only appear on a cover page are usually the title: still keep them.
  const levels = [...new Set(merged.map((l) => l.size))].sort((a, b) => b - a).slice(0, opts.maxLevels ?? 3)
  const roots: OutlineItem[] = []
  const stack: { level: number; item: OutlineItem }[] = []
  for (const l of merged) {
    const level = levels.indexOf(l.size)
    if (level < 0) continue
    const item: OutlineItem = { id: newOutlineId(), title: l.text.slice(0, 120), pageIndex: l.page, children: [] }
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop()
    if (stack.length) stack[stack.length - 1].item.children.push(item)
    else roots.push(item)
    stack.push({ level, item })
  }
  return roots
}

/** One bookmark per page: handy for scanned documents. */
export function pageOutline(pageCount: number, label = 'Page'): OutlineItem[] {
  return Array.from({ length: pageCount }, (_, i) => ({
    id: newOutlineId(),
    title: `${label} ${i + 1}`,
    pageIndex: i,
    children: [],
  }))
}

/* ───────────────────────── Write ───────────────────────── */

export function countItems(items: OutlineItem[]): number {
  return items.reduce((n, it) => n + 1 + countItems(it.children), 0)
}

export async function writeOutline(
  data: Blob | ArrayBuffer | Uint8Array,
  items: OutlineItem[],
  opts: { password?: string; openPanel?: boolean } = {},
): Promise<Uint8Array> {
  const lib = await loadPdfLib()
  const { PDFName, PDFHexString, PDFNumber, PDFNull } = lib
  const doc: PDFDocument = await loadPdfDoc(data, { password: opts.password })
  const ctx = doc.context
  const pages = doc.getPages()
  const catalog = doc.catalog

  if (items.length === 0) {
    catalog.delete(PDFName.of('Outlines'))
    return savePdf(doc)
  }

  const rootRef = ctx.nextRef()
  const build = (list: OutlineItem[], parent: PDFRef): { first: PDFRef; last: PDFRef; count: number } => {
    const refs = list.map(() => ctx.nextRef())
    let total = 0
    list.forEach((it, i) => {
      const page = pages[Math.min(Math.max(0, it.pageIndex), pages.length - 1)]
      const dict: PDFDict = ctx.obj({}) as PDFDict
      dict.set(PDFName.of('Title'), PDFHexString.fromText(it.title || 'Untitled'))
      dict.set(PDFName.of('Parent'), parent)
      dict.set(PDFName.of('Dest'), ctx.obj([page.ref, PDFName.of('XYZ'), PDFNull, PDFNull, PDFNull]))
      if (i > 0) dict.set(PDFName.of('Prev'), refs[i - 1])
      if (i < list.length - 1) dict.set(PDFName.of('Next'), refs[i + 1])
      if (it.children.length) {
        const sub = build(it.children, refs[i])
        dict.set(PDFName.of('First'), sub.first)
        dict.set(PDFName.of('Last'), sub.last)
        // Positive count = open by default.
        dict.set(PDFName.of('Count'), PDFNumber.of(sub.count))
        total += sub.count
      }
      ctx.assign(refs[i], dict)
      total += 1
    })
    return { first: refs[0], last: refs[refs.length - 1], count: total }
  }

  const top = build(items, rootRef)
  ctx.assign(
    rootRef,
    ctx.obj({
      Type: 'Outlines',
      First: top.first,
      Last: top.last,
      Count: PDFNumber.of(top.count),
    }),
  )
  catalog.set(PDFName.of('Outlines'), rootRef)
  if (opts.openPanel ?? true) catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'))
  doc.setProducer('PaperFlow AI')
  return savePdf(doc)
}
