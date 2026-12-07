import * as React from 'react'
import {
  Workflow,
  Plus,
  Play,
  Trash2,
  ChevronUp,
  ChevronDown,
  Save,
  FileText,
  X,
  AlertCircle,
  Square,
  Lock,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Label } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Progress } from '@/components/ui/progress'
import { Badge } from '@/components/ui/misc'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FileDropzone } from '@/components/upload/FileDropzone'
import {
  BUILT_IN_RECIPES,
  STEP_INFO,
  defaultStep,
  orderSteps,
  runWorkflow,
  validateSteps,
  type Recipe,
  type StepKind,
  type WorkflowStep,
} from '@/lib/pdf/workflow'
import { ensurePdfFile, ACCEPTED_UNIVERSAL_FILES } from '@/lib/pdf/convert'
import { downloadBlob, downloadOutputs, pdfBlob } from '@/lib/utils/download'
import { formatBytes } from '@/lib/utils/format'
import { addHistory } from '@/lib/storage/repo'
import { cn } from '@/lib/utils/cn'

const STORAGE_KEY = 'pf-workflow-recipes'

function loadRecipes(): Recipe[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const list = raw ? (JSON.parse(raw) as Recipe[]) : []
    // Never persist passwords: strip them when loading too, just in case.
    return Array.isArray(list) ? list.map((r) => ({ ...r, steps: r.steps.map(scrub) })) : []
  } catch {
    return []
  }
}

function scrub(s: WorkflowStep): WorkflowStep {
  return s.kind === 'protect' ? { ...s, password: '' } : s
}

const selectCls = 'h-8 rounded-lg border border-input bg-card px-2 text-[13px] outline-none focus-visible:ring-[3px] focus-visible:ring-ring'

function StepEditor({ step, onChange }: { step: WorkflowStep; onChange: (s: WorkflowStep) => void }) {
  // Each editor only patches fields of its own step kind.
  const set = (patch: Record<string, unknown>) => onChange({ ...step, ...patch } as WorkflowStep)
  switch (step.kind) {
    case 'rotate':
      return (
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Angle" className={selectCls} value={step.degrees} onChange={(e) => set({ degrees: Number(e.target.value) as 90 })}>
            <option value={90}>90° right</option>
            <option value={180}>180°</option>
            <option value={270}>90° left</option>
          </select>
          <Input aria-label="Pages to rotate" className="h-8 w-40" value={step.pages} placeholder="all, 1-3, even" onChange={(e) => set({ pages: e.target.value })} />
        </div>
      )
    case 'keepPages':
    case 'removePages':
      return (
        <Input aria-label="Pages" className="h-8 w-52" value={step.pages} placeholder="e.g. 1-3, 5, odd, last" onChange={(e) => set({ pages: e.target.value })} />
      )
    case 'pageNumbers':
      return (
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Position" className={selectCls} value={step.position} onChange={(e) => set({ position: e.target.value as 'bottom-center' })}>
            <option value="bottom-center">Bottom centre</option>
            <option value="bottom-right">Bottom right</option>
            <option value="top-right">Top right</option>
          </select>
          <select aria-label="Format" className={selectCls} value={step.format} onChange={(e) => set({ format: e.target.value as 'n' })}>
            <option value="n-of-total">1 / 10</option>
            <option value="n">1</option>
            <option value="page-n">Page 1</option>
          </select>
          <Label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            Start at
            <Input type="number" min={1} className="h-8 w-16" value={step.startAt} onChange={(e) => set({ startAt: Math.max(1, Number(e.target.value) || 1) })} />
          </Label>
        </div>
      )
    case 'watermark':
      return (
        <div className="flex flex-wrap items-center gap-2">
          <Input aria-label="Watermark text" className="h-8 w-48" value={step.text} onChange={(e) => set({ text: e.target.value })} />
          <select aria-label="Opacity" className={selectCls} value={step.opacity} onChange={(e) => set({ opacity: Number(e.target.value) })}>
            <option value={0.08}>Very light</option>
            <option value={0.15}>Light</option>
            <option value={0.3}>Medium</option>
            <option value={0.5}>Strong</option>
          </select>
        </div>
      )
    case 'metadata':
      return (
        <div className="flex flex-wrap items-center gap-2">
          <Input aria-label="Title" className="h-8 w-48" placeholder="Title" value={step.title} onChange={(e) => set({ title: e.target.value })} />
          <Input aria-label="Author" className="h-8 w-40" placeholder="Author" value={step.author} onChange={(e) => set({ author: e.target.value })} />
        </div>
      )
    case 'compress':
      return (
        <div className="flex flex-wrap items-center gap-3">
          <select aria-label="Compression level" className={selectCls} value={step.preset} onChange={(e) => set({ preset: e.target.value as 'balanced' })}>
            <option value="light">Light (best quality)</option>
            <option value="balanced">Balanced</option>
            <option value="strong">Strong</option>
            <option value="maximum">Maximum (smallest)</option>
          </select>
          <Label className="flex items-center gap-2 text-xs text-muted-foreground">
            <Switch checked={step.grayscale} onCheckedChange={(v) => set({ grayscale: v })} /> Grayscale
          </Label>
        </div>
      )
    case 'protect':
      return (
        <div className="flex flex-wrap items-center gap-3">
          <Input
            aria-label="Password"
            type="password"
            autoComplete="new-password"
            className="h-8 w-48"
            placeholder="Password"
            value={step.password}
            onChange={(e) => set({ password: e.target.value })}
          />
          <Label className="flex items-center gap-2 text-xs text-muted-foreground">
            <Switch checked={step.allowPrinting} onCheckedChange={(v) => set({ allowPrinting: v })} /> Allow printing
          </Label>
        </div>
      )
    default:
      return null
  }
}

export default function WorkflowsRoute() {
  const [files, setFiles] = React.useState<File[]>([])
  const [steps, setSteps] = React.useState<WorkflowStep[]>(BUILT_IN_RECIPES[0].steps)
  const [recipeId, setRecipeId] = React.useState<string | null>(BUILT_IN_RECIPES[0].id)
  const [saved, setSaved] = React.useState<Recipe[]>(loadRecipes)
  const [separately, setSeparately] = React.useState(true)
  const [saveName, setSaveName] = React.useState('')
  const [run, setRun] = React.useState<{ progress: number; label: string } | null>(null)
  const abortRef = React.useRef<AbortController | null>(null)

  const persist = (list: Recipe[]) => {
    setSaved(list)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.map((r) => ({ ...r, steps: r.steps.map(scrub) }))))
  }

  const addFiles = async (incoming: File[]) => {
    const ok: File[] = []
    for (const f of incoming) {
      try {
        ok.push((await ensurePdfFile(f)).file)
      } catch (e) {
        toast.error(`${f.name}: ${e instanceof Error ? e.message : 'unsupported file'}`)
      }
    }
    setFiles((prev) => [...prev, ...ok])
  }

  const applyRecipe = (r: Recipe) => {
    setSteps(r.steps.map((s) => ({ ...s })))
    setRecipeId(r.id)
  }

  const updateStep = (i: number, s: WorkflowStep) => {
    setSteps((prev) => prev.map((x, k) => (k === i ? s : x)))
    setRecipeId(null)
  }
  const moveStep = (i: number, dir: -1 | 1) =>
    setSteps((prev) => {
      const j = i + dir
      if (j < 0 || j >= prev.length) return prev
      const next = [...prev]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })
  const removeStep = (i: number) => {
    setSteps((prev) => prev.filter((_, k) => k !== i))
    setRecipeId(null)
  }
  const addStep = (kind: StepKind) => {
    setSteps((prev) => orderSteps([...prev, defaultStep(kind)]))
    setRecipeId(null)
  }

  const saveRecipe = () => {
    const name = saveName.trim()
    if (!name) return
    const r: Recipe = { id: `r-${Date.now().toString(36)}`, name, steps: steps.map(scrub) }
    persist([...saved.filter((x) => x.name !== name), r])
    setRecipeId(r.id)
    setSaveName('')
    toast.success(`Saved “${name}”`, { description: steps.some((s) => s.kind === 'protect') ? 'Passwords are never saved.' : undefined })
  }

  const errors = validateSteps(steps)
  const ordered = orderSteps(steps)

  const handleRun = async () => {
    if (!files.length || errors.length) return
    const ac = new AbortController()
    abortRef.current = ac
    setRun({ progress: 0, label: 'Starting…' })
    const t0 = performance.now()
    try {
      const outputs = await runWorkflow(files, steps, {
        separately: separately && files.length > 1,
        signal: ac.signal,
        onProgress: setRun,
      })
      if (outputs.length === 1) downloadBlob(pdfBlob(outputs[0].bytes), outputs[0].name)
      else await downloadOutputs(outputs.map((o) => ({ name: o.name, blob: pdfBlob(o.bytes) })), 'workflow-results.zip')
      const inSize = files.reduce((n, f) => n + f.size, 0)
      const outSize = outputs.reduce((n, o) => n + o.bytes.byteLength, 0)
      await addHistory({
        tool: 'workflows',
        title: `Workflow: ${ordered.map((s) => STEP_INFO[s.kind].label).join(' → ')}`,
        inputNames: files.map((f) => f.name),
        outputNames: outputs.map((o) => o.name),
        outputSize: outSize,
      })
      toast.success(`Done in ${((performance.now() - t0) / 1000).toFixed(1)}s`, {
        description: `${outputs.length} file(s) · ${formatBytes(inSize)} → ${formatBytes(outSize)}`,
      })
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') toast.info('Workflow cancelled')
      else toast.error(e instanceof Error ? e.message : 'Workflow failed')
    } finally {
      setRun(null)
      abortRef.current = null
    }
  }

  const allRecipes = [...BUILT_IN_RECIPES, ...saved]

  return (
    <div className="w-full space-y-6 px-4 py-6 md:px-6 lg:px-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Workflows</h1>
        <p className="text-sm text-muted-foreground">
          Chain several actions (number pages, watermark, compress, protect…) and run them in one click, on one file or many.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
        {/* Files */}
        <Card className="lg:self-start">
          <CardHeader>
            <CardTitle className="text-base">1. Files</CardTitle>
            <CardDescription>PDFs, images or Word files</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <FileDropzone
              multiple
              compact
              accept={ACCEPTED_UNIVERSAL_FILES}
              onFiles={addFiles}
              title={files.length ? 'Add more files' : 'Drop files here'}
            />
            {files.length > 0 && (
              <ul className="max-h-64 space-y-1 overflow-y-auto">
                {files.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm">
                    <FileText className="size-4 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{formatBytes(f.size)}</span>
                    <Button variant="ghost" size="icon-xs" aria-label={`Remove ${f.name}`} onClick={() => setFiles((p) => p.filter((_, k) => k !== i))}>
                      <X className="size-3.5" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {files.length > 1 && (
              <div className="flex items-start gap-3 rounded-lg bg-secondary/50 p-3">
                <Switch id="wf-sep" checked={separately} onCheckedChange={setSeparately} />
                <Label htmlFor="wf-sep" className="text-[13px] leading-snug">
                  {separately ? 'Process each file separately (ZIP)' : 'Merge into one PDF first'}
                  <span className="block text-xs font-normal text-muted-foreground">
                    {separately ? `${files.length} outputs` : 'One combined output'}
                  </span>
                </Label>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Steps */}
        <Card>
          <CardHeader className="space-y-3">
            <div>
              <CardTitle className="text-base">2. Steps</CardTitle>
              <CardDescription>Start from a recipe or build your own</CardDescription>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {allRecipes.map((r) => (
                <span key={r.id} className="inline-flex">
                  <button
                    type="button"
                    onClick={() => applyRecipe(r)}
                    title={r.description}
                    className={cn(
                      'h-8 rounded-full border px-3 text-[13px] transition-colors',
                      recipeId === r.id ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:border-primary/50',
                      !r.builtIn && 'rounded-r-none',
                    )}
                  >
                    {r.name}
                  </button>
                  {!r.builtIn && (
                    <button
                      type="button"
                      aria-label={`Delete recipe ${r.name}`}
                      onClick={() => persist(saved.filter((x) => x.id !== r.id))}
                      className="h-8 rounded-r-full border border-l-0 px-2 text-muted-foreground hover:text-destructive"
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {steps.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed py-10 text-center text-sm text-muted-foreground">
                <Workflow className="size-7" />
                No steps yet. Add one below.
              </div>
            ) : (
              <ol className="space-y-2">
                {steps.map((s, i) => (
                  <li key={i} className="rounded-xl border bg-card p-3">
                    <div className="flex items-center gap-2">
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                        {i + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-sm font-medium">
                          {STEP_INFO[s.kind].label}
                          {s.kind === 'protect' && <Lock className="size-3 text-muted-foreground" />}
                        </div>
                        <div className="text-xs text-muted-foreground">{STEP_INFO[s.kind].description}</div>
                      </div>
                      <Button variant="ghost" size="icon-xs" aria-label="Move up" disabled={i === 0} onClick={() => moveStep(i, -1)}>
                        <ChevronUp className="size-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon-xs" aria-label="Move down" disabled={i === steps.length - 1} onClick={() => moveStep(i, 1)}>
                        <ChevronDown className="size-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon-xs" aria-label="Remove step" className="hover:text-destructive" onClick={() => removeStep(i)}>
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                    <div className="mt-2 pl-8 empty:hidden">
                      <StepEditor step={s} onChange={(n) => updateStep(i, n)} />
                    </div>
                  </li>
                ))}
              </ol>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm">
                    <Plus className="size-4" /> Add step
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-72">
                  {(Object.keys(STEP_INFO) as StepKind[]).map((k) => (
                    <DropdownMenuItem key={k} onSelect={() => addStep(k)} className="flex-col items-start gap-0">
                      <span>{STEP_INFO[k].label}</span>
                      <span className="text-xs text-muted-foreground">{STEP_INFO[k].description}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <div className="ml-auto flex items-center gap-1.5">
                <Input
                  aria-label="Recipe name"
                  placeholder="Save as recipe…"
                  className="h-8 w-44"
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && saveRecipe()}
                />
                <Button variant="outline" size="sm" disabled={!saveName.trim() || !steps.length} onClick={saveRecipe}>
                  <Save className="size-4" />
                </Button>
              </div>
            </div>

            {steps.length > 1 && (
              <p className="text-xs text-muted-foreground">
                Runs as: {ordered.map((s) => STEP_INFO[s.kind].label).join(' → ')}
              </p>
            )}

            {files.length > 0 && errors.length > 0 && (
              <div className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-xs">
                {errors.map((e) => (
                  <div key={e} className="flex items-center gap-1.5">
                    <AlertCircle className="size-3.5 shrink-0 text-amber-600" /> {e}
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2 border-t pt-4">
              {run && (
                <div className="space-y-1">
                  <Progress value={run.progress * 100} />
                  <div className="truncate text-xs text-muted-foreground">{run.label}</div>
                </div>
              )}
              <div className="flex items-center gap-2">
                <Button className="flex-1" disabled={!files.length || errors.length > 0 || !!run} onClick={handleRun}>
                  <Play className="size-4" />
                  {run ? 'Running…' : files.length ? `Run on ${files.length} file(s)` : 'Add files to run'}
                </Button>
                {run && (
                  <Button variant="outline" onClick={() => abortRef.current?.abort()}>
                    <Square className="size-4" /> Cancel
                  </Button>
                )}
              </div>
              {files.length > 0 && !run && (
                <div className="flex justify-center">
                  <Badge variant="secondary">
                    {separately && files.length > 1 ? `${files.length} separate outputs (ZIP)` : 'One PDF output'}
                  </Badge>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
