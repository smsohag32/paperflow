import * as React from 'react'
import { diffLines } from 'diff'
import katex from 'katex'
import {
  FileText,
  History,
  RotateCcw,
  Tag,
  Users,
  Copy,
  Check,
  Radio,
  Table2,
  Plus,
  Trash2,
  Sigma,
  ClipboardPaste,
} from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/misc'
import { LATEX_TEMPLATES, type LatexTemplateSpec } from '@/lib/latex/templates'
import { cn } from '@/lib/utils/cn'
import type { LatexCollaborator, LatexRole, LatexSnapshot } from '@/types/latex'

/* ───────────────────────── 1. Template Gallery Modal ───────────────────────── */

export function TemplateGalleryModal({
  open,
  onOpenChange,
  onCreateFromTemplate,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  onCreateFromTemplate: (tpl: LatexTemplateSpec, customName: string) => void
}) {
  const [selected, setSelected] = React.useState<LatexTemplateSpec>(LATEX_TEMPLATES[0])
  const [name, setName] = React.useState('')

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>New LaTeX Project — Template Gallery</DialogTitle>
          <DialogDescription>
            Choose an Overleaf-compatible enterprise template or start from a blank article.
          </DialogDescription>
        </DialogHeader>

        <div className="grid max-h-[55vh] grid-cols-1 gap-3 overflow-y-auto py-2 sm:grid-cols-2">
          {LATEX_TEMPLATES.map((tpl) => {
            const active = selected.id === tpl.id
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => {
                  setSelected(tpl)
                  setName(tpl.name)
                }}
                className={cn(
                  'flex flex-col items-start rounded-xl border p-3.5 text-left transition-all',
                  active
                    ? 'border-primary bg-primary/5 ring-2 ring-primary/25'
                    : 'border-border bg-card hover:border-primary/40',
                )}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-semibold text-sm text-foreground">
                    <FileText className="h-4 w-4 text-primary" />
                    {tpl.name}
                  </span>
                  <Badge variant="outline" className="text-[10px] uppercase">
                    {tpl.compiler}
                  </Badge>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{tpl.description}</p>
                <div className="mt-2.5 flex flex-wrap gap-1">
                  {tpl.tags.map((t) => (
                    <span key={t} className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                      {t}
                    </span>
                  ))}
                </div>
              </button>
            )
          })}
        </div>

        <div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-center">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={`Project name (default: ${selected.name})`}
            className="flex-1"
          />
          <Button
            onClick={() => {
              onCreateFromTemplate(selected, name.trim() || selected.name)
              onOpenChange(false)
              setName('')
            }}
          >
            Create Project
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/* ───────────────────────── 2. Symbol Picker Modal (Ω) ───────────────────────── */

const SYMBOL_GROUPS: { name: string; items: { glyph: string; tex: string }[] }[] = [
  {
    name: 'Greek',
    items: [
      { glyph: 'α', tex: '\\alpha' },
      { glyph: 'β', tex: '\\beta' },
      { glyph: 'γ', tex: '\\gamma' },
      { glyph: 'δ', tex: '\\delta' },
      { glyph: 'ε', tex: '\\varepsilon' },
      { glyph: 'θ', tex: '\\theta' },
      { glyph: 'λ', tex: '\\lambda' },
      { glyph: 'μ', tex: '\\mu' },
      { glyph: 'π', tex: '\\pi' },
      { glyph: 'σ', tex: '\\sigma' },
      { glyph: 'φ', tex: '\\varphi' },
      { glyph: 'ω', tex: '\\omega' },
      { glyph: 'Δ', tex: '\\Delta' },
      { glyph: 'Σ', tex: '\\Sigma' },
      { glyph: 'Ω', tex: '\\Omega' },
      { glyph: '∇', tex: '\\nabla' },
    ],
  },
  {
    name: 'Operators & Calculus',
    items: [
      { glyph: '∑', tex: '\\sum_{i=1}^{n}' },
      { glyph: '∏', tex: '\\prod_{i=1}^{n}' },
      { glyph: '∫', tex: '\\int_{a}^{b}' },
      { glyph: '∂', tex: '\\partial' },
      { glyph: '∞', tex: '\\infty' },
      { glyph: '√', tex: '\\sqrt{x}' },
      { glyph: 'a/b', tex: '\\frac{a}{b}' },
      { glyph: '±', tex: '\\pm' },
      { glyph: '×', tex: '\\times' },
      { glyph: '·', tex: '\\cdot' },
      { glyph: '≤', tex: '\\leq' },
      { glyph: '≥', tex: '\\geq' },
      { glyph: '≠', tex: '\\neq' },
      { glyph: '≈', tex: '\\approx' },
      { glyph: '→', tex: '\\rightarrow' },
      { glyph: '⇒', tex: '\\Rightarrow' },
      { glyph: '∈', tex: '\\in' },
      { glyph: '∀', tex: '\\forall' },
      { glyph: '∃', tex: '\\exists' },
      { glyph: 'ℝ', tex: '\\mathbb{R}' },
    ],
  },
]

export function SymbolPickerModal({
  open,
  onOpenChange,
  onInsert,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  onInsert: (tex: string) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Insert LaTeX Math Symbol</DialogTitle>
          <DialogDescription>Click any symbol to insert its LaTeX command at your cursor.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[55vh] space-y-4 overflow-y-auto py-1">
          {SYMBOL_GROUPS.map((grp) => (
            <div key={grp.name}>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{grp.name}</div>
              <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-8">
                {grp.items.map((item) => (
                  <button
                    key={item.tex}
                    type="button"
                    title={item.tex}
                    onClick={() => {
                      onInsert(item.tex)
                      onOpenChange(false)
                    }}
                    className="flex flex-col items-center justify-center rounded-lg border border-border bg-card p-2 hover:border-primary hover:bg-primary/10"
                  >
                    <span className="text-base font-medium">{item.glyph}</span>
                    <span className="mt-0.5 max-w-full truncate font-mono text-[9px] text-muted-foreground">
                      {item.tex}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/* ───────────────────────── 3. Table Builder Modal ───────────────────────── */

export function TableBuilderModal({
  open,
  onOpenChange,
  onInsert,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  onInsert: (latexTable: string) => void
}) {
  const [mode, setMode] = React.useState<'grid' | 'csv'>('grid')
  const [rows, setRows] = React.useState(3)
  const [cols, setCols] = React.useState(3)
  const [caption, setCaption] = React.useState('Comparison Results')
  const [booktabs, setBooktabs] = React.useState(true)
  const [csvText, setCsvText] = React.useState(
    'Model,Accuracy (%),Latency (ms)\nBaseline,88.4,142\nPaperFlow Local,95.2,34',
  )

  const escapeCell = (s: string) =>
    s
      .trim()
      .replace(/\\/g, '\\textbackslash{}')
      .replace(/([&%$#_{}])/g, '\\$1')

  const buildTex = () => {
    const top = booktabs ? '\\toprule' : '\\hline'
    const mid = booktabs ? '\\midrule' : '\\hline'
    const bot = booktabs ? '\\bottomrule' : '\\hline'

    if (mode === 'csv') {
      const parsedRows = csvText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line) => {
          const sep = line.includes('\t') ? '\t' : ','
          return line.split(sep).map(escapeCell)
        })
      const colCount = Math.max(1, ...parsedRows.map((r) => r.length))
      const align = 'l' + 'c'.repeat(Math.max(0, colCount - 1))
      const header = (parsedRows[0] || ['Col 1']).join(' & ') + ' \\\\'
      const body = parsedRows
        .slice(1)
        .map((r) => r.join(' & ') + ' \\\\')
        .join('\n')
      return `\\begin{table}[h]
\\centering
\\caption{${caption || 'Imported Table'}}
\\label{tab:${(caption || 'table').toLowerCase().replace(/[^a-z0-9]+/g, '_')}}
\\begin{tabular}{${align}}
${top}
${header}
${mid}
${body || 'Data & Value \\\\'}
${bot}
\\end{tabular}
\\end{table}`
    }

    const align = 'l' + 'c'.repeat(Math.max(0, cols - 1))
    const header = Array.from({ length: cols }, (_, c) => `Col ${c + 1}`).join(' & ') + ' \\\\'
    const body = Array.from({ length: Math.max(1, rows - 1) }, (_, r) =>
      Array.from({ length: cols }, (_, c) => `R${r + 1}C${c + 1}`).join(' & ') + ' \\\\',
    ).join('\n')
    return `\\begin{table}[h]
\\centering
\\caption{${caption || 'Table'}}
\\label{tab:${(caption || 'table').toLowerCase().replace(/[^a-z0-9]+/g, '_')}}
\\begin{tabular}{${align}}
${top}
${header}
${mid}
${body}
${bot}
\\end{tabular}
\\end{table}`
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Table2 className="h-4 w-4 text-primary" /> Insert LaTeX Table
          </DialogTitle>
          <DialogDescription>
            Generate a clean grid or paste directly from Excel / Google Sheets / CSV.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-1 text-xs">
          <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5">
            <button
              type="button"
              onClick={() => setMode('grid')}
              className={cn(
                'rounded-md px-3 py-1 font-medium transition-colors',
                mode === 'grid' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              Grid Size
            </button>
            <button
              type="button"
              onClick={() => setMode('csv')}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-3 py-1 font-medium transition-colors',
                mode === 'csv' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <ClipboardPaste className="h-3 w-3" /> Paste CSV / Excel
            </button>
          </div>

          {mode === 'grid' ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-medium">Rows</label>
                <Input type="number" min={2} max={12} value={rows} onChange={(e) => setRows(Number(e.target.value) || 2)} />
              </div>
              <div>
                <label className="mb-1 block font-medium">Columns</label>
                <Input type="number" min={1} max={8} value={cols} onChange={(e) => setCols(Number(e.target.value) || 2)} />
              </div>
            </div>
          ) : (
            <div>
              <label className="mb-1 block font-medium">Paste CSV or Tab-Separated (Excel/Sheets) Data</label>
              <textarea
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                rows={4}
                className="w-full rounded-lg border border-input bg-background p-2 font-mono text-[11px] focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block font-medium">Caption</label>
            <Input value={caption} onChange={(e) => setCaption(e.target.value)} />
          </div>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={booktabs} onChange={(e) => setBooktabs(e.target.checked)} />
            <span>Use publication-grade <code>booktabs</code> rules</span>
          </label>
          <pre className="max-h-40 overflow-auto rounded-lg border border-border bg-muted/40 p-2.5 font-mono text-[11px]">
            {buildTex()}
          </pre>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                onInsert(buildTex())
                onOpenChange(false)
              }}
            >
              Insert Table
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/* ───────────────────────── 3b. Interactive Live Math Studio Modal ───────────────────────── */

const MATH_PRESETS: { label: string; snippet: string }[] = [
  { label: 'Fraction', snippet: '\\frac{a}{b}' },
  { label: 'Integral', snippet: '\\int_{0}^{\\infty} e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}' },
  { label: 'Summation', snippet: '\\sum_{i=1}^{n} x_i^2' },
  { label: 'Matrix', snippet: '\\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix}' },
  { label: 'Cases', snippet: 'f(x) = \\begin{cases} x^2 & x \\ge 0 \\\\ -x & x < 0 \\end{cases}' },
  { label: 'Limit', snippet: '\\lim_{x \\to 0} \\frac{\\sin x}{x} = 1' },
  { label: 'Attention', snippet: '\\mathrm{Attention}(Q,K,V) = \\mathrm{softmax}\\!\\left(\\frac{QK^T}{\\sqrt{d_k}}\\right)V' },
  { label: 'Partial', snippet: '\\frac{\\partial L}{\\partial \\theta}' },
]

export function MathStudioModal({
  open,
  onOpenChange,
  onInsert,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  onInsert: (tex: string) => void
}) {
  const [expr, setExpr] = React.useState('\\sum_{i=1}^{n} \\alpha_i x_i = \\frac{1}{\\sqrt{2\\pi}} \\int_{-\\infty}^{\\infty} e^{-t^2/2}\\,dt')
  const [displayMode, setDisplayMode] = React.useState<'equation' | 'inline'>('equation')

  const renderedHtml = React.useMemo(() => {
    try {
      return katex.renderToString(expr || '\\text{Type LaTeX math below…}', {
        displayMode: displayMode === 'equation',
        throwOnError: false,
        strict: false,
      })
    } catch {
      return expr
    }
  }, [expr, displayMode])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sigma className="h-4 w-4 text-primary" /> Interactive Math Equation Studio (Live KaTeX)
          </DialogTitle>
          <DialogDescription>
            Build or test LaTeX equations with instant live preview, then insert directly into your document.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          {/* Live KaTeX Preview Box */}
          <div className="flex min-h-[88px] items-center justify-center overflow-x-auto rounded-xl border border-border bg-muted/30 p-4 text-lg">
            <div dangerouslySetInnerHTML={{ __html: renderedHtml }} />
          </div>

          {/* Quick Clickable Building Blocks */}
          <div className="flex flex-wrap gap-1.5">
            {MATH_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setExpr((prev) => (prev ? `${prev} + ${p.snippet}` : p.snippet))}
                className="rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium hover:border-primary hover:text-primary"
              >
                + {p.label}
              </button>
            ))}
          </div>

          <textarea
            value={expr}
            onChange={(e) => setExpr(e.target.value)}
            rows={3}
            placeholder="Write LaTeX math expression…"
            className="w-full rounded-lg border border-input bg-background p-2.5 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-primary/40"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setDisplayMode('equation')}
                className={cn(
                  'rounded-md px-2.5 py-1 font-medium',
                  displayMode === 'equation' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground',
                )}
              >
                Numbered Equation
              </button>
              <button
                type="button"
                onClick={() => setDisplayMode('inline')}
                className={cn(
                  'rounded-md px-2.5 py-1 font-medium',
                  displayMode === 'inline' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground',
                )}
              >
                Inline ($...$)
              </button>
            </div>

            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setExpr('')}>
                Clear
              </Button>
              <Button
                size="sm"
                disabled={!expr.trim()}
                onClick={() => {
                  const wrapped =
                    displayMode === 'inline'
                      ? `$${expr.trim()}$`
                      : `\n\\begin{equation}\n${expr.trim()}\n\\end{equation}\n`
                  onInsert(wrapped)
                  onOpenChange(false)
                }}
              >
                Insert Equation
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/* ───────────────────────── 4. Version History & Visual Diff Modal ───────────────────────── */

export function VersionHistoryModal({
  open,
  onOpenChange,
  snapshots,
  activeFilePath,
  currentContent,
  onCreateSnapshot,
  onLabelSnapshot,
  onRestoreSnapshot,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  snapshots: LatexSnapshot[]
  activeFilePath: string
  currentContent: string
  onCreateSnapshot: (label: string) => void
  onLabelSnapshot: (snap: LatexSnapshot, label: string) => void
  onRestoreSnapshot: (snap: LatexSnapshot) => void
}) {
  const [selectedId, setSelectedId] = React.useState<string | null>(snapshots[0]?.id ?? null)
  const [newLabel, setNewLabel] = React.useState('')
  const [renamingSnap, setRenamingSnap] = React.useState<LatexSnapshot | null>(null)

  React.useEffect(() => {
    if (open && snapshots.length > 0 && !snapshots.some((s) => s.id === selectedId)) {
      setSelectedId(snapshots[0].id)
    }
  }, [open, snapshots, selectedId])

  const selected = snapshots.find((s) => s.id === selectedId) ?? snapshots[0]
  const diffParts = React.useMemo(() => {
    if (!selected) return []
    const oldText = selected.files[activeFilePath] ?? ''
    return diffLines(oldText, currentContent)
  }, [selected, activeFilePath, currentContent])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="h-4 w-4 text-primary" /> Full Project Version History & Diff
          </DialogTitle>
          <DialogDescription>
            Compare any historical snapshot against your current <code>{activeFilePath}</code>, label milestones, or restore in 1 click.
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-2">
          <Input
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="Label current version (e.g., Camera Ready v2)"
            className="h-8 text-xs"
          />
          <Button
            size="sm"
            className="h-8 shrink-0"
            onClick={() => {
              onCreateSnapshot(newLabel.trim() || `Checkpoint ${new Date().toLocaleTimeString()}`)
              setNewLabel('')
            }}
          >
            <Tag className="mr-1.5 h-3.5 w-3.5" /> Save Labeled Version
          </Button>
        </div>

        <div className="grid h-[52vh] grid-cols-1 gap-3 overflow-hidden sm:grid-cols-3">
          {/* Timeline list */}
          <div className="space-y-1.5 overflow-y-auto rounded-lg border border-border bg-muted/20 p-2">
            {snapshots.map((snap) => (
              <button
                key={snap.id}
                type="button"
                onClick={() => setSelectedId(snap.id)}
                className={cn(
                  'w-full rounded-lg border p-2.5 text-left text-xs transition-colors',
                  selected?.id === snap.id
                    ? 'border-primary bg-primary/10'
                    : 'border-transparent bg-card hover:border-border',
                )}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold text-foreground">{snap.label || snap.summary}</span>
                  {snap.label && (
                    <Badge variant="secondary" className="text-[9px]">
                      Label
                    </Badge>
                  )}
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">
                  {snap.author} · {new Date(snap.createdAt).toLocaleString()}
                </div>
              </button>
            ))}
          </div>

          {/* Diff viewer */}
          <div className="flex flex-col overflow-hidden rounded-lg border border-border bg-card sm:col-span-2">
            {selected ? (
              <>
                <div className="flex items-center justify-between border-b border-border px-3 py-2 text-xs">
                  <span className="font-medium">
                    Diff: <code>{selected.label || selected.summary}</code> → <strong>Current</strong>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      onClick={() => setRenamingSnap(selected)}
                    >
                      <Tag className="mr-1 h-3 w-3" /> Rename Label
                    </Button>
                    <Button
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => {
                        onRestoreSnapshot(selected)
                        onOpenChange(false)
                      }}
                    >
                      <RotateCcw className="mr-1 h-3 w-3" /> Restore Snapshot
                    </Button>
                  </div>
                </div>
                <div className="flex-1 overflow-auto p-3 font-mono text-[11px] leading-relaxed">
                  {diffParts.map((part, idx) => (
                    <pre
                      key={idx}
                      className={cn(
                        'whitespace-pre-wrap px-2 py-0.5',
                        part.added && 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
                        part.removed && 'bg-destructive/15 text-destructive line-through',
                      )}
                    >
                      {part.value}
                    </pre>
                  ))}
                </div>
              </>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                No snapshots saved yet.
              </div>
            )}
          </div>
        </div>
      </DialogContent>

      <TextPromptDialog
        open={Boolean(renamingSnap)}
        onOpenChange={(v) => !v && setRenamingSnap(null)}
        title="Rename Version Label"
        description="Give this snapshot a clear milestone name."
        placeholder="e.g. Submitted v1"
        initialValue={renamingSnap?.label || ''}
        confirmLabel="Save Label"
        onConfirm={(val) => {
          if (renamingSnap) onLabelSnapshot(renamingSnap, val)
          setRenamingSnap(null)
        }}
      />
    </Dialog>
  )
}

/* ───────────────────────── 5. Share & Real-Time Collaboration Modal ───────────────────────── */

export function ShareCollabModal({
  open,
  onOpenChange,
  projectId,
  collabRoomId,
  collaborators,
  onToggleCollab,
  onAddCollaborator,
  onUpdateRole,
  onRemoveCollaborator,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  projectId: string
  collabRoomId: string | null
  collaborators: LatexCollaborator[]
  onToggleCollab: () => void
  onAddCollaborator: (email: string, role: LatexRole) => void
  onUpdateRole: (id: string, role: LatexRole) => void
  onRemoveCollaborator: (id: string) => void
}) {
  const [email, setEmail] = React.useState('')
  const [role, setRole] = React.useState<LatexRole>('editor')
  const [copied, setCopied] = React.useState(false)

  const shareUrl = `${window.location.origin}/latex?room=${collabRoomId || projectId}`

  const copyLink = () => {
    void navigator.clipboard.writeText(shareUrl)
    setCopied(true)
    toast.success('Live collaboration link copied')
    setTimeout(() => setCopied(false), 1800)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="h-4 w-4 text-primary" /> Share & Real-Time Collaboration (Yjs CRDT)
          </DialogTitle>
          <DialogDescription>
            Manage collaborator roles (Owner, Editor, Reviewer, Viewer) and enable conflict-free real-time CRDT editing.
          </DialogDescription>
        </DialogHeader>

        {/* Live CRDT Room Toggle */}
        <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 p-3">
          <div className="flex items-center gap-2.5">
            <Radio className={cn('h-4 w-4', collabRoomId ? 'animate-pulse text-emerald-500' : 'text-muted-foreground')} />
            <div>
              <div className="text-xs font-semibold">
                Live Yjs CRDT Session: {collabRoomId ? 'Active (Multi-Tab & Room Sync)' : 'Off (Local Single-User)'}
              </div>
              <div className="text-[11px] text-muted-foreground">
                Open this room in another tab or share with teammates for real-time conflict-free editing.
              </div>
            </div>
          </div>
          <Button size="sm" variant={collabRoomId ? 'destructive' : 'default'} onClick={onToggleCollab}>
            {collabRoomId ? 'Disconnect' : 'Start Live Room'}
          </Button>
        </div>

        {/* Share Link */}
        <div className="flex items-center gap-2">
          <Input readOnly value={shareUrl} className="h-8 font-mono text-xs" />
          <Button size="sm" variant="outline" className="h-8 shrink-0 gap-1.5" onClick={copyLink}>
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            Copy Link
          </Button>
        </div>

        {/* Invite Collaborator */}
        <div className="flex items-center gap-2">
          <Input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="teammate@university.edu"
            className="h-8 flex-1 text-xs"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as LatexRole)}
            className="h-8 rounded-md border border-input bg-background px-2 text-xs"
          >
            <option value="editor">Can Edit</option>
            <option value="reviewer">Reviewer (Track Changes)</option>
            <option value="viewer">Read Only</option>
          </select>
          <Button
            size="sm"
            className="h-8 shrink-0"
            onClick={() => {
              if (!email.trim()) return
              onAddCollaborator(email.trim(), role)
              setEmail('')
            }}
          >
            <Plus className="mr-1 h-3.5 w-3.5" /> Invite
          </Button>
        </div>

        {/* Collaborator List */}
        <div className="max-h-48 space-y-1.5 overflow-y-auto">
          {collaborators.map((c) => (
            <div key={c.id} className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2 text-xs">
              <div className="flex items-center gap-2.5">
                <span
                  style={{ backgroundColor: c.color }}
                  className="flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold text-white"
                >
                  {c.name.slice(0, 1).toUpperCase()}
                </span>
                <div>
                  <div className="font-medium text-foreground">
                    {c.name}{' '}
                    {c.online && <span className="ml-1 inline-block h-2 w-2 rounded-full bg-emerald-500" title="Online" />}
                  </div>
                  <div className="text-[11px] text-muted-foreground">{c.email}</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {c.role === 'owner' ? (
                  <Badge variant="secondary" className="text-[10px]">
                    Owner
                  </Badge>
                ) : (
                  <>
                    <select
                      value={c.role}
                      onChange={(e) => onUpdateRole(c.id, e.target.value as LatexRole)}
                      className="h-7 rounded border border-input bg-background px-1.5 text-[11px]"
                    >
                      <option value="editor">Editor</option>
                      <option value="reviewer">Reviewer</option>
                      <option value="viewer">Viewer</option>
                    </select>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                      onClick={() => onRemoveCollaborator(c.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/* ───────────────────────── 6. Shared shadcn Confirm & Prompt Dialogs ───────────────────────── */

export function ConfirmActionDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Delete',
  destructive = true,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  title: string
  description: string
  confirmLabel?: string
  destructive?: boolean
  onConfirm: () => void
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction destructive={destructive} onClick={onConfirm}>
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function TextPromptDialog({
  open,
  onOpenChange,
  title,
  description,
  placeholder,
  initialValue = '',
  confirmLabel = 'Confirm',
  onConfirm,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  title: string
  description?: string
  placeholder?: string
  initialValue?: string
  confirmLabel?: string
  onConfirm: (value: string) => void
}) {
  const [val, setVal] = React.useState(initialValue)
  React.useEffect(() => {
    if (open) setVal(initialValue)
  }, [open, initialValue])

  const submit = () => {
    const trimmed = val.trim()
    if (!trimmed) return
    onConfirm(trimmed)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <div className="space-y-4 pt-1">
          <Input
            value={val}
            onChange={(e) => setVal(e.target.value)}
            placeholder={placeholder}
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                submit()
              }
            }}
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={!val.trim()}>
              {confirmLabel}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
