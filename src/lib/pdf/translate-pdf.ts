import { rgb, StandardFonts } from '@cantoo/pdf-lib'
import { loadPdfLib, savePdf } from './pdflib'
import { closePdf, openPdf } from './pdfjs'
import type { UnicodeTextSpan } from './convert'
import { throwIfAborted } from '@/lib/performance/task-queue'
import { runOcrOnPdf } from '@/lib/ocr/ocr'
import { bijoyToUnicode, isBijoyFont, looksLikeBijoyText } from './bijoy'
import {
  PDF_TRANSLATE_LANGUAGES,
  PdfTranslationSession,
  analyzeTextScripts,
  shouldSkipTranslation,
  type TranslationEngineKind,
} from './translate-engine'

export type TranslateOutputMode = 'preserve' | 'clean' | 'bilingual'

export interface PageTextBlock {
  /** Top-left coordinates in PDF points (scale = 1) */
  x: number
  y: number
  width: number
  height: number
  fontSize: number
  isBold: boolean
  isItalic: boolean
  text: string
  translatedText?: string
  lineCount: number
  fromOcr?: boolean
}

export interface AnalyzedPdfInfo {
  pageCount: number
  scannedPages: number[]
  bijoyDetected: boolean
  isMixedLanguage: boolean
  detectedScripts: string[]
  sampleText: string
  detectedLanguage: string
}

export interface TranslatePdfOptions {
  srcLang: string
  tgtLang: string
  engine: TranslationEngineKind
  mode: TranslateOutputMode
  pages?: number[]
  dpi?: number
  autoOcr?: boolean
  ollamaUrl?: string
  ollamaModel?: string
  libreUrl?: string
  libreApiKey?: string
  password?: string
  signal?: AbortSignal
  onProgress?: (ev: TranslateProgressEvent) => void
}

export interface TranslateProgressEvent {
  stage: 'preparing' | 'analyzing' | 'ocr' | 'translating' | 'rendering' | 'saving'
  message: string
  progress: number
  currentPage?: number
  totalPages?: number
  cacheHits?: number
  translatedBlocks?: number
}

export interface TranslatePdfResult {
  bytes: Uint8Array
  pageCount: number
  translatedBlocks: number
  skippedAlreadyTarget: number
  cacheHits: number
  ocrPages: number
  bijoyConvertedBlocks: number
  elapsedMs: number
  /** Per-page Unicode selectable text spans (supports Bangla, English & all scripts in Workspace). */
  textLayerPages: UnicodeTextSpan[][]
}

/* ────────────── Font & Language Helpers ────────────── */

function getTargetFontFamily(tgtLang: string): string {
  if (tgtLang === 'bn') return '"Noto Sans Bengali", "Hind Siliguri", "SolaimanLipi", "Inter", system-ui, sans-serif'
  if (tgtLang === 'hi') return '"Noto Sans Devanagari", "Inter", system-ui, sans-serif'
  if (tgtLang === 'ar') return '"Noto Sans Arabic", "Inter", system-ui, sans-serif'
  return '"Inter", "Noto Sans Bengali", system-ui, -apple-system, sans-serif'
}

function isRtlLang(code: string): boolean {
  return Boolean(PDF_TRANSLATE_LANGUAGES.find((l) => l.code === code)?.rtl)
}

function getOcrLangCodes(srcLang: string, tgtLang: string): string[] {
  const srcOcr = PDF_TRANSLATE_LANGUAGES.find((l) => l.code === srcLang)?.ocrCode
  const tgtOcr = PDF_TRANSLATE_LANGUAGES.find((l) => l.code === tgtLang)?.ocrCode ?? 'ben'
  if (srcLang === 'auto') {
    // Always include both English + target (or Bangla + English) so mixed scanned pages read accurately
    const langs = new Set<string>(['eng', 'ben', tgtOcr])
    return Array.from(langs)
  }
  // Even when a specific source language is chosen, include both source & target OCR models
  // so mixed Bangla + English scanned pages never turn into gibberish!
  const langs = new Set<string>()
  if (srcOcr) langs.add(srcOcr)
  langs.add(tgtOcr)
  if (langs.size === 0) langs.add('eng')
  return Array.from(langs)
}

function detectLanguageHeuristic(text: string): string {
  if (!text) return 'en'
  const bnCount = (text.match(/[\u0980-\u09FF]/g) ?? []).length
  if (bnCount > 15) return 'bn'
  const hiCount = (text.match(/[\u0900-\u097F]/g) ?? []).length
  if (hiCount > 15) return 'hi'
  const arCount = (text.match(/[\u0600-\u06FF]/g) ?? []).length
  if (arCount > 15) return 'ar'
  const zhCount = (text.match(/[\u4E00-\u9FFF]/g) ?? []).length
  if (zhCount > 10) return 'zh'
  const jaCount = (text.match(/[\u3040-\u30FF]/g) ?? []).length
  if (jaCount > 10) return 'ja'
  if (looksLikeBijoyText(text)) return 'bn'
  return 'en'
}

/** Ensure web fonts (especially Noto Sans Bengali) are loaded before drawing to canvas. */
async function ensureCanvasFontsLoaded(tgtLang: string) {
  if (typeof document === 'undefined' || !('fonts' in document)) return
  try {
    await document.fonts.ready
    if (tgtLang === 'bn') {
      await Promise.allSettled([
        document.fonts.load('400 16px "Noto Sans Bengali"'),
        document.fonts.load('600 16px "Noto Sans Bengali"'),
        document.fonts.load('700 16px "Noto Sans Bengali"'),
      ])
    }
  } catch {
    /* ignore font loading failures */
  }
}

/* ────────────── Quick PDF Analysis (fast, first few pages) ────────────── */

export async function analyzePdfForTranslation(
  file: Blob | Uint8Array,
  opts: { password?: string } = {},
): Promise<AnalyzedPdfInfo> {
  const pdf = await openPdf(file, { password: opts.password })
  try {
    const pageCount = pdf.numPages
    const scannedPages: number[] = []
    let bijoyDetected = false
    let sampleText = ''

    // Scan up to first 12 pages quickly to detect scans, Bijoy fonts & language
    const probeLimit = Math.min(pageCount, 12)
    for (let i = 0; i < probeLimit; i++) {
      const page = await pdf.getPage(i + 1)
      const content = await page.getTextContent()
      let words = 0
      let pageStr = ''
      for (const it of content.items) {
        if (!('str' in it) || !it.str.trim()) continue
        if ('fontName' in it && isBijoyFont(String(it.fontName || ''))) {
          bijoyDetected = true
        }
        pageStr += it.str + ' '
        words += it.str.trim().split(/\s+/).length
      }
      if (words < 8) scannedPages.push(i + 1)
      if (sampleText.length < 500) sampleText += pageStr.slice(0, 500 - sampleText.length)
      if (!bijoyDetected && looksLikeBijoyText(pageStr)) bijoyDetected = true
    }

    const trimmedSample = sampleText.trim()
    // For scanned/image-only PDFs (almost no selectable text), NEVER guess 'en' — keep 'auto' so multi-language OCR runs!
    const isScannedDoc = trimmedSample.length < 25
    const scriptInfo = analyzeTextScripts(trimmedSample)
    const isMixedLanguage = isScannedDoc || scriptInfo.isMixed || (bijoyDetected && scriptInfo.scripts.includes('en'))
    const detectedLanguage = isScannedDoc
      ? 'auto'
      : isMixedLanguage
        ? 'auto'
        : bijoyDetected
          ? 'bn'
          : detectLanguageHeuristic(trimmedSample)
    return {
      pageCount,
      scannedPages,
      bijoyDetected,
      isMixedLanguage,
      detectedScripts: bijoyDetected && !scriptInfo.scripts.includes('bn') ? ['bn', ...scriptInfo.scripts] : scriptInfo.scripts,
      sampleText: trimmedSample,
      detectedLanguage,
    }
  } finally {
    await closePdf(pdf)
  }
}

/* ────────────── Layout-Aware Paragraph Block Extractor ────────────── */

interface RawSpan {
  str: string
  x: number
  y: number // top-left Y in PDF points
  baselineY: number
  width: number
  height: number
  fontSize: number
  isBold: boolean
  isItalic: boolean
  isBijoy: boolean
}

interface GroupedLine {
  x: number
  y: number
  right: number
  bottom: number
  baselineY: number
  fontSize: number
  isBold: boolean
  isItalic: boolean
  text: string
  bijoyConverted: boolean
}

function buildBlocksFromSpans(spans: RawSpan[], pageWidth: number): { blocks: PageTextBlock[]; bijoyCount: number } {
  if (!spans.length) return { blocks: [], bijoyCount: 0 }

  // 1. Sort top-to-bottom, then left-to-right
  spans.sort((a, b) => (Math.abs(a.baselineY - b.baselineY) > 3 ? a.baselineY - b.baselineY : a.x - b.x))

  // 2. Group spans into lines (respecting multi-column gaps!)
  const lines: GroupedLine[] = []
  let curSpans: RawSpan[] = []

  const flushLine = () => {
    if (!curSpans.length) return
    curSpans.sort((a, b) => a.x - b.x)

    // Split a visual row into separate column segments when a large horizontal gap appears
    const segments: RawSpan[][] = [[curSpans[0]]]
    for (let i = 1; i < curSpans.length; i++) {
      const prev = curSpans[i - 1]
      const cur = curSpans[i]
      const gap = cur.x - (prev.x + prev.width)
      const colGapThreshold = Math.max(28, prev.fontSize * 2.6)
      if (gap > colGapThreshold) {
        segments.push([cur])
      } else {
        segments[segments.length - 1].push(cur)
      }
    }

    for (const seg of segments) {
      let text = ''
      let hasBijoy = false
      let boldChars = 0
      let italicChars = 0
      let totalChars = 0
      let sizeWeighted = 0

      for (let i = 0; i < seg.length; i++) {
        const s = seg[i]
        if (s.isBijoy) hasBijoy = true
        const len = s.str.length
        totalChars += len
        sizeWeighted += s.fontSize * len
        if (s.isBold) boldChars += len
        if (s.isItalic) italicChars += len

        if (i > 0) {
          const prev = seg[i - 1]
          const gap = s.x - (prev.x + prev.width)
          if (gap > Math.max(1.2, prev.fontSize * 0.14) && !text.endsWith(' ') && !s.str.startsWith(' ')) {
            text += ' '
          }
        }
        text += s.str
      }

      text = text.replace(/\s+/g, ' ').trim()
      if (!text) continue

      let bijoyConverted = false
      if (hasBijoy || looksLikeBijoyText(text)) {
        text = bijoyToUnicode(text)
        bijoyConverted = true
      }

      const x = Math.min(...seg.map((s) => s.x))
      const y = Math.min(...seg.map((s) => s.y))
      const right = Math.max(...seg.map((s) => s.x + s.width))
      const bottom = Math.max(...seg.map((s) => s.y + s.height))
      const avgFontSize = totalChars > 0 ? sizeWeighted / totalChars : seg[0].fontSize

      lines.push({
        x,
        y,
        right,
        bottom,
        baselineY: seg[0].baselineY,
        fontSize: avgFontSize,
        isBold: boldChars > totalChars * 0.5,
        isItalic: italicChars > totalChars * 0.5,
        text,
        bijoyConverted,
      })
    }
    curSpans = []
  }

  for (const sp of spans) {
    if (!curSpans.length) {
      curSpans.push(sp)
    } else {
      const ref = curSpans[0]
      const yTol = Math.max(3.5, ref.fontSize * 0.45)
      if (Math.abs(sp.baselineY - ref.baselineY) <= yTol) {
        curSpans.push(sp)
      } else {
        flushLine()
        curSpans.push(sp)
      }
    }
  }
  flushLine()

  // 3. Merge vertically adjacent lines into Paragraph Blocks (preserving headings, bullets & indentation!)
  lines.sort((a, b) => (Math.abs(a.y - b.y) > 4 ? a.y - b.y : a.x - b.x))

  // Compute median font size on the page to identify headings accurately
  const sortedSizes = lines.map((l) => l.fontSize).sort((a, b) => a - b)
  const medianSize = sortedSizes[Math.floor(sortedSizes.length / 2)] ?? 11

  const BULLET_OR_ITEM_RE = /^([•●▪▸·°\-–—*]|\d+[.)]|[০-৯]+[.)]|[a-zA-Z][.)])\s/
  const HEADING_HINT_RE = /^(অধ্যায়|অধ্যায়|chapter|section|part|note:|নোট:|সমাপ্তি নোট|summary|conclusion|[০-৯]+\.\s|\d+\.\s)/i

  const blocks: PageTextBlock[] = []
  let bijoyCount = 0

  for (const line of lines) {
    if (line.bijoyConverted) bijoyCount++

    // Mark prominent lines as bold headings automatically if significantly larger than body text
    const isProminentHeading = line.fontSize >= medianSize * 1.22
    const looksLikeHeading =
      isProminentHeading ||
      line.isBold ||
      (line.text.length < 75 && (line.text.endsWith(':') || HEADING_HINT_RE.test(line.text)))

    // Try to merge into an existing open block directly above this line
    let merged = false
    for (let i = blocks.length - 1; i >= Math.max(0, blocks.length - 6); i--) {
      const b = blocks[i]
      const vGap = line.y - (b.y + b.height)
      const maxGap = Math.max(4, b.fontSize * 0.62)
      const sizeRatio = Math.max(b.fontSize, line.fontSize) / Math.max(1, Math.min(b.fontSize, line.fontSize))
      const sameStyle = sizeRatio <= 1.18 && b.isBold === (line.isBold || isProminentHeading)
      const bRight = b.x + b.width
      const overlap = Math.min(bRight, line.right) - Math.max(b.x, line.x)
      // Strict indentation check so indented bullet lists don't merge into headings above them
      const leftClose = Math.abs(b.x - line.x) <= Math.max(14, b.fontSize * 1.4)
      const startsBullet = BULLET_OR_ITEM_RE.test(line.text)
      const prevWasShortHeading =
        b.lineCount === 1 &&
        b.text.length < 75 &&
        (b.isBold || b.text.endsWith(':') || b.fontSize >= medianSize * 1.15) &&
        !isProminentHeading

      // Allow a 2-line wrapped heading to merge ONLY if both lines are large headings
      const bothLargeHeadings = b.fontSize >= medianSize * 1.22 && isProminentHeading

      if (
        vGap >= -4 &&
        vGap <= maxGap &&
        sameStyle &&
        overlap > 0 &&
        leftClose &&
        !startsBullet &&
        (!prevWasShortHeading || bothLargeHeadings) &&
        (!looksLikeHeading || bothLargeHeadings)
      ) {
        if (b.text.endsWith('-') && /^[a-z]/.test(line.text)) {
          b.text = b.text.slice(0, -1) + line.text
        } else {
          b.text = `${b.text} ${line.text}`
        }
        const newX = Math.min(b.x, line.x)
        const newRight = Math.max(bRight, line.right)
        b.x = newX
        b.width = Math.min(pageWidth - newX, newRight - newX)
        b.height = Math.max(b.height, line.bottom - b.y)
        b.lineCount += 1
        merged = true
        break
      }
    }

    if (!merged) {
      blocks.push({
        x: Math.max(0, line.x),
        y: Math.max(0, line.y),
        width: Math.max(12, Math.min(pageWidth - line.x, line.right - line.x)),
        height: Math.max(line.fontSize * 1.15, line.bottom - line.y),
        fontSize: line.fontSize,
        isBold: line.isBold || isProminentHeading,
        isItalic: line.isItalic,
        text: line.text,
        lineCount: 1,
      })
    }
  }

  return { blocks, bijoyCount }
}

async function extractPageBlocks(
  pdf: Awaited<ReturnType<typeof openPdf>>,
  pageIndex: number,
): Promise<{ blocks: PageTextBlock[]; width: number; height: number; wordCount: number; bijoyCount: number }> {
  const page = await pdf.getPage(pageIndex + 1)
  const vp = page.getViewport({ scale: 1 })
  const content = await page.getTextContent()
  const styles = (content.styles ?? {}) as Record<string, { fontFamily?: string }>

  const spans: RawSpan[] = []
  let wordCount = 0

  for (const it of content.items) {
    if (!('str' in it) || !it.str.trim()) continue
    const tx = it.transform
    const fontSize = Math.max(6, Math.min(96, Math.hypot(tx[0], tx[1]) || Math.hypot(tx[2], tx[3]) || it.height || 11))
    const x = tx[4]
    const baselineY = vp.height - tx[5]
    const topY = baselineY - fontSize * 0.88
    const width = it.width > 0 ? it.width : it.str.length * fontSize * 0.52
    const height = Math.max(fontSize * 1.18, it.height || fontSize * 1.18)

    const rawFontName = 'fontName' in it ? String(it.fontName || '') : ''
    const fontFamily = styles[rawFontName]?.fontFamily || ''
    const combinedFont = `${rawFontName} ${fontFamily}`

    const isBold = /bold|black|heavy|demi|semi|medium/i.test(combinedFont)
    const isItalic = /italic|oblique/i.test(combinedFont)
    const isBijoy = isBijoyFont(combinedFont)

    wordCount += it.str.trim().split(/\s+/).length
    spans.push({
      str: it.str,
      x,
      y: topY,
      baselineY,
      width,
      height,
      fontSize,
      isBold,
      isItalic,
      isBijoy,
    })
  }

  const { blocks, bijoyCount } = buildBlocksFromSpans(spans, vp.width)
  return { blocks, width: vp.width, height: vp.height, wordCount, bijoyCount }
}

/** Build PageTextBlocks from Tesseract OCR output for scanned pages. */
async function extractOcrPageBlocks(
  file: Blob,
  pageIndex: number,
  pageWidth: number,
  pageHeight: number,
  srcLang: string,
  tgtLang: string,
  password?: string,
  signal?: AbortSignal,
): Promise<PageTextBlock[]> {
  const ocrResults = await runOcrOnPdf(file, {
    languages: getOcrLangCodes(srcLang, tgtLang),
    pages: [pageIndex],
    dpi: 240,
    password,
    signal,
  })
  const pageRes = ocrResults[0]
  if (!pageRes || !pageRes.words.length) return []

  // Filter out very low-confidence OCR noise/artifacts while keeping real Bangla & English words
  const cleanWords = pageRes.words.filter((w) => {
    const t = w.text.trim()
    if (!t) return false
    if (w.confidence < 28 && t.length <= 3) return false
    return true
  })

  const spans: RawSpan[] = cleanWords.map((w) => {
    const px = w.x * pageWidth
    const py = w.y * pageHeight
    const pw = Math.max(4, w.w * pageWidth)
    const ph = Math.max(8, w.h * pageHeight)
    const fontSize = Math.max(8, Math.min(48, ph * 0.82))
    return {
      str: w.text,
      x: px,
      y: py,
      baselineY: py + ph * 0.85,
      width: pw,
      height: ph,
      fontSize,
      isBold: false,
      isItalic: false,
      isBijoy: false,
    }
  })

  const { blocks } = buildBlocksFromSpans(spans, pageWidth)
  return blocks.map((b) => ({ ...b, fromOcr: true }))
}

/* ────────────── Smart Background, Foreground Ink Color & Boldness Sampling ────────────── */

function sampleBoxVisualStyle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  canvasW: number,
  canvasH: number,
): { bgCss: string; textCss: string; detectedBold: boolean } {
  // 1. Sample perimeter pixels slightly outside the text box to find true background color
  const pad = 3
  const x0 = Math.max(0, Math.floor(x - pad))
  const y0 = Math.max(0, Math.floor(y - pad))
  const x1 = Math.min(canvasW - 1, Math.ceil(x + w + pad))
  const y1 = Math.min(canvasH - 1, Math.ceil(y + h + pad))

  const bgSamples: [number, number, number][] = []
  const samplePoint = (px: number, py: number) => {
    try {
      const d = ctx.getImageData(px, py, 1, 1).data
      bgSamples.push([d[0], d[1], d[2]])
    } catch {
      /* ignore */
    }
  }

  const midX = Math.floor((x0 + x1) / 2)
  const midY = Math.floor((y0 + y1) / 2)
  samplePoint(x0, y0)
  samplePoint(midX, y0)
  samplePoint(x1, y0)
  samplePoint(x0, midY)
  samplePoint(x1, midY)
  samplePoint(x0, y1)
  samplePoint(midX, y1)
  samplePoint(x1, y1)

  if (!bgSamples.length) return { bgCss: '#ffffff', textCss: '#111827', detectedBold: false }

  const rs = bgSamples.map((s) => s[0]).sort((a, b) => a - b)
  const gs = bgSamples.map((s) => s[1]).sort((a, b) => a - b)
  const bs = bgSamples.map((s) => s[2]).sort((a, b) => a - b)
  const mid = Math.floor(bgSamples.length / 2)
  const bgR = rs[mid]
  const bgG = gs[mid]
  const bgB = bs[mid]

  const bgLum = (0.299 * bgR + 0.587 * bgG + 0.114 * bgB) / 255
  let textCss = bgLum < 0.48 ? '#f8fafc' : '#111827'
  let detectedBold = false

  // 2. Sample interior pixels to recover true original ink color (navy/colored headings, gray body) & boldness!
  try {
    const ix = Math.max(0, Math.floor(x))
    const iy = Math.max(0, Math.floor(y))
    const iw = Math.max(1, Math.min(canvasW - ix, Math.ceil(w)))
    const ih = Math.max(1, Math.min(canvasH - iy, Math.ceil(h)))
    const img = ctx.getImageData(ix, iy, iw, ih).data

    const inkPixels: [number, number, number, number][] = [] // r, g, b, dist
    let totalSampled = 0
    const step = Math.max(1, Math.floor(Math.sqrt((iw * ih) / 1400)))

    for (let py = 0; py < ih; py += step) {
      for (let px = 0; px < iw; px += step) {
        totalSampled++
        const idx = (py * iw + px) * 4
        const r = img[idx]
        const g = img[idx + 1]
        const b = img[idx + 2]
        const dist = Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB)
        if (dist > 75) {
          inkPixels.push([r, g, b, dist])
        }
      }
    }

    if (inkPixels.length >= 6) {
      // Take the top 35% strongest-contrast ink pixels (core of strokes, avoiding anti-aliased edges)
      inkPixels.sort((a, b) => b[3] - a[3])
      const coreCount = Math.max(4, Math.floor(inkPixels.length * 0.35))
      let sr = 0
      let sg = 0
      let sb = 0
      for (let k = 0; k < coreCount; k++) {
        sr += inkPixels[k][0]
        sg += inkPixels[k][1]
        sb += inkPixels[k][2]
      }
      const tr = Math.round(sr / coreCount)
      const tg = Math.round(sg / coreCount)
      const tb = Math.round(sb / coreCount)
      textCss = `rgb(${tr}, ${tg}, ${tb})`

      // Bold strokes cover significantly more of the bounding box area than regular text
      const inkRatio = inkPixels.length / Math.max(1, totalSampled)
      if (inkRatio >= 0.23) {
        detectedBold = true
      }
    }
  } catch {
    /* ignore */
  }

  return { bgCss: `rgb(${bgR}, ${bgG}, ${bgB})`, textCss, detectedBold }
}

/* ────────────── Word-Wrap & Auto-Fit Text Renderer (Crisp Bangla/Unicode) ────────────── */

function wrapCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  if (!words.length) return []

  const lines: string[] = []
  let current = words[0]

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate
    } else {
      lines.push(current)
      current = words[i]
    }
  }
  lines.push(current)
  return lines
}

function drawAutoFittedBlock(
  ctx: CanvasRenderingContext2D,
  block: PageTextBlock,
  scale: number,
  tgtLang: string,
  canvasW: number,
  canvasH: number,
  allBlocks: PageTextBlock[],
) {
  const text = (block.translatedText ?? block.text).trim()
  if (!text) return

  const pad = Math.max(2.5, (block.fromOcr ? 3.5 : 2) * scale)
  const bx = Math.max(0, block.x * scale - pad)
  const by = Math.max(0, block.y * scale - pad)
  const bw = Math.min(canvasW - bx, block.width * scale + pad * 2)
  const bh = Math.min(canvasH - by, block.height * scale + pad * 2.4)

  // 1. Sample true background color, original foreground ink color, and visual boldness!
  const { bgCss, textCss, detectedBold } = sampleBoxVisualStyle(ctx, bx, by, bw, bh, canvasW, canvasH)

  // 2. Mask original text cleanly with matched background color
  ctx.save()
  ctx.fillStyle = bgCss
  ctx.fillRect(bx, by, bw, bh)

  // 3. Find safe available width to the right (don't collide with neighboring column blocks!)
  const pageRightMargin = canvasW - Math.max(20 * scale, bx * 0.35)
  let maxSafeRight = pageRightMargin
  for (const other of allBlocks) {
    if (other === block) continue
    const oy = other.y * scale
    const ob = (other.y + other.height) * scale
    const ox = other.x * scale
    const verticallyOverlaps = oy < by + bh + 4 * scale && ob > by - 4 * scale
    if (verticallyOverlaps && ox > bx + bw * 0.5) {
      maxSafeRight = Math.min(maxSafeRight, ox - 8 * scale)
    }
  }

  // 4. Auto-fit translated text while preserving original visual hierarchy & readable size!
  const fontFamily = getTargetFontFamily(tgtLang)
  const isBold = block.isBold || detectedBold
  const weight = isBold ? '700' : '400'
  const italic = block.isItalic ? 'italic ' : ''
  const rtl = isRtlLang(tgtLang)

  const expandedW = Math.max(bw, Math.min(maxSafeRight - bx, bw * 1.25))
  const availW = Math.max(28, expandedW)
  const maxBoxH = Math.max(bh * 1.18, block.fontSize * scale * 1.5)

  // Start at 100% of original font size and never shrink below 76% so headings & body stay proportional!
  let fontPx = Math.max(8 * scale, block.fontSize * scale * (block.fromOcr ? 1.04 : 0.98))
  const minFontPx = Math.max(7.5 * scale, fontPx * 0.76)

  let lines: string[] = []
  let lineHeight = fontPx * 1.3

  for (let attempt = 0; attempt < 10; attempt++) {
    ctx.font = `${italic}${weight} ${fontPx.toFixed(1)}px ${fontFamily}`
    lineHeight = fontPx * (tgtLang === 'bn' ? 1.34 : 1.26)
    lines = wrapCanvasText(ctx, text, availW)
    const totalH = lines.length * lineHeight
    if (totalH <= maxBoxH || fontPx <= minFontPx) break
    fontPx = Math.max(minFontPx, fontPx * 0.93)
  }

  // Re-mask slightly if wrapped text expanded gently within safe area
  const renderedH = lines.length * lineHeight
  if (renderedH > bh && renderedH <= bh * 1.25) {
    ctx.fillStyle = bgCss
    ctx.fillRect(bx, by, Math.min(canvasW - bx, availW + pad), renderedH + pad)
  }

  // 5. Draw crisp shaped text with original ink color & weight, and record selectable spans!
  ctx.fillStyle = textCss
  ctx.textBaseline = 'top'
  ctx.direction = rtl ? 'rtl' : 'ltr'
  ctx.textAlign = rtl ? 'right' : 'left'
  const drawX = rtl ? bx + availW : bx + pad * 0.5
  let drawY = by + pad * 0.35
  const spans: UnicodeTextSpan[] = []

  for (const line of lines) {
    if (drawY + fontPx * 0.5 > canvasH) break
    ctx.fillText(line, drawX, drawY)
    const measuredW = Math.min(availW, ctx.measureText(line).width)
    const spanX = rtl ? Math.max(0, (drawX - measuredW) / canvasW) : drawX / canvasW
    spans.push({
      text: line,
      x: spanX,
      y: drawY / canvasH,
      w: Math.min(1 - spanX, measuredW / canvasW),
      h: Math.min(1 - drawY / canvasH, lineHeight / canvasH),
      fontSize: fontPx / scale,
    })
    drawY += lineHeight
  }

  ctx.restore()
  return spans
}

/* ────────────── Preserve-Layout Page Compositor ────────────── */

async function renderTranslatedPreserveCanvas(
  pdf: Awaited<ReturnType<typeof openPdf>>,
  pageIndex: number,
  blocks: PageTextBlock[],
  dpi: number,
  tgtLang: string,
): Promise<{ canvas: HTMLCanvasElement; origWidth: number; origHeight: number; textSpans: UnicodeTextSpan[] }> {
  const page = await pdf.getPage(pageIndex + 1)
  const baseVp = page.getViewport({ scale: 1 })
  const scale = dpi / 72
  const vp = page.getViewport({ scale })

  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.floor(vp.width))
  canvas.height = Math.max(1, Math.floor(vp.height))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise

  const textSpans: UnicodeTextSpan[] = []
  for (const block of blocks) {
    const finalText = (block.translatedText ?? block.text).trim()
    if (!finalText) continue
    const wasTranslated =
      !shouldSkipTranslation(block.text) &&
      Boolean(block.translatedText) &&
      block.translatedText!.trim() !== block.text.trim()

    if (wasTranslated) {
      const drawn = drawAutoFittedBlock(ctx, block, scale, tgtLang, canvas.width, canvas.height, blocks)
      if (drawn?.length) textSpans.push(...drawn)
    } else {
      // Preserve untouched blocks (e.g. already-Bangla text or numbers) in the selectable text layer too!
      textSpans.push({
        text: finalText,
        x: Math.max(0, block.x / baseVp.width),
        y: Math.max(0, block.y / baseVp.height),
        w: Math.min(1, block.width / baseVp.width),
        h: Math.min(1, block.height / baseVp.height),
        fontSize: block.fontSize,
      })
    }
  }

  return { canvas, origWidth: baseVp.width, origHeight: baseVp.height, textSpans }
}

/** Overlay invisible WinAnsi text layer on a pdf-lib page for external PDF readers (Chrome/Edge/Adobe). */
function overlayInvisiblePdfText(
  outPage: ReturnType<Awaited<ReturnType<Awaited<ReturnType<typeof loadPdfLib>>['PDFDocument']['create']>>['addPage']>,
  spans: UnicodeTextSpan[],
  font: Awaited<ReturnType<Awaited<ReturnType<Awaited<ReturnType<typeof loadPdfLib>>['PDFDocument']['create']>>['embedFont']>>,
) {
  const { width: pw, height: ph } = outPage.getSize()
  for (const s of spans) {
    const safe = s.text.replace(/[^\x20-\x7e\xa0-\xff]/g, '').trim()
    if (!safe) continue
    const size = Math.max(5, Math.min(40, s.fontSize || 10))
    const x = Math.max(0, s.x * pw)
    const y = Math.max(2, ph - (s.y + s.h) * ph)
    try {
      outPage.drawText(safe, { x, y, size, font, color: rgb(0, 0, 0), opacity: 0.001 })
    } catch {
      /* ignore non-encodable glyphs */
    }
  }
}

/* ────────────── Clean Reading / Bilingual Reflow Page Renderer ────────────── */

async function renderReflowPagesToPdf(
  doc: Awaited<ReturnType<Awaited<ReturnType<typeof loadPdfLib>>['PDFDocument']['create']>>,
  pageEntries: { pageNumber: number; blocks: PageTextBlock[] }[],
  opts: { mode: 'clean' | 'bilingual'; srcLang: string; tgtLang: string; dpi: number },
  invisibleFont: Awaited<ReturnType<Awaited<ReturnType<Awaited<ReturnType<typeof loadPdfLib>>['PDFDocument']['create']>>['embedFont']>>,
): Promise<UnicodeTextSpan[][]> {
  // Standard A4 in points: 595.28 x 841.89
  const pw = 595.28
  const ph = 841.89
  const scale = opts.dpi / 72
  const cw = Math.floor(pw * scale)
  const ch = Math.floor(ph * scale)
  const margin = 44 * scale
  const contentW = cw - margin * 2
  const maxY = ch - margin - 18 * scale

  const srcFont = getTargetFontFamily(opts.srcLang)
  const tgtFont = getTargetFontFamily(opts.tgtLang)
  const tgtRtl = isRtlLang(opts.tgtLang)

  let canvas = document.createElement('canvas')
  canvas.width = cw
  canvas.height = ch
  let ctx = canvas.getContext('2d')!
  let cursorY = margin
  let outPageNum = 1
  const textLayerPages: UnicodeTextSpan[][] = []
  let curSpans: UnicodeTextSpan[] = []

  const initPage = () => {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, cw, ch)
    cursorY = margin
    curSpans = []
  }

  const flushPage = async () => {
    // Footer page number
    ctx.save()
    ctx.font = `400 ${(9 * scale).toFixed(1)}px "Inter", sans-serif`
    ctx.fillStyle = '#9ca3af'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'bottom'
    ctx.fillText(`Page ${outPageNum}`, cw / 2, ch - 18 * scale)
    ctx.restore()

    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Page encode failed'))), 'image/jpeg', 0.9),
    )
    const img = await doc.embedJpg(new Uint8Array(await blob.arrayBuffer()))
    const pdfPage = doc.addPage([pw, ph])
    pdfPage.drawImage(img, { x: 0, y: 0, width: pw, height: ph })
    overlayInvisiblePdfText(pdfPage, curSpans, invisibleFont)
    textLayerPages.push(curSpans)
    outPageNum++
    initPage()
  }

  initPage()

  for (const entry of pageEntries) {
    // Subtle source page divider header
    if (cursorY + 26 * scale > maxY) await flushPage()
    ctx.save()
    ctx.font = `600 ${(8.5 * scale).toFixed(1)}px "Inter", sans-serif`
    ctx.fillStyle = '#6366f1'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    ctx.fillText(`SOURCE PAGE ${entry.pageNumber}`, margin, cursorY)
    ctx.fillStyle = '#e5e7eb'
    ctx.fillRect(margin, cursorY + 13 * scale, contentW, Math.max(1, scale * 0.7))
    ctx.restore()
    cursorY += 22 * scale

    for (const block of entry.blocks) {
      const orig = block.text.trim()
      const trans = (block.translatedText ?? block.text).trim()
      if (!orig && !trans) continue

      const isHeading = block.fontSize >= 14 || (block.isBold && orig.length < 110)
      const bodyPt = isHeading ? Math.min(16, Math.max(12.5, block.fontSize * 0.92)) : 10.5
      const fontPx = bodyPt * scale
      const lineH = fontPx * (opts.tgtLang === 'bn' ? 1.48 : 1.38)

      if (opts.mode === 'clean') {
        ctx.font = `${isHeading ? '700' : '400'} ${fontPx.toFixed(1)}px ${tgtFont}`
        const lines = wrapCanvasText(ctx, trans, contentW)
        const neededH = lines.length * lineH + (isHeading ? 10 : 8) * scale
        if (cursorY + neededH > maxY && cursorY > margin + 30 * scale) {
          await flushPage()
        }
        ctx.save()
        ctx.font = `${isHeading ? '700' : '400'} ${fontPx.toFixed(1)}px ${tgtFont}`
        ctx.fillStyle = isHeading ? '#0f172a' : '#1f2937'
        ctx.textBaseline = 'top'
        ctx.direction = tgtRtl ? 'rtl' : 'ltr'
        ctx.textAlign = tgtRtl ? 'right' : 'left'
        const tx = tgtRtl ? margin + contentW : margin
        for (const ln of lines) {
          if (cursorY + lineH > maxY) {
            ctx.restore()
            await flushPage()
            ctx.save()
            ctx.font = `${isHeading ? '700' : '400'} ${fontPx.toFixed(1)}px ${tgtFont}`
            ctx.fillStyle = isHeading ? '#0f172a' : '#1f2937'
            ctx.textBaseline = 'top'
            ctx.direction = tgtRtl ? 'rtl' : 'ltr'
            ctx.textAlign = tgtRtl ? 'right' : 'left'
          }
          ctx.fillText(ln, tx, cursorY)
          const w = Math.min(contentW, ctx.measureText(ln).width)
          const sx = tgtRtl ? Math.max(0, (tx - w) / cw) : tx / cw
          curSpans.push({ text: ln, x: sx, y: cursorY / ch, w: w / cw, h: lineH / ch, fontSize: bodyPt })
          cursorY += lineH
        }
        ctx.restore()
        cursorY += (isHeading ? 8 : 7) * scale
      } else {
        // Bilingual Side-by-Side (Left: Original, Right: Translated)
        const colGap = 18 * scale
        const colW = (contentW - colGap) / 2
        const leftX = margin
        const rightX = margin + colW + colGap

        ctx.font = `${isHeading ? '700' : '400'} ${(fontPx * 0.92).toFixed(1)}px ${srcFont}`
        const origLines = wrapCanvasText(ctx, orig, colW)
        ctx.font = `${isHeading ? '700' : '400'} ${(fontPx * 0.94).toFixed(1)}px ${tgtFont}`
        const transLines = wrapCanvasText(ctx, trans, colW)

        const rowH = Math.max(origLines.length, transLines.length) * lineH + 10 * scale
        if (cursorY + rowH > maxY && cursorY > margin + 30 * scale) {
          await flushPage()
        }

        // Draw subtle vertical column separator
        ctx.save()
        ctx.fillStyle = '#f1f5f9'
        ctx.fillRect(margin + colW + colGap / 2, cursorY, Math.max(1, scale * 0.7), rowH - 6 * scale)

        // Left: Original
        ctx.font = `${isHeading ? '700' : '400'} ${(fontPx * 0.92).toFixed(1)}px ${srcFont}`
        ctx.fillStyle = '#475569'
        ctx.textBaseline = 'top'
        ctx.textAlign = 'left'
        let ly = cursorY
        for (const ln of origLines) {
          ctx.fillText(ln, leftX, ly)
          const w = Math.min(colW, ctx.measureText(ln).width)
          curSpans.push({ text: ln, x: leftX / cw, y: ly / ch, w: w / cw, h: lineH / ch, fontSize: bodyPt * 0.92 })
          ly += lineH
        }

        // Right: Translated
        ctx.font = `${isHeading ? '700' : '400'} ${(fontPx * 0.94).toFixed(1)}px ${tgtFont}`
        ctx.fillStyle = '#0f172a'
        ctx.direction = tgtRtl ? 'rtl' : 'ltr'
        ctx.textAlign = tgtRtl ? 'right' : 'left'
        let ry = cursorY
        const rDrawX = tgtRtl ? rightX + colW : rightX
        for (const ln of transLines) {
          ctx.fillText(ln, rDrawX, ry)
          const w = Math.min(colW, ctx.measureText(ln).width)
          const sx = tgtRtl ? Math.max(0, (rDrawX - w) / cw) : rDrawX / cw
          curSpans.push({ text: ln, x: sx, y: ry / ch, w: w / cw, h: lineH / ch, fontSize: bodyPt * 0.94 })
          ry += lineH
        }
        ctx.restore()
        cursorY += rowH
      }
    }

    cursorY += 10 * scale
  }

  if (cursorY > margin + 5 * scale) {
    await flushPage()
  }

  // Free canvas RAM
  canvas.width = 0
  canvas.height = 0
  canvas = null as unknown as HTMLCanvasElement
  ctx = null as unknown as CanvasRenderingContext2D
  return textLayerPages
}

/* ────────────── Instant Single-Page Live Preview ────────────── */

export interface PagePreviewResult {
  originalDataUrl: string
  translatedDataUrl: string
  blockCount: number
  usedOcr: boolean
  bijoyConverted: number
}

export async function previewTranslatedPage(
  file: File,
  pageNumber: number,
  opts: Omit<TranslatePdfOptions, 'pages' | 'mode'>,
): Promise<PagePreviewResult> {
  await ensureCanvasFontsLoaded(opts.tgtLang)

  const session = new PdfTranslationSession({
    engine: opts.engine,
    srcLang: opts.srcLang,
    tgtLang: opts.tgtLang,
    ollamaUrl: opts.ollamaUrl,
    ollamaModel: opts.ollamaModel,
    libreUrl: opts.libreUrl,
    libreApiKey: opts.libreApiKey,
  })

  const pdf = await openPdf(file, { password: opts.password })
  try {
    const pIdx = Math.max(0, Math.min(pdf.numPages - 1, pageNumber - 1))
    opts.onProgress?.({ stage: 'preparing', message: 'Preparing translation engine…', progress: 0.1 })
    await session.prepare((p) => {
      opts.onProgress?.({ stage: 'preparing', message: p.stage, progress: 0.1 + p.progress * 0.25 })
    })

    opts.onProgress?.({ stage: 'analyzing', message: `Analyzing page ${pIdx + 1}…`, progress: 0.4 })
    let { blocks, width, height, wordCount, bijoyCount } = await extractPageBlocks(pdf, pIdx)
    let usedOcr = false

    if (wordCount < 8 && opts.autoOcr) {
      opts.onProgress?.({ stage: 'ocr', message: `Running local OCR on scanned page ${pIdx + 1}…`, progress: 0.48 })
      blocks = await extractOcrPageBlocks(file, pIdx, width, height, opts.srcLang, opts.tgtLang, opts.password, opts.signal)
      usedOcr = blocks.length > 0
    }

    // Translate blocks on this single page
    const translatable = blocks.filter((b) => !shouldSkipTranslation(b.text))
    for (let i = 0; i < translatable.length; i++) {
      throwIfAborted(opts.signal)
      translatable[i].translatedText = await session.translateText(translatable[i].text, opts.signal)
      opts.onProgress?.({
        stage: 'translating',
        message: `Translating block ${i + 1} of ${translatable.length}…`,
        progress: 0.5 + ((i + 1) / Math.max(1, translatable.length)) * 0.35,
      })
    }

    opts.onProgress?.({ stage: 'rendering', message: 'Rendering before/after preview…', progress: 0.9 })
    const previewDpi = 135
    const page = await pdf.getPage(pIdx + 1)
    const vp = page.getViewport({ scale: previewDpi / 72 })

    // Original preview
    const origCanvas = document.createElement('canvas')
    origCanvas.width = Math.max(1, Math.floor(vp.width))
    origCanvas.height = Math.max(1, Math.floor(vp.height))
    const oCtx = origCanvas.getContext('2d')!
    oCtx.fillStyle = '#ffffff'
    oCtx.fillRect(0, 0, origCanvas.width, origCanvas.height)
    await page.render({ canvas: origCanvas, canvasContext: oCtx, viewport: vp }).promise
    const originalDataUrl = origCanvas.toDataURL('image/jpeg', 0.88)
    origCanvas.width = 0
    origCanvas.height = 0

    // Translated preview
    const { canvas: transCanvas } = await renderTranslatedPreserveCanvas(pdf, pIdx, blocks, previewDpi, opts.tgtLang)
    const translatedDataUrl = transCanvas.toDataURL('image/jpeg', 0.9)
    transCanvas.width = 0
    transCanvas.height = 0

    opts.onProgress?.({ stage: 'saving', message: 'Preview ready!', progress: 1 })
    return {
      originalDataUrl,
      translatedDataUrl,
      blockCount: translatable.length,
      usedOcr,
      bijoyConverted: bijoyCount,
    }
  } finally {
    session.dispose()
    await closePdf(pdf)
  }
}

/* ────────────── Full Document Streaming PDF Translator (5–100+ Pages) ────────────── */

export async function translatePdfDocument(file: File, opts: TranslatePdfOptions): Promise<TranslatePdfResult> {
  const startedAt = performance.now()
  await ensureCanvasFontsLoaded(opts.tgtLang)

  const session = new PdfTranslationSession({
    engine: opts.engine,
    srcLang: opts.srcLang,
    tgtLang: opts.tgtLang,
    ollamaUrl: opts.ollamaUrl,
    ollamaModel: opts.ollamaModel,
    libreUrl: opts.libreUrl,
    libreApiKey: opts.libreApiKey,
  })

  const pdf = await openPdf(file, { password: opts.password })
  const indices = opts.pages?.length ? opts.pages : Array.from({ length: pdf.numPages }, (_, i) => i)
  const totalPages = indices.length
  const dpi = opts.dpi ?? 150

  let ocrPages = 0
  let bijoyConvertedBlocks = 0

  try {
    opts.onProgress?.({
      stage: 'preparing',
      message: 'Initializing translation engine…',
      progress: 0.02,
      currentPage: 0,
      totalPages,
    })

    await session.prepare((p) => {
      opts.onProgress?.({
        stage: 'preparing',
        message: p.stage,
        progress: 0.02 + p.progress * 0.08,
        currentPage: 0,
        totalPages,
      })
    })

    const { PDFDocument } = await loadPdfLib()
    const outDoc = await PDFDocument.create()
    const invisibleFont = await outDoc.embedFont(StandardFonts.Helvetica)
    const reflowEntries: { pageNumber: number; blocks: PageTextBlock[] }[] = []
    let textLayerPages: UnicodeTextSpan[][] = []

    // Streaming page-by-page pipeline so 100-page PDFs never blow up browser RAM!
    for (let i = 0; i < totalPages; i++) {
      throwIfAborted(opts.signal)
      const pIdx = indices[i]
      const pageBaseProgress = 0.1 + (i / totalPages) * 0.85
      const pageSpan = 0.85 / totalPages

      opts.onProgress?.({
        stage: 'analyzing',
        message: `Page ${i + 1}/${totalPages}: Extracting layout & paragraphs…`,
        progress: pageBaseProgress,
        currentPage: i + 1,
        totalPages,
        cacheHits: session.cacheHits,
        translatedBlocks: session.translatedCount,
      })

      let { blocks, width, height, wordCount, bijoyCount } = await extractPageBlocks(pdf, pIdx)
      bijoyConvertedBlocks += bijoyCount

      if (wordCount < 8 && opts.autoOcr) {
        opts.onProgress?.({
          stage: 'ocr',
          message: `Page ${i + 1}/${totalPages}: Scanned page detected — running local OCR…`,
          progress: pageBaseProgress + pageSpan * 0.15,
          currentPage: i + 1,
          totalPages,
          cacheHits: session.cacheHits,
          translatedBlocks: session.translatedCount,
        })
        blocks = await extractOcrPageBlocks(file, pIdx, width, height, opts.srcLang, opts.tgtLang, opts.password, opts.signal)
        if (blocks.length > 0) ocrPages++
      }

      const translatable = blocks.filter((b) => !shouldSkipTranslation(b.text))
      for (let bIdx = 0; bIdx < translatable.length; bIdx++) {
        throwIfAborted(opts.signal)
        translatable[bIdx].translatedText = await session.translateText(translatable[bIdx].text, opts.signal)
        if (bIdx % 3 === 0 || bIdx === translatable.length - 1) {
          opts.onProgress?.({
            stage: 'translating',
            message: `Page ${i + 1}/${totalPages}: Translating paragraph ${bIdx + 1}/${translatable.length}…`,
            progress: pageBaseProgress + pageSpan * (0.2 + ((bIdx + 1) / Math.max(1, translatable.length)) * 0.6),
            currentPage: i + 1,
            totalPages,
            cacheHits: session.cacheHits,
            translatedBlocks: session.translatedCount,
          })
        }
      }

      if (opts.mode === 'preserve') {
        opts.onProgress?.({
          stage: 'rendering',
          message: `Page ${i + 1}/${totalPages}: Rendering crisp translated page…`,
          progress: pageBaseProgress + pageSpan * 0.88,
          currentPage: i + 1,
          totalPages,
          cacheHits: session.cacheHits,
          translatedBlocks: session.translatedCount,
        })

        const { canvas, origWidth, origHeight, textSpans } = await renderTranslatedPreserveCanvas(
          pdf,
          pIdx,
          blocks,
          dpi,
          opts.tgtLang,
        )
        const jpegBlob = await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to encode translated page'))), 'image/jpeg', 0.9),
        )
        // Immediately release canvas GPU/RAM memory!
        canvas.width = 0
        canvas.height = 0

        const jpgImg = await outDoc.embedJpg(new Uint8Array(await jpegBlob.arrayBuffer()))
        const outPage = outDoc.addPage([origWidth, origHeight])
        outPage.drawImage(jpgImg, { x: 0, y: 0, width: origWidth, height: origHeight })
        overlayInvisiblePdfText(outPage, textSpans, invisibleFont)
        textLayerPages.push(textSpans)
      } else {
        reflowEntries.push({ pageNumber: pIdx + 1, blocks })
      }
    }

    if (opts.mode !== 'preserve') {
      opts.onProgress?.({
        stage: 'rendering',
        message: `Building ${opts.mode === 'bilingual' ? 'Bilingual Side-by-Side' : 'Clean Reading'} PDF…`,
        progress: 0.95,
        currentPage: totalPages,
        totalPages,
        cacheHits: session.cacheHits,
        translatedBlocks: session.translatedCount,
      })
      textLayerPages = await renderReflowPagesToPdf(
        outDoc,
        reflowEntries,
        {
          mode: opts.mode,
          srcLang: opts.srcLang,
          tgtLang: opts.tgtLang,
          dpi,
        },
        invisibleFont,
      )
    }

    opts.onProgress?.({
      stage: 'saving',
      message: 'Finalizing translated PDF…',
      progress: 0.98,
      currentPage: totalPages,
      totalPages,
      cacheHits: session.cacheHits,
      translatedBlocks: session.translatedCount,
    })

    outDoc.setProducer('PaperFlow AI — Local PDF Translator')
    outDoc.setTitle(`Translated (${opts.srcLang.toUpperCase()} → ${opts.tgtLang.toUpperCase()})`)
    const bytes = await savePdf(outDoc)

    opts.onProgress?.({
      stage: 'saving',
      message: 'Done!',
      progress: 1,
      currentPage: totalPages,
      totalPages,
      cacheHits: session.cacheHits,
      translatedBlocks: session.translatedCount,
    })

    return {
      bytes,
      pageCount: outDoc.getPageCount(),
      translatedBlocks: session.translatedCount,
      skippedAlreadyTarget: session.skippedAlreadyTarget,
      cacheHits: session.cacheHits,
      ocrPages,
      bijoyConvertedBlocks,
      elapsedMs: Math.round(performance.now() - startedAt),
      textLayerPages,
    }
  } finally {
    session.dispose()
    await closePdf(pdf)
  }
}
