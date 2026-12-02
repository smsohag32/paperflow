import * as React from 'react'
import katex from 'katex'
import { Edit3, Sigma, Type, List, Table2, Check } from 'lucide-react'
import { cn } from '@/lib/utils/cn'

interface VisualBlock {
  id: string
  kind: 'section' | 'subsection' | 'math' | 'list' | 'table' | 'paragraph'
  startLine: number
  endLine: number
  raw: string
  displayTitle?: string
}

function parseVisualBlocks(source: string): VisualBlock[] {
  const lines = source.split(/\r?\n/)
  const beginIdx = lines.findIndex((l) => /\\begin\{document\}/.test(l))
  const endIdx = lines.findIndex((l) => /\\end\{document\}/.test(l))
  const start = beginIdx >= 0 ? beginIdx + 1 : 0
  const stop = endIdx > start ? endIdx : lines.length

  const blocks: VisualBlock[] = []
  let i = start
  while (i < stop) {
    const raw = lines[i]
    const trimmed = raw.trim()
    if (!trimmed || trimmed.startsWith('%') || /^\\(?:maketitle|tableofcontents|bibliographystyle|bibliography)/.test(trimmed)) {
      i++
      continue
    }

    const sec = trimmed.match(/^\\(chapter|section|subsection|subsubsection)\*?\{([^}]+)\}/)
    if (sec) {
      blocks.push({
        id: `vb-${i}`,
        kind: sec[1] === 'subsection' || sec[1] === 'subsubsection' ? 'subsection' : 'section',
        startLine: i,
        endLine: i,
        raw,
        displayTitle: sec[2].replace(/\\&/g, '&'),
      })
      i++
      continue
    }

    if (/^\\begin\{(?:equation|align|gather)\*?\}|^\\\[/.test(trimmed)) {
      const startL = i
      const buf: string[] = [raw]
      while (i + 1 < stop && !/\\end\{(?:equation|align|gather)\*?\}|\\\]/.test(lines[i])) {
        i++
        buf.push(lines[i])
      }
      blocks.push({ id: `vb-${startL}`, kind: 'math', startLine: startL, endLine: i, raw: buf.join('\n') })
      i++
      continue
    }

    if (/^\\begin\{(?:itemize|enumerate)\}/.test(trimmed)) {
      const startL = i
      const buf: string[] = [raw]
      while (i + 1 < stop && !/\\end\{(?:itemize|enumerate)\}/.test(lines[i])) {
        i++
        buf.push(lines[i])
      }
      blocks.push({ id: `vb-${startL}`, kind: 'list', startLine: startL, endLine: i, raw: buf.join('\n') })
      i++
      continue
    }

    if (/^\\begin\{(?:table|tabular)\}/.test(trimmed)) {
      const startL = i
      const buf: string[] = [raw]
      const endTag = trimmed.includes('{table}') ? '\\end{table}' : '\\end{tabular}'
      while (i + 1 < stop && !lines[i].includes(endTag)) {
        i++
        buf.push(lines[i])
      }
      blocks.push({ id: `vb-${startL}`, kind: 'table', startLine: startL, endLine: i, raw: buf.join('\n') })
      i++
      continue
    }

    const startL = i
    const buf: string[] = [raw]
    while (
      i + 1 < stop &&
      lines[i + 1].trim() !== '' &&
      !/^\\(?:section|subsection|chapter|begin\{|\[)/.test(lines[i + 1].trim())
    ) {
      i++
      buf.push(lines[i])
    }
    blocks.push({ id: `vb-${startL}`, kind: 'paragraph', startLine: startL, endLine: i, raw: buf.join('\n') })
    i++
  }

  return blocks
}

function renderKatexSafe(tex: string, displayMode: boolean): string {
  const cleaned = tex
    .replace(/\\begin\{(?:equation|align|gather)\*?\}/g, '')
    .replace(/\\end\{(?:equation|align|gather)\*?\}/g, '')
    .replace(/\\\[|\\\]/g, '')
    .replace(/\\label\{[^}]*\}/g, '')
    .trim()
  try {
    return katex.renderToString(cleaned, { displayMode, throwOnError: false, strict: false })
  } catch {
    return cleaned
  }
}

function renderInlineRich(text: string): string {
  const parts = text.split(/(\$[^$]+\$)/g)
  return parts
    .map((p) => {
      if (p.startsWith('$') && p.endsWith('$') && p.length > 2) {
        return renderKatexSafe(p.slice(1, -1), false)
      }
      return p
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/\\textbf\{([^}]*)\}/g, '<strong>$1</strong>')
        .replace(/\\textit\{([^}]*)\}|\\emph\{([^}]*)\}/g, '<em>$1$2</em>')
        .replace(/\\texttt\{([^}]*)\}/g, '<code class="px-1 py-0.5 rounded bg-muted font-mono text-xs">$1</code>')
        .replace(/\\cite[a-z]*\{([^}]*)\}/g, '<span class="px-1.5 py-0.5 rounded bg-primary/15 text-primary text-xs font-medium">[$1]</span>')
        .replace(/\\(?:eq)?ref\{([^}]*)\}/g, '<span class="px-1 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-xs font-medium">§$1</span>')
        .replace(/\\LaTeX\{\}?/g, 'LaTeX')
        .replace(/\\&/g, '&')
        .replace(/\\\\/g, '<br/>')
    })
    .join('')
}

interface LatexVisualEditorProps {
  value: string
  readOnly?: boolean
  onChange: (nextValue: string) => void
  onSelectLine?: (line: number) => void
}

export function LatexVisualEditor({ value, readOnly, onChange, onSelectLine }: LatexVisualEditorProps) {
  const blocks = React.useMemo(() => parseVisualBlocks(value), [value])
  const [editingId, setEditingId] = React.useState<string | null>(null)
  const [draft, setDraft] = React.useState('')

  const startEdit = (block: VisualBlock) => {
    if (readOnly) return
    setEditingId(block.id)
    setDraft(block.raw)
    onSelectLine?.(block.startLine + 1)
  }

  const commitEdit = (block: VisualBlock) => {
    const lines = value.split(/\r?\n/)
    const updated = [...lines.slice(0, block.startLine), ...draft.split(/\r?\n/), ...lines.slice(block.endLine + 1)].join('\n')
    onChange(updated)
    setEditingId(null)
  }

  return (
    <div className="h-full overflow-y-auto bg-background px-6 py-6 sm:px-10">
      <div className="mx-auto max-w-2xl space-y-3">
        <div className="mb-4 flex items-center justify-between rounded-lg border border-border/70 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-2">
            <Edit3 className="h-3.5 w-3.5 text-primary" />
            <span>
              <strong>Visual Mode</strong> — Click any heading, paragraph, list, table, or KaTeX equation to edit inline. Syncs live with Code Mode.
            </span>
          </span>
        </div>

        {blocks.length === 0 && (
          <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            No document body blocks found yet. Switch to <strong>Code</strong> mode to add content inside{' '}
            <code>\begin&#123;document&#125;</code>.
          </div>
        )}

        {blocks.map((block) => {
          const isEditing = editingId === block.id
          if (isEditing) {
            return (
              <div key={block.id} className="rounded-lg border-2 border-primary/60 bg-card p-3 shadow-sm">
                <div className="mb-2 flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                  <span className="uppercase tracking-wider">Editing {block.kind} (Line {block.startLine + 1})</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="rounded px-2 py-0.5 text-xs hover:bg-muted"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => commitEdit(block)}
                      className="inline-flex items-center gap-1 rounded bg-primary px-2.5 py-0.5 text-xs font-medium text-primary-foreground"
                    >
                      <Check className="h-3 w-3" /> Apply
                    </button>
                  </div>
                </div>
                <textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  rows={Math.max(2, draft.split('\n').length + 1)}
                  autoFocus
                  className="w-full resize-y rounded-md border border-border bg-background p-2.5 font-mono text-xs leading-relaxed text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>
            )
          }

          return (
            <div
              key={block.id}
              onClick={() => startEdit(block)}
              className={cn(
                'group relative rounded-lg border border-transparent px-3 py-2 transition-colors',
                !readOnly && 'cursor-pointer hover:border-border hover:bg-muted/35',
              )}
            >
              {block.kind === 'section' && (
                <h2 className="flex items-center gap-2 border-b border-border/60 pb-1 text-lg font-bold text-foreground">
                  <Type className="h-3.5 w-3.5 text-primary opacity-0 transition-opacity group-hover:opacity-100" />
                  {block.displayTitle}
                </h2>
              )}
              {block.kind === 'subsection' && (
                <h3 className="text-base font-semibold text-foreground/90">{block.displayTitle}</h3>
              )}
              {block.kind === 'math' && (
                <div className="rounded-lg border border-border/60 bg-muted/30 px-4 py-3 text-center">
                  <div className="mb-1 flex items-center justify-end text-[10px] text-muted-foreground">
                    <Sigma className="mr-1 h-3 w-3 text-primary" /> Display Math
                  </div>
                  <div dangerouslySetInnerHTML={{ __html: renderKatexSafe(block.raw, true) }} />
                </div>
              )}
              {block.kind === 'list' && (
                <div className="space-y-1 pl-4 text-sm">
                  <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground">
                    <List className="h-3 w-3" /> List
                  </div>
                  {block.raw
                    .split('\n')
                    .filter((l) => l.trim().startsWith('\\item'))
                    .map((item, idx) => (
                      <div
                        key={idx}
                        className="flex items-start gap-2"
                        dangerouslySetInnerHTML={{
                          __html: `<span class="text-primary">•</span><span>${renderInlineRich(item.replace(/^\s*\\item\s*/, ''))}</span>`,
                        }}
                      />
                    ))}
                </div>
              )}
              {block.kind === 'table' && (
                <div className="rounded-lg border border-border/70 bg-card p-3">
                  <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                    <Table2 className="h-3.5 w-3.5 text-primary" /> LaTeX Table Block (Click to edit)
                  </div>
                  <pre className="overflow-x-auto font-mono text-[11px] text-foreground/85">{block.raw}</pre>
                </div>
              )}
              {block.kind === 'paragraph' && (
                <p
                  className="text-sm leading-relaxed text-foreground/90"
                  dangerouslySetInnerHTML={{ __html: renderInlineRich(block.raw) }}
                />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
