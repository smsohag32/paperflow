import { degrees, rgb, StandardFonts } from '@cantoo/pdf-lib'
import { loadPdfDoc, savePdf } from './pdflib'
import { deletePages, extractPages, mergePdfs, rotatePages } from './ops'
import { parsePageRange } from './page-range'
import { fillForm } from './forms'
import { writeOutline, pageOutline } from './outline'
import { compressPdf, COMPRESSION_PRESETS } from './compress'
import { encryptPdf, stripMetadata, updateMetadata } from '@/lib/security/security'

/**
 * Workflows: an ordered list of PDF → PDF steps run in one go, on one merged
 * document or on each input file separately.
 */

export type WorkflowStep =
  | { kind: 'rotate'; degrees: 90 | 180 | 270; pages: string }
  | { kind: 'keepPages'; pages: string }
  | { kind: 'removePages'; pages: string }
  | { kind: 'reverse' }
  | { kind: 'pageNumbers'; position: 'bottom-center' | 'bottom-right' | 'top-right'; format: 'n' | 'n-of-total' | 'page-n'; startAt: number }
  | { kind: 'watermark'; text: string; opacity: number; size: number }
  | { kind: 'flattenForms' }
  | { kind: 'bookmarksPerPage' }
  | { kind: 'metadata'; title: string; author: string }
  | { kind: 'stripMetadata' }
  | { kind: 'compress'; preset: 'light' | 'balanced' | 'strong' | 'maximum'; grayscale: boolean }
  | { kind: 'protect'; password: string; allowPrinting: boolean }

export type StepKind = WorkflowStep['kind']

export const STEP_INFO: Record<StepKind, { label: string; description: string }> = {
  rotate: { label: 'Rotate pages', description: 'Turn all or some pages' },
  keepPages: { label: 'Keep only pages', description: 'e.g. 1-3, 5, odd' },
  removePages: { label: 'Remove pages', description: 'e.g. 1, last, even' },
  reverse: { label: 'Reverse page order', description: 'Last page first' },
  pageNumbers: { label: 'Add page numbers', description: 'Bottom or top, several formats' },
  watermark: { label: 'Text watermark', description: 'Diagonal text such as DRAFT or CONFIDENTIAL' },
  flattenForms: { label: 'Flatten forms', description: 'Lock form fields into the page' },
  bookmarksPerPage: { label: 'Bookmark every page', description: 'Adds a “Page N” outline' },
  metadata: { label: 'Set title & author', description: 'Document properties' },
  stripMetadata: { label: 'Remove metadata', description: 'Strip author, software, dates' },
  compress: { label: 'Compress', description: 'Make the file smaller' },
  protect: { label: 'Password protect', description: 'AES-256: always runs last' },
}

export function defaultStep(kind: StepKind): WorkflowStep {
  switch (kind) {
    case 'rotate':
      return { kind, degrees: 90, pages: 'all' }
    case 'keepPages':
      return { kind, pages: '1-' }
    case 'removePages':
      return { kind, pages: '1' }
    case 'pageNumbers':
      return { kind, position: 'bottom-center', format: 'n-of-total', startAt: 1 }
    case 'watermark':
      return { kind, text: 'CONFIDENTIAL', opacity: 0.15, size: 60 }
    case 'metadata':
      return { kind, title: '', author: '' }
    case 'compress':
      return { kind, preset: 'balanced', grayscale: false }
    case 'protect':
      return { kind, password: '', allowPrinting: true }
    default:
      return { kind } as WorkflowStep
  }
}

export interface Recipe {
  id: string
  name: string
  description?: string
  steps: WorkflowStep[]
  builtIn?: boolean
}

export const BUILT_IN_RECIPES: Recipe[] = [
  {
    id: 'email-ready',
    name: 'Email-ready',
    description: 'Compress and remove personal metadata before sending.',
    steps: [{ kind: 'stripMetadata' }, { kind: 'compress', preset: 'balanced', grayscale: false }],
    builtIn: true,
  },
  {
    id: 'secure-share',
    name: 'Secure share',
    description: 'Watermark, compress and lock with a password.',
    steps: [
      { kind: 'watermark', text: 'CONFIDENTIAL', opacity: 0.12, size: 60 },
      { kind: 'compress', preset: 'light', grayscale: false },
      { kind: 'protect', password: '', allowPrinting: true },
    ],
    builtIn: true,
  },
  {
    id: 'submission',
    name: 'Final submission',
    description: 'Flatten forms, number pages and add bookmarks.',
    steps: [
      { kind: 'flattenForms' },
      { kind: 'pageNumbers', position: 'bottom-center', format: 'n-of-total', startAt: 1 },
      { kind: 'bookmarksPerPage' },
    ],
    builtIn: true,
  },
  {
    id: 'smallest',
    name: 'Smallest possible',
    description: 'Grayscale + maximum compression (good for scans).',
    steps: [{ kind: 'stripMetadata' }, { kind: 'compress', preset: 'maximum', grayscale: true }],
    builtIn: true,
  },
]

/** Problems that would make a run fail, shown before running. */
export function validateSteps(steps: WorkflowStep[]): string[] {
  const errors: string[] = []
  if (!steps.length) errors.push('Add at least one step.')
  steps.forEach((s, i) => {
    const n = `Step ${i + 1} (${STEP_INFO[s.kind].label})`
    if (s.kind === 'protect' && !s.password) errors.push(`${n}: enter a password.`)
    if (s.kind === 'watermark' && !s.text.trim()) errors.push(`${n}: enter watermark text.`)
    if ((s.kind === 'keepPages' || s.kind === 'removePages') && !s.pages.trim()) errors.push(`${n}: enter pages.`)
  })
  return errors
}

/** Protect must be last: nothing can edit the file once it's encrypted. */
export function orderSteps(steps: WorkflowStep[]): WorkflowStep[] {
  return [...steps.filter((s) => s.kind !== 'protect'), ...steps.filter((s) => s.kind === 'protect')]
}

/** Helvetica only covers WinAnsi; drop anything it can't draw. */
function winAnsi(text: string) {
  return text.replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
}

async function addPageNumbers(bytes: Uint8Array, s: Extract<WorkflowStep, { kind: 'pageNumbers' }>) {
  const doc = await loadPdfDoc(bytes)
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = doc.getPages()
  const total = pages.length + s.startAt - 1
  pages.forEach((page, i) => {
    const n = i + s.startAt
    const label = s.format === 'n' ? `${n}` : s.format === 'page-n' ? `Page ${n}` : `${n} / ${total}`
    const size = 10
    const { width, height } = page.getSize()
    const { x: ox, y: oy } = page.getCropBox()
    const tw = font.widthOfTextAtSize(label, size)
    const x = s.position === 'bottom-center' ? ox + (width - tw) / 2 : ox + width - tw - 36
    const y = s.position === 'top-right' ? oy + height - 30 : oy + 22
    page.drawText(label, { x, y, size, font, color: rgb(0.25, 0.25, 0.28) })
  })
  return savePdf(doc)
}

async function addWatermark(bytes: Uint8Array, s: Extract<WorkflowStep, { kind: 'watermark' }>) {
  const text = winAnsi(s.text).trim()
  if (!text) throw new Error('Watermark text must use Latin characters.')
  const doc = await loadPdfDoc(bytes)
  const font = await doc.embedFont(StandardFonts.HelveticaBold)
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize()
    const { x: ox, y: oy } = page.getCropBox()
    const size = Math.min(s.size, (Math.hypot(width, height) * 0.8) / Math.max(1, text.length) / 0.6)
    const tw = font.widthOfTextAtSize(text, size)
    const angle = Math.atan2(height, width)
    // Centre the rotated text on the page.
    const cx = ox + width / 2
    const cy = oy + height / 2
    const x = cx - (Math.cos(angle) * tw) / 2 + (Math.sin(angle) * size) / 3
    const y = cy - (Math.sin(angle) * tw) / 2 - (Math.cos(angle) * size) / 3
    page.drawText(text, {
      x,
      y,
      size,
      font,
      color: rgb(0.5, 0.5, 0.55),
      opacity: s.opacity,
      rotate: degrees((angle * 180) / Math.PI),
    })
  }
  return savePdf(doc)
}

async function pageCountOf(bytes: Uint8Array) {
  return (await loadPdfDoc(bytes)).getPageCount()
}

async function runStep(bytes: Uint8Array, s: WorkflowStep, signal?: AbortSignal): Promise<Uint8Array> {
  switch (s.kind) {
    case 'rotate': {
      const count = await pageCountOf(bytes)
      const idx = s.pages.trim() === '' || s.pages.trim().toLowerCase() === 'all' ? [...Array(count).keys()] : parsePageRange(s.pages, count)
      return rotatePages(bytes, Object.fromEntries(idx.map((i) => [i, s.degrees])))
    }
    case 'keepPages': {
      const count = await pageCountOf(bytes)
      return extractPages(bytes, parsePageRange(s.pages, count))
    }
    case 'removePages': {
      const count = await pageCountOf(bytes)
      return deletePages(bytes, parsePageRange(s.pages, count))
    }
    case 'reverse': {
      const count = await pageCountOf(bytes)
      return extractPages(bytes, [...Array(count).keys()].reverse())
    }
    case 'pageNumbers':
      return addPageNumbers(bytes, s)
    case 'watermark':
      return addWatermark(bytes, s)
    case 'flattenForms':
      return fillForm(bytes, {}, { flatten: true })
    case 'bookmarksPerPage':
      return writeOutline(bytes, pageOutline(await pageCountOf(bytes)))
    case 'metadata':
      return updateMetadata(bytes, { title: s.title || undefined, author: s.author || undefined })
    case 'stripMetadata':
      return stripMetadata(bytes)
    case 'compress': {
      const p = COMPRESSION_PRESETS[s.preset]
      const res = await compressPdf(bytes, {
        preset: s.preset,
        imageQuality: p.imageQuality,
        dpi: p.dpi,
        colorMode: s.grayscale ? 'grayscale' : p.colorMode,
        stripMetadata: p.stripMetadata,
        signal,
      })
      // Never make a file bigger.
      return res.bytes.byteLength < bytes.byteLength ? res.bytes : bytes
    }
    case 'protect':
      return encryptPdf(bytes, { userPassword: s.password, allowPrinting: s.allowPrinting })
  }
}

export interface RunProgress {
  /** 0..1 over the whole run */
  progress: number
  label: string
}

/**
 * Run `steps` on the inputs. With `separately`, each file is processed on its
 * own and one output per input is returned; otherwise the inputs are merged first.
 */
export async function runWorkflow(
  inputs: File[],
  steps: WorkflowStep[],
  opts: { separately: boolean; signal?: AbortSignal; onProgress?: (p: RunProgress) => void },
): Promise<{ name: string; bytes: Uint8Array }[]> {
  const ordered = orderSteps(steps)
  const jobs: { name: string; load: () => Promise<Uint8Array> }[] = opts.separately
    ? inputs.map((f) => ({ name: f.name, load: async () => new Uint8Array(await f.arrayBuffer()) }))
    : [
        {
          name: inputs.length === 1 ? inputs[0].name : 'combined.pdf',
          load: async () =>
            inputs.length === 1 ? new Uint8Array(await inputs[0].arrayBuffer()) : mergePdfs(inputs.map((f) => ({ data: f }))),
        },
      ]

  const totalUnits = jobs.length * (ordered.length + 1)
  let done = 0
  const tick = (label: string) => opts.onProgress?.({ progress: Math.min(1, done / totalUnits), label })
  const out: { name: string; bytes: Uint8Array }[] = []

  for (const job of jobs) {
    tick(`Loading ${job.name}…`)
    let bytes = await job.load()
    done++
    for (const step of ordered) {
      if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
      tick(`${STEP_INFO[step.kind].label} · ${job.name}`)
      try {
        bytes = await runStep(bytes, step, opts.signal)
      } catch (e) {
        throw new Error(`${STEP_INFO[step.kind].label} failed on ${job.name}: ${e instanceof Error ? e.message : String(e)}`, {
          cause: e,
        })
      }
      done++
    }
    out.push({ name: job.name.replace(/\.pdf$/i, '') + '-processed.pdf', bytes })
  }
  opts.onProgress?.({ progress: 1, label: 'Done' })
  return out
}
