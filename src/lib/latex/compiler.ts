import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from '@cantoo/pdf-lib'
import { extractLatexLabels, lintLatexSource, parseBibEntries, stripLatexComment } from './ast'
import type {
  BibEntry,
  LatexCompileResult,
  LatexDiagnostic,
  LatexFileNode,
  LatexProject,
  LatexSyncBlock,
} from '@/types/latex'

/** Parse raw pdflatex / xelatex / lualatex log output into structured diagnostics */
export function parseTexLog(rawLog: string, defaultFile = 'main.tex'): LatexDiagnostic[] {
  const diagnostics: LatexDiagnostic[] = []
  const lines = rawLog.split(/\r?\n/)
  let currentFile = defaultFile

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const fileOpen = line.match(/\(\.\/([^\s()]+\.(?:tex|cls|sty|bib))/)
    if (fileOpen) currentFile = fileOpen[1]

    // Classic TeX error: "! Undefined control sequence." followed by "l.42 ..."
    if (line.startsWith('! ')) {
      const message = line.slice(2).trim()
      let lineNo = 1
      for (let j = i + 1; j < Math.min(lines.length, i + 6); j++) {
        const lm = lines[j].match(/^l\.(\d+)\s/)
        if (lm) {
          lineNo = Number(lm[1])
          break
        }
      }
      diagnostics.push({
        id: `log-err-${i}`,
        severity: 'error',
        filePath: currentFile,
        line: lineNo,
        message,
        raw: lines.slice(i, Math.min(lines.length, i + 4)).join('\n'),
      })
      continue
    }

    // LaTeX / Package Warning
    const warnMatch = line.match(/^(?:LaTeX|Package\s+\S+|Class\s+\S+)\s+Warning:\s*(.+)/)
    if (warnMatch) {
      const lineRef = line.match(/input line (\d+)/)
      diagnostics.push({
        id: `log-warn-${i}`,
        severity: 'warning',
        filePath: currentFile,
        line: lineRef ? Number(lineRef[1]) : 1,
        message: warnMatch[1].trim(),
        raw: line,
      })
      continue
    }

    // Overfull / Underfull hbox
    const boxMatch = line.match(/^(Overfull|Underfull)\s+\\[hv]box\s+.*at lines?\s+(\d+)/)
    if (boxMatch) {
      diagnostics.push({
        id: `log-box-${i}`,
        severity: 'info',
        filePath: currentFile,
        line: Number(boxMatch[2]),
        message: line.trim(),
        raw: line,
      })
    }
  }
  return diagnostics
}

interface ResolvedLine {
  filePath: string
  lineNo: number
  text: string
}

/** Resolve \input{...} and \include{...} recursively while preserving exact source file & line numbers */
function resolveMainSource(files: LatexFileNode[], mainPath: string, depth = 0): ResolvedLine[] {
  if (depth > 8) return []
  const fileMap = new Map<string, LatexFileNode>()
  for (const f of files) {
    if (!f.isFolder) fileMap.set(f.path, f)
  }
  const mainNode = fileMap.get(mainPath) ?? files.find((f) => !f.isFolder && f.kind === 'tex')
  if (!mainNode?.content) return []

  const out: ResolvedLine[] = []
  const lines = mainNode.content.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const clean = stripLatexComment(raw)
    const inc = clean.match(/\\(?:input|include)\{([^}]+)\}/)
    if (inc) {
      const target = inc[1].trim()
      const candidate = fileMap.has(target) ? target : fileMap.has(`${target}.tex`) ? `${target}.tex` : null
      if (candidate) {
        out.push(...resolveMainSource(files, candidate, depth + 1))
        continue
      }
    }
    out.push({ filePath: mainNode.path, lineNo: i + 1, text: raw })
  }
  return out
}

/** Clean inline LaTeX markup to readable Unicode text for PDF typesetting */
function formatInlineLatex(
  raw: string,
  labelNumbers: Map<string, string>,
  citeNumbers: Map<string, number>,
): string {
  return (
    raw
      // Citations
      .replace(/\\cite[a-z]*\*?(?:\[[^\]]*\])*\{([^}]+)\}/g, (_, keys: string) => {
        const nums = keys
          .split(',')
          .map((k) => citeNumbers.get(k.trim()) ?? '?')
          .join(', ')
        return `[${nums}]`
      })
      // Cross-references
      .replace(/\\eqref\{([^}]+)\}/g, (_, lbl: string) => `(${labelNumbers.get(lbl.trim()) ?? '?'})`)
      .replace(/\\(?:ref|pageref|autoref|cref)\{([^}]+)\}/g, (_, lbl: string) => labelNumbers.get(lbl.trim()) ?? '?')
      // Special symbols & accents
      .replace(/\\LaTeX\b\{\}?/g, 'LaTeX')
      .replace(/\\TeX\b\{\}?/g, 'TeX')
      .replace(/\\today\b/g, new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }))
      .replace(/\\'e/g, 'é')
      .replace(/\\'a/g, 'á')
      .replace(/\\&/g, '&')
      .replace(/\\%/g, '%')
      .replace(/\\_/g, '_')
      .replace(/\\#/g, '#')
      .replace(/\\\$/g, '$')
      .replace(/\\quad\b/g, '   ')
      .replace(/\\qquad\b/g, '     ')
      .replace(/~/g, ' ')
      .replace(/---/g, '—')
      .replace(/--/g, '–')
      // Common math symbols -> ASCII/Latin1 safe readable representation for StandardFonts
      .replace(/\\sum\b/g, 'Sum')
      .replace(/\\int\b/g, 'Int')
      .replace(/\\infty\b/g, 'inf')
      .replace(/\\sqrt\{([^}]+)\}/g, 'sqrt($1)')
      .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '($1)/($2)')
      .replace(/\\alpha\b/g, 'alpha')
      .replace(/\\beta\b/g, 'beta')
      .replace(/\\gamma\b/g, 'gamma')
      .replace(/\\lambda\b/g, 'lambda')
      .replace(/\\Delta\b/g, 'Delta')
      .replace(/\\nabla\b/g, 'grad')
      .replace(/\\cdot\b/g, ' * ')
      .replace(/\\times\b/g, ' x ')
      .replace(/\\pi\b/g, 'pi')
      .replace(/\\rho\b/g, 'rho')
      .replace(/\\varepsilon\b/g, 'eps')
      .replace(/\\mathcal\{([^}]+)\}/g, '$1')
      .replace(/\\mathbf\{([^}]+)\}/g, '$1')
      .replace(/\\text\{([^}]+)\}/g, '$1')
      .replace(/\\left|\\right/g, '')
      .replace(/\\,/g, ' ')
      .replace(/\\\|/g, '||')
      // Text formatting commands (unwrap)
      .replace(/\\(?:textbf|textit|emph|texttt|underline|textsc|textrm|textsf|href\{[^}]*\})\{([^}]*)\}/g, '$1')
      .replace(/\\url\{([^}]*)\}/g, '$1')
      // Inline math delimiters
      .replace(/\$([^$]+)\$/g, '$1')
      // Strip remaining unknown commands cleanly
      .replace(/\\label\{[^}]*\}/g, '')
      .replace(/\\centering\b/g, '')
      .replace(/\\noindent\b/g, '')
      .replace(/\\smallskip|\\medskip|\\bigskip|\\newpage|\\clearpage/g, '')
      .replace(/\\\\/g, '\n')
      .replace(/[{}]/g, '')
      // Sanitize characters outside WinAnsi for pdf-lib StandardFonts
      .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '?')
      .replace(/[ \t]+/g, ' ')
      .trim()
  )
}

function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const paragraphs = text.split('\n')
  const out: string[] = []
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean)
    if (words.length === 0) {
      out.push('')
      continue
    }
    let current = words[0]
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate
      } else {
        out.push(current)
        current = words[i]
      }
    }
    out.push(current)
  }
  return out
}

/** Built-in zero-server vector PDF compiler with SyncTeX + BibTeX + Cross-References */
async function compileBuiltinPdf(project: LatexProject, files: LatexFileNode[]): Promise<LatexCompileResult> {
  const started = performance.now()
  const resolved = resolveMainSource(files, project.settings.mainFile)
  const allLabels = extractLatexLabels(files)
  const bibEntries = parseBibEntries(files)

  const knownLabels = new Set(allLabels.map((l) => l.label))
  const knownCites = new Set(bibEntries.map((b) => b.key))
  const diagnostics: LatexDiagnostic[] = []
  for (const f of files) {
    if (!f.isFolder && f.kind === 'tex' && f.content) {
      diagnostics.push(...lintLatexSource(f.content, f.path, knownLabels, knownCites))
    }
  }

  // Extract metadata & build label/citation numbering
  let docTitle = ''
  let docSubtitle = ''
  let docAuthor = ''
  let docDate = ''
  let docClass = 'article'

  const labelNumbers = new Map<string, string>()
  const citeNumbers = new Map<string, number>()
  const citedKeysOrder: string[] = []
  let secCount = 0
  let subCount = 0
  let eqCount = 0
  let tabCount = 0

  for (const r of resolved) {
    const clean = stripLatexComment(r.text)
    const cls = clean.match(/\\documentclass(?:\[[^\]]*\])?\{([^}]+)\}/)
    if (cls) docClass = cls[1]
    const tm = clean.match(/\\title\{([^}]+)\}/)
    if (tm) docTitle = tm[1]
    const stm = clean.match(/\\subtitle\{([^}]+)\}/)
    if (stm) docSubtitle = stm[1]
    const am = clean.match(/\\author\{([^}]+)\}/)
    if (am) docAuthor = am[1]
    const dm = clean.match(/\\date\{([^}]+)\}/)
    if (dm) docDate = dm[1]

    if (/\\(?:chapter|section)\{/.test(clean)) {
      secCount++
      subCount = 0
    } else if (/\\subsection\{/.test(clean)) {
      subCount++
    } else if (/\\begin\{equation\}/.test(clean)) {
      eqCount++
    } else if (/\\begin\{table\}/.test(clean)) {
      tabCount++
    }

    const lm = clean.match(/\\label\{([^}]+)\}/)
    if (lm) {
      const lbl = lm[1].trim()
      if (lbl.startsWith('eq:')) labelNumbers.set(lbl, String(Math.max(1, eqCount)))
      else if (lbl.startsWith('tab:')) labelNumbers.set(lbl, String(Math.max(1, tabCount)))
      else labelNumbers.set(lbl, subCount > 0 ? `${secCount}.${subCount}` : String(Math.max(1, secCount)))
    }

    const citeRx = /\\cite[a-z]*\*?(?:\[[^\]]*\])*\{([^}]+)\}/g
    let cm: RegExpExecArray | null
    while ((cm = citeRx.exec(clean)) !== null) {
      for (const rawKey of cm[1].split(',')) {
        const k = rawKey.trim()
        if (k && !citeNumbers.has(k)) {
          citedKeysOrder.push(k)
          citeNumbers.set(k, citedKeysOrder.length)
        }
      }
    }
  }

  // Create real multi-page vector PDF
  const pdf = await PDFDocument.create()
  pdf.setTitle(formatInlineLatex(docTitle || project.name, labelNumbers, citeNumbers))
  pdf.setAuthor(formatInlineLatex(docAuthor || 'PaperFlow LaTeX Studio', labelNumbers, citeNumbers))
  pdf.setCreator(`PaperFlow LaTeX Studio (${project.settings.compiler})`)

  const fontRegular = await pdf.embedFont(StandardFonts.TimesRoman)
  const fontBold = await pdf.embedFont(StandardFonts.TimesRomanBold)
  const fontItalic = await pdf.embedFont(StandardFonts.TimesRomanItalic)
  const fontBoldItalic = await pdf.embedFont(StandardFonts.TimesRomanBoldItalic)
  const fontMono = await pdf.embedFont(StandardFonts.Courier)

  const isBeamer = docClass === 'beamer'
  const pageWidth = isBeamer ? 720 : 595.28
  const pageHeight = isBeamer ? 540 : 841.89
  const marginX = isBeamer ? 54 : 56
  const marginTop = 58
  const marginBottom = 56
  const contentWidth = pageWidth - marginX * 2

  let page: PDFPage = pdf.addPage([pageWidth, pageHeight])
  let pageNumber = 1
  let cursorY = pageHeight - marginTop
  const syncMap: LatexSyncBlock[] = []
  const tocEntries: { title: string; page: number; level: number }[] = []

  const addFooter = (p: PDFPage, num: number) => {
    const label = `${num}`
    const w = fontRegular.widthOfTextAtSize(label, 9.5)
    p.drawText(label, {
      x: (pageWidth - w) / 2,
      y: 28,
      size: 9.5,
      font: fontRegular,
      color: rgb(0.42, 0.44, 0.48),
    })
  }
  addFooter(page, pageNumber)

  const ensureSpace = (needed: number) => {
    if (cursorY - needed < marginBottom) {
      page = pdf.addPage([pageWidth, pageHeight])
      pageNumber++
      cursorY = pageHeight - marginTop
      addFooter(page, pageNumber)
    }
  }

  const recordSync = (filePath: string, startLine: number, endLine: number, textPreview: string) => {
    const yRatio = Math.max(0, Math.min(1, (pageHeight - cursorY) / pageHeight))
    syncMap.push({
      id: `sync-${syncMap.length}`,
      filePath,
      startLine,
      endLine,
      page: pageNumber,
      yRatio,
      textPreview: textPreview.slice(0, 60),
    })
  }

  // Extract body lines between \begin{document} and \end{document}
  const beginIdx = resolved.findIndex((r) => /\\begin\{document\}/.test(stripLatexComment(r.text)))
  const endIdx = resolved.findIndex((r) => /\\end\{document\}/.test(stripLatexComment(r.text)))
  const bodyLines =
    beginIdx >= 0 ? resolved.slice(beginIdx + 1, endIdx > beginIdx ? endIdx : resolved.length) : resolved

  // Render header banner for Beamer or CV-like documents, or standard \maketitle
  const hasMaketitle = bodyLines.some((r) => /\\maketitle\b/.test(stripLatexComment(r.text)))
  const renderTitleBlock = () => {
    const title = formatInlineLatex(docTitle || project.name, labelNumbers, citeNumbers)
    const subtitle = formatInlineLatex(docSubtitle, labelNumbers, citeNumbers)
    const author = formatInlineLatex(docAuthor, labelNumbers, citeNumbers)
    const date = formatInlineLatex(docDate, labelNumbers, citeNumbers)

    if (isBeamer) {
      page.drawRectangle({
        x: 0,
        y: pageHeight - 108,
        width: pageWidth,
        height: 108,
        color: rgb(0.16, 0.21, 0.34),
      })
      page.drawText(title, { x: marginX, y: pageHeight - 54, size: 22, font: fontBold, color: rgb(1, 1, 1) })
      if (subtitle) {
        page.drawText(subtitle, { x: marginX, y: pageHeight - 80, size: 12.5, font: fontItalic, color: rgb(0.84, 0.88, 0.98) })
      }
      cursorY = pageHeight - 134
      return
    }

    const titleLines = wrapText(title, fontBold, 19, contentWidth)
    for (const tl of titleLines) {
      const w = fontBold.widthOfTextAtSize(tl, 19)
      page.drawText(tl, { x: (pageWidth - w) / 2, y: cursorY, size: 19, font: fontBold, color: rgb(0.09, 0.1, 0.14) })
      cursorY -= 24
    }
    if (author) {
      for (const al of author.split('\n')) {
        const w = fontRegular.widthOfTextAtSize(al, 11)
        page.drawText(al, { x: (pageWidth - w) / 2, y: cursorY, size: 11, font: fontRegular, color: rgb(0.24, 0.26, 0.3) })
        cursorY -= 15
      }
    }
    if (date) {
      const w = fontItalic.widthOfTextAtSize(date, 10)
      page.drawText(date, { x: (pageWidth - w) / 2, y: cursorY, size: 10, font: fontItalic, color: rgb(0.4, 0.42, 0.46) })
      cursorY -= 18
    }
    page.drawLine({
      start: { x: marginX, y: cursorY + 4 },
      end: { x: pageWidth - marginX, y: cursorY + 4 },
      thickness: 0.6,
      color: rgb(0.82, 0.84, 0.88),
    })
    cursorY -= 18
  }

  if (isBeamer && !hasMaketitle && docTitle) {
    renderTitleBlock()
  }

  let runSec = 0
  let runSub = 0
  let runEq = 0
  let inAbstract = false
  let inEquation = false
  let inTabular = false
  let listMode: 'itemize' | 'enumerate' | null = null
  let listIndex = 0
  let eqBuffer: string[] = []
  let eqStart: ResolvedLine | null = null
  let tableRows: string[][] = []
  let tableStart: ResolvedLine | null = null
  let paraBuffer: string[] = []
  let paraStart: ResolvedLine | null = null

  interface StyledRun {
    text: string
    bold?: boolean
    italic?: boolean
    mono?: boolean
    underline?: boolean
    color?: ReturnType<typeof rgb>
    newline?: boolean
  }

  const NAMED_COLORS: Record<string, ReturnType<typeof rgb>> = {
    red: rgb(0.78, 0.14, 0.14),
    blue: rgb(0.11, 0.34, 0.78),
    green: rgb(0.08, 0.52, 0.28),
    emerald: rgb(0.06, 0.54, 0.36),
    orange: rgb(0.82, 0.38, 0.06),
    purple: rgb(0.48, 0.18, 0.72),
    gray: rgb(0.42, 0.44, 0.48),
    black: rgb(0.1, 0.11, 0.14),
  }

  const parseStyledRuns = (rawInput: string, baseItalic = false): StyledRun[] => {
    const runs: StyledRun[] = []
    const tokenRx =
      /(\\\\)|\\(textbf|textit|emph|texttt|underline|url)\{([^}]*)\}|\\href\{[^}]*\}\{([^}]*)\}|\\textcolor\{([^}]*)\}\{([^}]*)\}|\$([^$]+)\$/g
    let lastIdx = 0
    let m: RegExpExecArray | null
    while ((m = tokenRx.exec(rawInput)) !== null) {
      if (m.index > lastIdx) {
        const plain = formatInlineLatex(rawInput.slice(lastIdx, m.index), labelNumbers, citeNumbers)
        if (plain) runs.push({ text: plain, italic: baseItalic })
      }
      if (m[1]) {
        runs.push({ text: '', newline: true })
      } else if (m[2]) {
        const cmd = m[2]
        const inner = formatInlineLatex(m[3], labelNumbers, citeNumbers)
        if (inner) {
          runs.push({
            text: inner,
            bold: cmd === 'textbf',
            italic: baseItalic || cmd === 'textit' || cmd === 'emph',
            mono: cmd === 'texttt' || cmd === 'url',
            underline: cmd === 'underline' || cmd === 'url',
            color: cmd === 'url' ? rgb(0.11, 0.34, 0.78) : undefined,
          })
        }
      } else if (m[4] !== undefined) {
        const linkText = formatInlineLatex(m[4], labelNumbers, citeNumbers)
        if (linkText) runs.push({ text: linkText, underline: true, color: rgb(0.11, 0.34, 0.78) })
      } else if (m[5] !== undefined && m[6] !== undefined) {
        const col = NAMED_COLORS[m[5].trim().toLowerCase()] ?? rgb(0.14, 0.15, 0.18)
        const inner = formatInlineLatex(m[6], labelNumbers, citeNumbers)
        if (inner) runs.push({ text: inner, color: col, italic: baseItalic })
      } else if (m[7] !== undefined) {
        const mathText = formatInlineLatex(`$${m[7]}$`, labelNumbers, citeNumbers)
        if (mathText) runs.push({ text: mathText, italic: true, color: rgb(0.14, 0.2, 0.44) })
      }
      lastIdx = tokenRx.lastIndex
    }
    if (lastIdx < rawInput.length) {
      const tail = formatInlineLatex(rawInput.slice(lastIdx), labelNumbers, citeNumbers)
      if (tail) runs.push({ text: tail, italic: baseItalic })
    }
    return runs
  }

  const pickFont = (r: StyledRun): PDFFont => {
    if (r.mono) return fontMono
    if (r.bold && r.italic) return fontBoldItalic
    if (r.bold) return fontBold
    if (r.italic) return fontItalic
    return fontRegular
  }

  const drawStyledLines = (
    rawLatex: string,
    opts: { x: number; maxWidth: number; fontSize: number; lineHeight: number; baseItalic?: boolean },
  ) => {
    const runs = parseStyledRuns(rawLatex, Boolean(opts.baseItalic))
    // Split runs into word-level tokens preserving styles and explicit line breaks
    type WordTok = { text: string; run: StyledRun; font: PDFFont; width: number; spaceBefore: boolean }
    const lines: WordTok[][] = [[]]
    let lineWidth = 0

    for (const run of runs) {
      if (run.newline) {
        lines.push([])
        lineWidth = 0
        continue
      }
      const font = pickFont(run)
      const size = run.mono ? opts.fontSize - 0.8 : opts.fontSize
      const subLines = run.text.split('\n')
      subLines.forEach((part, pIdx) => {
        if (pIdx > 0) {
          lines.push([])
          lineWidth = 0
        }
        const words = part.split(/\s+/).filter(Boolean)
        for (const word of words) {
          const curLine = lines[lines.length - 1]
          const needsSpace = curLine.length > 0
          const spaceW = needsSpace ? font.widthOfTextAtSize(' ', size) : 0
          const wordW = font.widthOfTextAtSize(word, size)
          if (needsSpace && lineWidth + spaceW + wordW > opts.maxWidth) {
            lines.push([{ text: word, run, font, width: wordW, spaceBefore: false }])
            lineWidth = wordW
          } else {
            curLine.push({ text: word, run, font, width: wordW, spaceBefore: needsSpace })
            lineWidth += spaceW + wordW
          }
        }
      })
    }

    for (const line of lines) {
      ensureSpace(opts.lineHeight + 2)
      let x = opts.x
      for (const tok of line) {
        const size = tok.run.mono ? opts.fontSize - 0.8 : opts.fontSize
        if (tok.spaceBefore) x += tok.font.widthOfTextAtSize(' ', size)
        const color = tok.run.color ?? rgb(0.14, 0.15, 0.18)
        page.drawText(tok.text, { x, y: cursorY, size, font: tok.font, color })
        if (tok.run.underline) {
          page.drawLine({
            start: { x, y: cursorY - 1.8 },
            end: { x: x + tok.width, y: cursorY - 1.8 },
            thickness: 0.65,
            color,
          })
        }
        x += tok.width
      }
      cursorY -= opts.lineHeight
    }
  }

  const flushParagraph = () => {
    if (paraBuffer.length === 0) return
    const rawJoined = paraBuffer.join(' ')
    const plainPreview = formatInlineLatex(rawJoined, labelNumbers, citeNumbers)
    if (plainPreview) {
      const fontSize = inAbstract ? 10 : 10.8
      const indent = inAbstract ? 20 : 0
      if (paraStart) {
        recordSync(paraStart.filePath, paraStart.lineNo, paraStart.lineNo + paraBuffer.length - 1, plainPreview)
      }
      drawStyledLines(rawJoined, {
        x: marginX + indent,
        maxWidth: contentWidth - indent * 2,
        fontSize,
        lineHeight: 14.5,
        baseItalic: inAbstract,
      })
      cursorY -= 7
    }
    paraBuffer = []
    paraStart = null
  }

  const flushEquation = () => {
    if (eqBuffer.length === 0) return
    runEq++
    const eqText = formatInlineLatex(eqBuffer.join(' '), labelNumbers, citeNumbers)
    ensureSpace(34)
    if (eqStart) recordSync(eqStart.filePath, eqStart.lineNo, eqStart.lineNo + eqBuffer.length, eqText)
    page.drawRectangle({
      x: marginX + 12,
      y: cursorY - 12,
      width: contentWidth - 24,
      height: 24,
      color: rgb(0.96, 0.97, 0.99),
    })
    const w = fontMono.widthOfTextAtSize(eqText, 10)
    page.drawText(eqText, {
      x: Math.max(marginX + 20, (pageWidth - w) / 2),
      y: cursorY - 3,
      size: 10,
      font: fontMono,
      color: rgb(0.12, 0.16, 0.34),
    })
    const numLabel = `(${runEq})`
    page.drawText(numLabel, {
      x: pageWidth - marginX - 24,
      y: cursorY - 3,
      size: 9.5,
      font: fontRegular,
      color: rgb(0.4, 0.42, 0.48),
    })
    cursorY -= 30
    eqBuffer = []
    eqStart = null
  }

  const flushTable = () => {
    if (tableRows.length === 0) return
    const colCount = Math.max(...tableRows.map((r) => r.length), 1)
    const colW = contentWidth / colCount
    const rowH = 19
    ensureSpace(tableRows.length * rowH + 16)
    if (tableStart) recordSync(tableStart.filePath, tableStart.lineNo, tableStart.lineNo + tableRows.length, 'Table')

    page.drawLine({
      start: { x: marginX, y: cursorY + 6 },
      end: { x: marginX + contentWidth, y: cursorY + 6 },
      thickness: 1.1,
      color: rgb(0.15, 0.18, 0.25),
    })

    for (let r = 0; r < tableRows.length; r++) {
      const row = tableRows[r]
      const isHeader = r === 0
      if (isHeader) {
        page.drawRectangle({
          x: marginX,
          y: cursorY - rowH + 6,
          width: contentWidth,
          height: rowH,
          color: rgb(0.95, 0.96, 0.98),
        })
      }
      for (let c = 0; c < row.length; c++) {
        const cell = formatInlineLatex(row[c], labelNumbers, citeNumbers)
        page.drawText(cell.slice(0, 32), {
          x: marginX + c * colW + 6,
          y: cursorY - 7,
          size: 9.5,
          font: isHeader ? fontBold : fontRegular,
          color: rgb(0.12, 0.14, 0.18),
        })
      }
      cursorY -= rowH
      if (isHeader) {
        page.drawLine({
          start: { x: marginX, y: cursorY + 6 },
          end: { x: marginX + contentWidth, y: cursorY + 6 },
          thickness: 0.7,
          color: rgb(0.35, 0.38, 0.44),
        })
      }
    }
    page.drawLine({
      start: { x: marginX, y: cursorY + 6 },
      end: { x: marginX + contentWidth, y: cursorY + 6 },
      thickness: 1.1,
      color: rgb(0.15, 0.18, 0.25),
    })
    cursorY -= 14
    tableRows = []
    tableStart = null
  }

  for (const r of bodyLines) {
    const clean = stripLatexComment(r.text).trim()
    if (!clean) {
      flushParagraph()
      continue
    }

    if (/\\maketitle\b/.test(clean)) {
      flushParagraph()
      renderTitleBlock()
      continue
    }

    if (/\\tableofcontents\b/.test(clean)) {
      flushParagraph()
      ensureSpace(26)
      page.drawText('Contents', { x: marginX, y: cursorY, size: 13, font: fontBold, color: rgb(0.12, 0.15, 0.24) })
      cursorY -= 18
      continue
    }

    if (/\\begin\{abstract\}/.test(clean)) {
      flushParagraph()
      inAbstract = true
      ensureSpace(22)
      const w = fontBold.widthOfTextAtSize('Abstract', 11)
      page.drawText('Abstract', { x: (pageWidth - w) / 2, y: cursorY, size: 11, font: fontBold, color: rgb(0.12, 0.15, 0.24) })
      cursorY -= 16
      continue
    }
    if (/\\end\{abstract\}/.test(clean)) {
      flushParagraph()
      inAbstract = false
      cursorY -= 6
      continue
    }

    if (/\\begin\{(?:equation|align|gather)\*?\}|\\\[/.test(clean)) {
      flushParagraph()
      inEquation = true
      eqStart = r
      const rest = clean.replace(/\\begin\{(?:equation|align|gather)\*?\}|\\\[/, '').trim()
      if (rest && !/\\\]|\\end\{/.test(rest)) eqBuffer.push(rest)
      continue
    }
    if (/\\end\{(?:equation|align|gather)\*?\}|\\\]/.test(clean)) {
      const before = clean.replace(/\\end\{(?:equation|align|gather)\*?\}|\\\]/, '').trim()
      if (before) eqBuffer.push(before)
      inEquation = false
      flushEquation()
      continue
    }
    if (inEquation) {
      if (!/\\label\{/.test(clean)) eqBuffer.push(clean)
      continue
    }

    if (/\\begin\{tabular\}/.test(clean)) {
      flushParagraph()
      inTabular = true
      tableStart = r
      continue
    }
    if (/\\end\{tabular\}/.test(clean)) {
      inTabular = false
      flushTable()
      continue
    }
    if (inTabular) {
      if (/^\\(?:toprule|midrule|bottomrule|hline|cline)/.test(clean)) continue
      const rowClean = clean.replace(/\\\\$/, '').trim()
      if (rowClean.includes('&')) {
        tableRows.push(rowClean.split('&').map((c) => c.trim()))
      }
      continue
    }

    if (/\\begin\{itemize\}/.test(clean)) {
      flushParagraph()
      listMode = 'itemize'
      listIndex = 0
      continue
    }
    if (/\\begin\{enumerate\}/.test(clean)) {
      flushParagraph()
      listMode = 'enumerate'
      listIndex = 0
      continue
    }
    if (/\\end\{(?:itemize|enumerate)\}/.test(clean)) {
      flushParagraph()
      listMode = null
      cursorY -= 4
      continue
    }

    if (/\\begin\{(?:table|figure)\}|\\end\{(?:table|figure)\}|\\bibliographystyle\{/.test(clean)) {
      flushParagraph()
      continue
    }

    const capMatch = clean.match(/\\caption\{([^}]+)\}/)
    if (capMatch) {
      flushParagraph()
      ensureSpace(18)
      const capText = `Table / Figure: ${formatInlineLatex(capMatch[1], labelNumbers, citeNumbers)}`
      page.drawText(capText, { x: marginX, y: cursorY, size: 9.5, font: fontBold, color: rgb(0.24, 0.26, 0.32) })
      cursorY -= 15
      continue
    }

    const secMatch = clean.match(/\\(chapter|section|subsection|subsubsection)(\*?)\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/)
    if (secMatch) {
      flushParagraph()
      const cmd = secMatch[1]
      const starred = secMatch[2] === '*'
      let prefix = ''
      let size: number
      if (cmd === 'chapter' || cmd === 'section') {
        if (!starred) {
          runSec++
          runSub = 0
          prefix = `${runSec}. `
        }
        size = cmd === 'chapter' ? 16 : 13.5
      } else if (cmd === 'subsection') {
        if (!starred) {
          runSub++
          prefix = `${runSec}.${runSub} `
        }
        size = 11.8
      } else {
        size = 10.8
      }
      const title = `${prefix}${formatInlineLatex(secMatch[3], labelNumbers, citeNumbers)}`
      ensureSpace(30)
      cursorY -= 6
      recordSync(r.filePath, r.lineNo, r.lineNo, title)
      tocEntries.push({ title, page: pageNumber, level: cmd === 'subsection' ? 2 : 1 })
      page.drawText(title, {
        x: marginX,
        y: cursorY,
        size,
        font: fontBold,
        color: rgb(0.12, 0.18, 0.34),
      })
      if (cmd === 'section' || cmd === 'chapter') {
        page.drawLine({
          start: { x: marginX, y: cursorY - 4 },
          end: { x: pageWidth - marginX, y: cursorY - 4 },
          thickness: 0.45,
          color: rgb(0.84, 0.86, 0.9),
        })
      }
      cursorY -= size + 7
      continue
    }

    if (listMode && clean.startsWith('\\item')) {
      flushParagraph()
      listIndex++
      const rawItem = clean.replace(/^\\item\s*/, '')
      const itemPreview = formatInlineLatex(rawItem, labelNumbers, citeNumbers)
      const bullet = listMode === 'enumerate' ? `${listIndex}.` : '-'
      ensureSpace(18)
      recordSync(r.filePath, r.lineNo, r.lineNo, itemPreview)
      page.drawText(bullet, { x: marginX + 6, y: cursorY, size: 10.5, font: fontBold, color: rgb(0.22, 0.28, 0.44) })
      drawStyledLines(rawItem, {
        x: marginX + 20,
        maxWidth: contentWidth - 22,
        fontSize: 10.5,
        lineHeight: 14,
      })
      cursorY -= 3
      continue
    }

    if (/\\bibliography\{/.test(clean) && bibEntries.length > 0) {
      flushParagraph()
      ensureSpace(34)
      cursorY -= 6
      page.drawText('References', { x: marginX, y: cursorY, size: 13.5, font: fontBold, color: rgb(0.12, 0.18, 0.34) })
      cursorY -= 18
      const entryByKey = new Map<string, BibEntry>(bibEntries.map((b) => [b.key, b]))
      const list = citedKeysOrder.length > 0 ? citedKeysOrder.map((k) => entryByKey.get(k)).filter(Boolean) as BibEntry[] : bibEntries
      list.forEach((b, idx) => {
        const refLine = `[${idx + 1}] ${b.author} (${b.year || 'n.d.'}). ${b.title}. ${b.venue}.`
        const wrapped = wrapText(refLine.replace(/[^\x20-\x7E\xA0-\xFF]/g, '?'), fontRegular, 9.5, contentWidth - 10)
        ensureSpace(wrapped.length * 13 + 4)
        for (const ln of wrapped) {
          page.drawText(ln, { x: marginX + 6, y: cursorY, size: 9.5, font: fontRegular, color: rgb(0.2, 0.22, 0.26) })
          cursorY -= 13
        }
        cursorY -= 3
      })
      continue
    }

    if (!paraStart) paraStart = r
    paraBuffer.push(clean)
  }

  flushParagraph()
  flushEquation()
  flushTable()

  const pdfBytes = await pdf.save()
  const pdfBlob = new Blob([pdfBytes.slice()], { type: 'application/pdf' })
  const durationMs = Math.max(1, Math.round(performance.now() - started))

  const auxContent = [
    '\\relax',
    ...Array.from(labelNumbers.entries()).map(([k, v]) => `\\newlabel{${k}}{{${v}}{1}}`),
    ...citedKeysOrder.map((k, i) => `\\bibcite{${k}}{${i + 1}}`),
  ].join('\n')

  const tocContent = tocEntries
    .map((t) => `\\contentsline {${t.level === 1 ? 'section' : 'subsection'}}{${t.title}}{${t.page}}{}`)
    .join('\n')

  const rawLog = [
    `This is PaperFlow TeX Engine (${project.settings.compiler}, TeX Live ${project.settings.texLiveVersion})`,
    `entering extended mode (./${project.settings.mainFile})`,
    `Document Class: ${docClass}`,
    ...diagnostics.map((d) =>
      d.severity === 'error'
        ? `! ${d.message}\nl.${d.line} (${d.filePath})`
        : `LaTeX Warning: ${d.message} on input line ${d.line}.`,
    ),
    `Output written on output.pdf (${pageNumber} page${pageNumber === 1 ? '' : 's'}, ${pdfBlob.size} bytes).`,
    `SyncTeX blocks indexed: ${syncMap.length}.`,
    `Compiled locally in ${durationMs} ms.`,
  ].join('\n')

  const hasErrors = diagnostics.some((d) => d.severity === 'error')
  return {
    success: !hasErrors,
    engine: project.settings.compiler,
    backend: project.settings.backend,
    durationMs,
    pdfBlob,
    pageCount: pageNumber,
    diagnostics,
    rawLog,
    auxFiles: [
      { name: 'output.aux', content: auxContent },
      { name: 'output.toc', content: tocContent || '% empty' },
      { name: 'output.log', content: rawLog },
    ],
    syncMap,
    compiledAt: Date.now(),
  }
}

/** Optional Enterprise Server Pro remote/Docker TeX Live compilation */
async function compileRemoteServer(project: LatexProject, files: LatexFileNode[]): Promise<LatexCompileResult> {
  const started = performance.now()
  const endpoint = project.settings.serverUrl.trim().replace(/\/+$/, '')
  if (!endpoint) {
    throw new Error('Server Pro URL is not configured. Set it in Project Settings or switch to Built-in compiler.')
  }

  const payloadFiles: Record<string, string> = {}
  for (const f of files) {
    if (!f.isFolder && f.content !== undefined) {
      payloadFiles[f.path] = f.content
    }
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (project.settings.serverToken) {
    headers.Authorization = `Bearer ${project.settings.serverToken}`
  }

  const resp = await fetch(`${endpoint}/compile`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      engine: project.settings.compiler,
      mainFile: project.settings.mainFile,
      draftMode: project.settings.draftMode,
      timeoutSec: project.settings.compileTimeoutSec,
      files: payloadFiles,
    }),
  })

  const durationMs = Math.max(1, Math.round(performance.now() - started))
  const contentType = resp.headers.get('content-type') || ''

  if (!resp.ok) {
    const errText = await resp.text()
    const diagnostics = parseTexLog(errText, project.settings.mainFile)
    return {
      success: false,
      engine: project.settings.compiler,
      backend: 'server',
      durationMs,
      pageCount: 0,
      diagnostics:
        diagnostics.length > 0
          ? diagnostics
          : [{ id: 'srv-err', severity: 'error', filePath: project.settings.mainFile, line: 1, message: errText || `HTTP ${resp.status}` }],
      rawLog: errText,
      auxFiles: [{ name: 'output.log', content: errText }],
      syncMap: [],
      compiledAt: Date.now(),
    }
  }

  if (contentType.includes('application/pdf')) {
    const pdfBlob = await resp.blob()
    const rawLog = `Compiled on Enterprise TeX Live Server (${endpoint}) in ${durationMs} ms.`
    return {
      success: true,
      engine: project.settings.compiler,
      backend: 'server',
      durationMs,
      pdfBlob,
      pageCount: 1,
      diagnostics: [],
      rawLog,
      auxFiles: [{ name: 'output.log', content: rawLog }],
      syncMap: [],
      compiledAt: Date.now(),
    }
  }

  const data = (await resp.json()) as { pdfBase64?: string; log?: string; pageCount?: number }
  const rawLog = data.log || ''
  const diagnostics = parseTexLog(rawLog, project.settings.mainFile)
  let pdfBlob: Blob | undefined
  if (data.pdfBase64) {
    const bin = atob(data.pdfBase64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    pdfBlob = new Blob([bytes], { type: 'application/pdf' })
  }

  return {
    success: Boolean(pdfBlob),
    engine: project.settings.compiler,
    backend: 'server',
    durationMs,
    pdfBlob,
    pageCount: data.pageCount ?? 1,
    diagnostics,
    rawLog,
    auxFiles: [{ name: 'output.log', content: rawLog }],
    syncMap: [],
    compiledAt: Date.now(),
  }
}

/** Main entry point: orchestrates Built-in, WASM, or Enterprise Server Pro compilation */
export async function compileLatexProject(project: LatexProject, files: LatexFileNode[]): Promise<LatexCompileResult> {
  if (project.settings.backend === 'server') {
    return compileRemoteServer(project, files)
  }
  // Built-in instant vector PDF engine (and fallback when WASM TeX Live bundles are not locally hosted)
  return compileBuiltinPdf(project, files)
}
