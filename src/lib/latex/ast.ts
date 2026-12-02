import type { BibEntry, LatexDiagnostic, LatexFileKind, LatexFileNode, LatexOutlineItem } from '@/types/latex'

const SECTION_LEVELS: Record<LatexOutlineItem['command'], number> = {
  part: 0,
  chapter: 1,
  section: 2,
  subsection: 3,
  subsubsection: 4,
  paragraph: 5,
}

export function inferLatexFileKind(path: string): LatexFileKind {
  const lower = path.toLowerCase()
  if (lower.endsWith('.tex') || lower.endsWith('.ltx')) return 'tex'
  if (lower.endsWith('.bib')) return 'bib'
  if (lower.endsWith('.cls')) return 'cls'
  if (lower.endsWith('.sty')) return 'sty'
  if (/\.(png|jpe?g|webp|gif|svg|bmp)$/.test(lower)) return 'image'
  if (lower.endsWith('.pdf')) return 'pdf'
  if (/\.(ttf|otf|woff2?)$/.test(lower)) return 'font'
  return 'other'
}

export function isTextLatexFile(kind: LatexFileKind): boolean {
  return kind === 'tex' || kind === 'bib' || kind === 'cls' || kind === 'sty' || kind === 'other'
}

export function inferMimeType(path: string): string {
  const lower = path.toLowerCase()
  if (lower.endsWith('.tex') || lower.endsWith('.cls') || lower.endsWith('.sty') || lower.endsWith('.bib')) {
    return 'text/plain;charset=utf-8'
  }
  if (lower.endsWith('.png')) return 'image/png'
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  if (lower.endsWith('.webp')) return 'image/webp'
  if (lower.endsWith('.svg')) return 'image/svg+xml'
  if (lower.endsWith('.pdf')) return 'application/pdf'
  if (lower.endsWith('.ttf')) return 'font/ttf'
  if (lower.endsWith('.otf')) return 'font/otf'
  return 'application/octet-stream'
}

/** Strip unescaped % comments from a single LaTeX line */
export function stripLatexComment(line: string): string {
  let escaped = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '\\') {
      escaped = !escaped
      continue
    }
    if (ch === '%' && !escaped) {
      return line.slice(0, i)
    }
    escaped = false
  }
  return line
}

/** Parse sectioning hierarchy from a single .tex file */
export function parseLatexOutline(content: string, filePath: string): LatexOutlineItem[] {
  const lines = content.split(/\r?\n/)
  const items: LatexOutlineItem[] = []
  const rx = /\\(part|chapter|section|subsection|subsubsection|paragraph)(\*?)\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/

  for (let i = 0; i < lines.length; i++) {
    const clean = stripLatexComment(lines[i])
    const m = clean.match(rx)
    if (!m) continue
    const command = m[1] as LatexOutlineItem['command']
    const starred = m[2] === '*'
    const rawTitle = m[3]
      .replace(/\\&/g, '&')
      .replace(/\\textbf\{([^}]*)\}/g, '$1')
      .replace(/\\textit\{([^}]*)\}/g, '$1')
      .replace(/\\emph\{([^}]*)\}/g, '$1')
      .replace(/\\LaTeX\b/g, 'LaTeX')
      .replace(/\\TeX\b/g, 'TeX')
      .trim()
    if (!rawTitle) continue
    items.push({
      id: `${filePath}:${i + 1}:${items.length}`,
      title: rawTitle,
      command,
      level: SECTION_LEVELS[command],
      filePath,
      line: i + 1,
      starred,
    })
  }
  return items
}

/** Extract all \label{...} definitions across project files */
export function extractLatexLabels(files: LatexFileNode[]): { label: string; filePath: string; line: number }[] {
  const results: { label: string; filePath: string; line: number }[] = []
  const rx = /\\label\{([^}]+)\}/g
  for (const f of files) {
    if (f.isFolder || !f.content || (f.kind !== 'tex' && f.kind !== 'cls' && f.kind !== 'sty')) continue
    const lines = f.content.split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      const clean = stripLatexComment(lines[i])
      let m: RegExpExecArray | null
      rx.lastIndex = 0
      while ((m = rx.exec(clean)) !== null) {
        results.push({ label: m[1].trim(), filePath: f.path, line: i + 1 })
      }
    }
  }
  return results
}

/** Parse BibTeX entries from all .bib files in the project */
export function parseBibEntries(files: LatexFileNode[]): BibEntry[] {
  const entries: BibEntry[] = []
  for (const f of files) {
    if (f.isFolder || !f.content || f.kind !== 'bib') continue
    const text = f.content
    const entryRx = /@(\w+)\s*\{\s*([^,\s]+)\s*,([\s\S]*?)\n\s*\}/g
    let m: RegExpExecArray | null
    while ((m = entryRx.exec(text)) !== null) {
      const type = m[1].toLowerCase()
      if (type === 'comment' || type === 'preamble' || type === 'string') continue
      const key = m[2].trim()
      const body = m[3]
      const line = text.slice(0, m.index).split(/\r?\n/).length
      const field = (name: string) => {
        const frx = new RegExp(`\\b${name}\\s*=\\s*(?:\\{([\\s\\S]*?)\\}|"([\\s\\S]*?)"|(\\d+))`, 'i')
        const fm = body.match(frx)
        return (fm?.[1] ?? fm?.[2] ?? fm?.[3] ?? '').replace(/\s+/g, ' ').trim()
      }
      entries.push({
        key,
        type,
        title: field('title') || key,
        author: field('author') || field('editor') || 'Unknown Author',
        year: field('year') || '',
        venue: field('journal') || field('booktitle') || field('publisher') || '',
        doi: field('doi') || undefined,
        url: field('url') || undefined,
        raw: m[0],
        filePath: f.path,
        line,
      })
    }
  }
  return entries
}

/** Static LaTeX linter for instant inline diagnostics */
export function lintLatexSource(content: string, filePath: string, knownLabels: Set<string>, knownCites: Set<string>): LatexDiagnostic[] {
  const diagnostics: LatexDiagnostic[] = []
  const lines = content.split(/\r?\n/)
  const envStack: { name: string; line: number }[] = []

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1
    const clean = stripLatexComment(lines[i])

    // Check unbalanced braces on a single line if grossly mismatched (simple heuristic for obvious unclosed { in commands)
    const beginRx = /\\begin\{([^}]+)\}/g
    let m: RegExpExecArray | null
    while ((m = beginRx.exec(clean)) !== null) {
      envStack.push({ name: m[1], line: lineNo })
    }

    const endRx = /\\end\{([^}]+)\}/g
    while ((m = endRx.exec(clean)) !== null) {
      const name = m[1]
      const top = envStack[envStack.length - 1]
      if (!top) {
        diagnostics.push({
          id: `env-extra-${filePath}-${lineNo}-${name}`,
          severity: 'error',
          filePath,
          line: lineNo,
          message: `Unexpected \\end{${name}} with no matching \\begin{${name}}.`,
          rule: 'unmatched-env',
        })
      } else if (top.name !== name) {
        diagnostics.push({
          id: `env-mismatch-${filePath}-${lineNo}-${name}`,
          severity: 'error',
          filePath,
          line: lineNo,
          message: `Environment mismatch: expected \\end{${top.name}} (opened on line ${top.line}), found \\end{${name}}.`,
          rule: 'unmatched-env',
        })
        envStack.pop()
      } else {
        envStack.pop()
      }
    }

    // Undefined references
    const refRx = /\\(?:eq|page|auto|name|c)?ref\{([^}]+)\}/g
    while ((m = refRx.exec(clean)) !== null) {
      const lbl = m[1].trim()
      if (knownLabels.size > 0 && !knownLabels.has(lbl)) {
        diagnostics.push({
          id: `undef-ref-${filePath}-${lineNo}-${lbl}`,
          severity: 'warning',
          filePath,
          line: lineNo,
          message: `Reference '${lbl}' is not defined in any project file.`,
          rule: 'undefined-ref',
        })
      }
    }

    // Undefined citations
    const citeRx = /\\cite[a-z]*\*?(?:\[[^\]]*\])*\{([^}]+)\}/g
    while ((m = citeRx.exec(clean)) !== null) {
      for (const rawKey of m[1].split(',')) {
        const key = rawKey.trim()
        if (key && knownCites.size > 0 && !knownCites.has(key)) {
          diagnostics.push({
            id: `undef-cite-${filePath}-${lineNo}-${key}`,
            severity: 'warning',
            filePath,
            line: lineNo,
            message: `Citation key '${key}' not found in project .bib files.`,
            rule: 'undefined-cite',
          })
        }
      }
    }
  }

  for (const unclosed of envStack) {
    diagnostics.push({
      id: `env-unclosed-${filePath}-${unclosed.line}-${unclosed.name}`,
      severity: 'error',
      filePath,
      line: unclosed.line,
      message: `Unclosed environment \\begin{${unclosed.name}} opened on line ${unclosed.line}.`,
      rule: 'unclosed-env',
    })
  }

  return diagnostics
}

/** Word, line, math, and citation stats for the active document */
export function computeLatexStats(content: string) {
  const lines = content.split(/\r?\n/)
  const textWithoutComments = lines.map(stripLatexComment).join('\n')
  const bodyMatch = textWithoutComments.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/)
  const body = bodyMatch ? bodyMatch[1] : textWithoutComments
  const plain = body
    .replace(/\\[a-zA-Z]+\*?(?:\[[^\]]*\])?/g, ' ')
    .replace(/[{}[\]$\\~^_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const words = plain ? plain.split(' ').length : 0
  const equations = (body.match(/\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\begin\{(?:equation|align|gather)\*?\}/g) || []).length
  const citations = (body.match(/\\cite[a-z]*\*?(?:\[[^\]]*\])*\{[^}]+\}/g) || []).length
  return {
    lines: lines.length,
    words,
    chars: plain.length,
    equations,
    citations,
  }
}

/** Global project search across all text files */
export interface ProjectSearchMatch {
  filePath: string
  line: number
  column: number
  preview: string
  matchText: string
}

export function searchLatexProject(
  files: LatexFileNode[],
  query: string,
  options: { caseSensitive?: boolean; regex?: boolean } = {},
): ProjectSearchMatch[] {
  if (!query) return []
  const matches: ProjectSearchMatch[] = []
  let rx: RegExp
  try {
    const flags = options.caseSensitive ? 'g' : 'gi'
    rx = options.regex ? new RegExp(query, flags) : new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags)
  } catch {
    return []
  }

  for (const f of files) {
    if (f.isFolder || !f.content || !isTextLatexFile(f.kind)) continue
    const lines = f.content.split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      const lineText = lines[i]
      rx.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = rx.exec(lineText)) !== null) {
        matches.push({
          filePath: f.path,
          line: i + 1,
          column: m.index + 1,
          preview: lineText.trim().slice(0, 140),
          matchText: m[0],
        })
        if (m[0].length === 0) break
        if (matches.length >= 250) return matches
      }
    }
  }
  return matches
}
