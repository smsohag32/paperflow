import { describe, expect, it } from 'vitest'
import {
  computeLatexStats,
  extractLatexLabels,
  lintLatexSource,
  parseBibEntries,
  parseLatexOutline,
  searchLatexProject,
} from './ast'
import { compileLatexProject, parseTexLog } from './compiler'
import { runLatexErrorAssist } from './ai'
import { LATEX_TEMPLATES } from './templates'
import { DEFAULT_LATEX_SETTINGS, type LatexFileNode, type LatexProject } from '@/types/latex'

function makeFilesFromTemplate(templateId: string): { project: LatexProject; files: LatexFileNode[] } {
  const tpl = LATEX_TEMPLATES.find((t) => t.id === templateId)!
  const project: LatexProject = {
    id: 'test-proj',
    name: tpl.name,
    workspace: 'Test',
    tags: tpl.tags,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    settings: { ...DEFAULT_LATEX_SETTINGS, compiler: tpl.compiler, mainFile: tpl.mainFile },
  }
  const files: LatexFileNode[] = tpl.files.map((f, idx) => ({
    id: `f-${idx}`,
    projectId: project.id,
    path: f.path,
    isFolder: false,
    kind: f.path.endsWith('.bib') ? 'bib' : f.path.endsWith('.cls') ? 'cls' : f.path.endsWith('.sty') ? 'sty' : 'tex',
    mimeType: 'text/plain',
    content: f.content,
    size: f.content.length,
    updatedAt: Date.now(),
  }))
  return { project, files }
}

describe('PaperFlow LaTeX Studio core', () => {
  it('parses outline headings and ignores commented sections', () => {
    const src = `
% \\section{Commented Out}
\\section*{Start}
\\subsection{Details}
\\section{Conclusion}
`
    const outline = parseLatexOutline(src, 'main.tex')
    expect(outline.map((o) => o.title)).toEqual(['Start', 'Details', 'Conclusion'])
    expect(outline[0].starred).toBe(true)
    expect(outline[1].command).toBe('subsection')
  })

  it('extracts labels, BibTeX entries, and detects lint issues', () => {
    const { files } = makeFilesFromTemplate('ieee-conference')
    const labels = extractLatexLabels(files)
    const bibs = parseBibEntries(files)

    expect(labels.some((l) => l.label === 'sec:intro')).toBe(true)
    expect(bibs.map((b) => b.key)).toContain('lamport1994')

    const broken = `\\begin{document}\n\\begin{itemize}\n\\item See \\ref{missing_lbl} and \\cite{missing_key}\n\\end{document}`
    const diags = lintLatexSource(
      broken,
      'main.tex',
      new Set(labels.map((l) => l.label)),
      new Set(bibs.map((b) => b.key)),
    )
    expect(diags.some((d) => d.rule === 'unmatched-env')).toBe(true)
    expect(diags.some((d) => d.rule === 'undefined-ref')).toBe(true)
    expect(diags.some((d) => d.rule === 'undefined-cite')).toBe(true)
  })

  it('searches across all project text files and computes stats', () => {
    const { files } = makeFilesFromTemplate('simple-hipster-cv')
    const hits = searchLatexProject(files, 'Black Pearl')
    expect(hits.length).toBeGreaterThanOrEqual(1)
    expect(hits[0].filePath).toBe('main.tex')

    const stats = computeLatexStats(files[0].content || '')
    expect(stats.words).toBeGreaterThan(40)
    expect(stats.citations).toBeGreaterThanOrEqual(1)
  })

  it('parses standard TeX compiler log errors, warnings, and bad boxes', () => {
    const rawLog = `(./main.tex
! Undefined control sequence.
l.18 \\unknowncmd{foo}
LaTeX Warning: Reference 'sec:missing' on page 1 undefined on input line 24.
Overfull \\hbox (12.4pt too wide) in paragraph at lines 30--32`
    const parsed = parseTexLog(rawLog)
    expect(parsed.some((d) => d.severity === 'error' && d.line === 18)).toBe(true)
    expect(parsed.some((d) => d.severity === 'warning' && d.line === 24)).toBe(true)
    expect(parsed.some((d) => d.severity === 'info' && d.line === 30)).toBe(true)
  })

  it('compiles Simple Hipster CV and IEEE Conference templates to valid PDF with SyncTeX', async () => {
    for (const id of ['simple-hipster-cv', 'ieee-conference']) {
      const { project, files } = makeFilesFromTemplate(id)
      const res = await compileLatexProject(project, files)
      expect(res.success).toBe(true)
      expect(res.pdfBlob).toBeDefined()
      expect(res.pdfBlob!.size).toBeGreaterThan(1000)
      expect(res.pageCount).toBeGreaterThanOrEqual(1)
      expect(res.syncMap.length).toBeGreaterThan(0)
      expect(res.auxFiles.some((f) => f.name === 'output.aux')).toBe(true)
    }
  })

  it('provides instant heuristic AI Error Assist suggestions offline', async () => {
    const suggestion = await runLatexErrorAssist(
      {
        id: 'e1',
        severity: 'error',
        filePath: 'main.tex',
        line: 2,
        message: 'Unclosed environment \\begin{itemize} opened on line 2.',
      },
      '\\begin{document}\n\\begin{itemize}\n\\item Hello',
      DEFAULT_LATEX_SETTINGS,
    )
    expect(suggestion.explanation).toContain('itemize')
    expect(suggestion.suggestedCode).toContain('\\end{itemize}')
  })
})
