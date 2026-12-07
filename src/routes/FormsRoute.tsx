import * as React from 'react'
import {
  ClipboardList,
  Download,
  FileText,
  Eraser,
  FileJson,
  Upload,
  CheckCircle2,
  AlertCircle,
  PenTool,
  Lock,
} from 'lucide-react'
import { toast } from 'sonner'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Label, Textarea } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/misc'
import { Progress } from '@/components/ui/progress'
import { FileDropzone } from '@/components/upload/FileDropzone'
import {
  fillForm,
  inspectForm,
  valuesFromJson,
  valuesToJson,
  type FormFieldInfo,
  type FormInspection,
  type FormValues,
} from '@/lib/pdf/forms'
import { registerSource, releaseDocument, renderPageToCanvas } from '@/lib/pdf/render'
import { downloadBlob, pdfBlob } from '@/lib/utils/download'
import { baseName, formatBytes } from '@/lib/utils/format'
import { addHistory } from '@/lib/storage/repo'
import { cn } from '@/lib/utils/cn'

const isFillable = (f: FormFieldInfo) => !f.readOnly && f.kind !== 'button' && f.kind !== 'signature'

function isFilled(_f: FormFieldInfo, v: FormValues[string] | undefined) {
  if (v === undefined) return false
  if (typeof v === 'boolean') return v
  if (Array.isArray(v)) return v.length > 0
  return v.trim().length > 0
}

const fieldDomId = (name: string) => `ff-${name.replace(/[^\w-]/g, '_')}`

/* ───────────────────────── Page with overlaid inputs ───────────────────────── */

function FormPage({
  sid,
  pageIndex,
  box,
  fields,
  values,
  active,
  onChange,
  onFocusField,
}: {
  sid: string
  pageIndex: number
  box: { x: number; y: number; width: number; height: number }
  fields: FormFieldInfo[]
  values: FormValues
  active: string | null
  onChange: (name: string, v: FormValues[string]) => void
  onFocusField: (name: string) => void
}) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const hostRef = React.useRef<HTMLDivElement>(null)
  const [cssWidth, setCssWidth] = React.useState(0)

  React.useEffect(() => {
    const el = hostRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setCssWidth(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  React.useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || cssWidth === 0) return
    const ac = new AbortController()
    // Widgets are drawn by our own inputs, so render without annotations.
    renderPageToCanvas(sid, pageIndex, canvas, {
      scale: cssWidth / box.width,
      annotations: false,
      signal: ac.signal,
      priority: 2,
    }).catch(() => {})
    return () => ac.abort()
  }, [sid, pageIndex, cssWidth, box.width])

  const k = cssWidth / box.width // px per PDF point

  return (
    <div
      ref={hostRef}
      className="relative w-full overflow-hidden rounded-lg border bg-white shadow-sm"
      style={{ aspectRatio: `${box.width} / ${box.height}` }}
    >
      <canvas ref={canvasRef} className="absolute inset-0 size-full" />
      {k > 0 &&
        fields.flatMap((f) =>
          f.widgets
            .map((w, wi) => ({ w, wi }))
            .filter(({ w }) => w.pageIndex === pageIndex)
            .map(({ w, wi }) => {
              const style: React.CSSProperties = {
                left: (w.x - box.x) * k,
                top: (box.y + box.height - (w.y + w.height)) * k,
                width: Math.max(8, w.width * k),
                height: Math.max(8, w.height * k),
              }
              const v = values[f.name]
              const fontSize = Math.max(8, Math.min(16, w.height * k * (f.kind === 'multiline' ? 0.35 : 0.62)))
              const base = cn(
                'absolute rounded-[3px] border outline-none transition-[background-color,border-color,box-shadow]',
                active === f.name
                  ? 'border-primary bg-primary/10 ring-2 ring-primary/30'
                  : f.required && !isFilled(f, v)
                    ? 'border-amber-500/70 bg-amber-100/50'
                    : 'border-primary/30 bg-sky-100/40 hover:bg-sky-100/70',
                !isFillable(f) && 'cursor-not-allowed opacity-60',
              )
              const key = `${f.name}#${wi}`
              const label = `${f.label}${f.required ? ' (required)' : ''}`
              if (f.kind === 'text' || f.kind === 'multiline') {
                const Comp = f.kind === 'multiline' ? 'textarea' : 'input'
                return (
                  <Comp
                    key={key}
                    aria-label={label}
                    disabled={!isFillable(f)}
                    maxLength={f.maxLength}
                    value={typeof v === 'string' ? v : ''}
                    onFocus={() => onFocusField(f.name)}
                    onChange={(e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(f.name, e.target.value)}
                    className={cn(base, 'resize-none px-1 text-black')}
                    style={{ ...style, fontSize, lineHeight: 1.15 }}
                  />
                )
              }
              if (f.kind === 'checkbox' || f.kind === 'radio') {
                const option = f.kind === 'radio' ? f.options[wi] : undefined
                const checked = f.kind === 'radio' ? v === option : v === true
                return (
                  <button
                    key={key}
                    type="button"
                    role={f.kind === 'radio' ? 'radio' : 'checkbox'}
                    aria-checked={checked}
                    aria-label={option ? `${label}: ${option}` : label}
                    disabled={!isFillable(f)}
                    onFocus={() => onFocusField(f.name)}
                    onClick={() => onChange(f.name, f.kind === 'radio' ? (checked ? '' : (option ?? '')) : !checked)}
                    className={cn(base, 'flex items-center justify-center font-bold text-black')}
                    style={{ ...style, fontSize: Math.max(8, w.height * k * 0.8) }}
                  >
                    {checked ? (f.kind === 'radio' ? '●' : '✓') : ''}
                  </button>
                )
              }
              if (f.kind === 'dropdown') {
                return (
                  <select
                    key={key}
                    aria-label={label}
                    disabled={!isFillable(f)}
                    value={typeof v === 'string' ? v : ''}
                    onFocus={() => onFocusField(f.name)}
                    onChange={(e) => onChange(f.name, e.target.value)}
                    className={cn(base, 'px-0.5 text-black')}
                    style={{ ...style, fontSize }}
                  >
                    <option value="">—</option>
                    {f.options.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                )
              }
              return (
                <button
                  key={key}
                  type="button"
                  aria-label={label}
                  onClick={() => onFocusField(f.name)}
                  className={cn(base, 'flex items-center justify-center text-[10px] text-primary')}
                  style={style}
                  title={f.kind === 'signature' ? 'Signature field: use Sign PDF' : f.label}
                >
                  {f.kind === 'signature' && <PenTool className="size-3" />}
                </button>
              )
            }),
        )}
    </div>
  )
}

/* ───────────────────────── Field list (side panel) ───────────────────────── */

function FieldEditor({
  field,
  value,
  active,
  onChange,
  onFocus,
}: {
  field: FormFieldInfo
  value: FormValues[string] | undefined
  active: boolean
  onChange: (v: FormValues[string]) => void
  onFocus: () => void
}) {
  const id = fieldDomId(field.name)
  const disabled = !isFillable(field)
  const filled = isFilled(field, value)
  return (
    <div
      id={`${id}-row`}
      className={cn(
        'space-y-1.5 rounded-lg border p-2.5 transition-colors',
        active ? 'border-primary/50 bg-primary/5' : 'border-transparent hover:bg-secondary/40',
      )}
    >
      <div className="flex items-center gap-1.5">
        <Label htmlFor={id} className="min-w-0 truncate text-[13px]" title={field.name}>
          {field.label}
        </Label>
        {field.required && <span className="text-destructive">*</span>}
        {field.readOnly && <Lock className="size-3 text-muted-foreground" />}
        {filled && <CheckCircle2 className="ml-auto size-3.5 shrink-0 text-success" />}
      </div>
      {field.kind === 'text' && (
        <Input
          id={id}
          disabled={disabled}
          maxLength={field.maxLength}
          value={typeof value === 'string' ? value : ''}
          onFocus={onFocus}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {field.kind === 'multiline' && (
        <Textarea
          id={id}
          rows={3}
          disabled={disabled}
          maxLength={field.maxLength}
          value={typeof value === 'string' ? value : ''}
          onFocus={onFocus}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {field.kind === 'checkbox' && (
        <div className="flex items-center gap-2">
          <Switch id={id} disabled={disabled} checked={value === true} onFocus={onFocus} onCheckedChange={(c) => onChange(c)} />
          <span className="text-xs text-muted-foreground">{value === true ? 'Checked' : 'Not checked'}</span>
        </div>
      )}
      {(field.kind === 'radio' || field.kind === 'dropdown') && (
        <select
          id={id}
          disabled={disabled}
          value={typeof value === 'string' ? value : ''}
          onFocus={onFocus}
          onChange={(e) => onChange(e.target.value)}
          className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
        >
          <option value="">— Choose —</option>
          {field.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      )}
      {field.kind === 'list' && (
        <select
          id={id}
          multiple
          disabled={disabled}
          value={Array.isArray(value) ? value : []}
          onFocus={onFocus}
          onChange={(e) => onChange(Array.from(e.target.selectedOptions).map((o) => o.value))}
          className="min-h-20 w-full rounded-lg border border-input bg-card p-1 text-sm"
        >
          {field.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      )}
      {field.kind === 'signature' && (
        <p className="text-xs text-muted-foreground">
          Signature field: download the filled form, then add your signature in{' '}
          <Link to="/sign" className="text-primary underline-offset-2 hover:underline">
            Sign PDF
          </Link>
          .
        </p>
      )}
    </div>
  )
}

/* ───────────────────────── Route ───────────────────────── */

export default function FormsRoute() {
  const [file, setFile] = React.useState<File | null>(null)
  const [sid, setSid] = React.useState<string | null>(null)
  const [info, setInfo] = React.useState<FormInspection | null>(null)
  const [values, setValues] = React.useState<FormValues>({})
  const [active, setActive] = React.useState<string | null>(null)
  const [flatten, setFlatten] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [loading, setLoading] = React.useState(false)
  const jsonInputRef = React.useRef<HTMLInputElement>(null)

  React.useEffect(
    () => () => {
      if (sid) releaseDocument(sid).catch(() => {})
    },
    [sid],
  )

  const handleFile = async (files: File[]) => {
    const f = files[0]
    if (!f) return
    setLoading(true)
    try {
      const inspection = await inspectForm(f)
      const id = `forms-${Date.now().toString(36)}`
      registerSource(id, async () => ({ data: f }))
      const initial: FormValues = {}
      inspection.fields.forEach((fl) => (initial[fl.name] = fl.value))
      setFile(f)
      setSid(id)
      setInfo(inspection)
      setValues(initial)
      setActive(null)
      if (inspection.fields.length === 0) {
        toast.info(
          inspection.hasXfa
            ? 'This is an XFA form, which browsers can’t fill. Open it in Adobe Reader instead.'
            : 'No fillable fields found. Use the PDF Workspace to type text anywhere on the page.',
        )
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read PDF')
    } finally {
      setLoading(false)
    }
  }

  const reset = () => {
    setFile(null)
    setInfo(null)
    setSid(null)
    setValues({})
  }

  const setValue = (name: string, v: FormValues[string]) => setValues((prev) => ({ ...prev, [name]: v }))

  const focusField = (name: string) => {
    setActive(name)
    document.getElementById(`${fieldDomId(name)}-row`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  const fields = React.useMemo(() => info?.fields ?? [], [info])
  const fillable = fields.filter(isFillable)
  const required = fillable.filter((f) => f.required)
  const missing = required.filter((f) => !isFilled(f, values[f.name]))
  const filledCount = fillable.filter((f) => isFilled(f, values[f.name])).length
  const pagesWithFields = React.useMemo(() => {
    const set = new Set<number>()
    fields.forEach((f) => f.widgets.forEach((w) => set.add(w.pageIndex)))
    return [...set].sort((a, b) => a - b)
  }, [fields])

  const handleDownload = async () => {
    if (!file) return
    if (missing.length) {
      toast.warning(`${missing.length} required field(s) are empty`, {
        description: missing
          .slice(0, 3)
          .map((f) => f.label)
          .join(', '),
        action: { label: 'Show', onClick: () => focusField(missing[0].name) },
      })
    }
    setBusy(true)
    try {
      const bytes = await fillForm(file, values, { flatten })
      const name = `${baseName(file.name)}-filled.pdf`
      downloadBlob(pdfBlob(bytes), name)
      await addHistory({
        tool: 'forms',
        title: `Filled ${filledCount} form field(s)${flatten ? ' (flattened)' : ''}`,
        inputNames: [file.name],
        outputNames: [name],
        outputSize: bytes.byteLength,
      })
      toast.success(`Saved ${name} (${formatBytes(bytes.byteLength)})`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not fill form')
    } finally {
      setBusy(false)
    }
  }

  const exportJson = () => {
    if (!file) return
    downloadBlob(new Blob([valuesToJson(values)], { type: 'application/json' }), `${baseName(file.name)}-data.json`)
  }

  const importJson = async (f: File) => {
    try {
      const loaded = valuesFromJson(await f.text(), fields)
      setValues((prev) => ({ ...prev, ...loaded }))
      toast.success(`Loaded ${Object.keys(loaded).length} value(s)`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Invalid JSON file')
    }
  }

  const clearAll = () => {
    const blank: FormValues = {}
    fields.forEach((f) => {
      if (!isFillable(f)) return
      blank[f.name] = f.kind === 'checkbox' ? false : f.kind === 'list' ? [] : ''
    })
    setValues((prev) => ({ ...prev, ...blank }))
  }

  return (
    <div className="w-full space-y-6 px-4 py-6 md:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Fill PDF Forms</h1>
          <p className="text-sm text-muted-foreground">
            Type straight into fillable PDF forms (applications, tax and bank forms), then download. Nothing is uploaded.
          </p>
        </div>
      </div>

      {!file || !info ? (
        <FileDropzone
          onFiles={handleFile}
          disabled={loading}
          title={loading ? 'Reading form…' : 'Drop a fillable PDF form'}
          description="Text boxes, checkboxes, radio buttons and dropdowns are detected automatically"
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          {/* Pages */}
          <div className="order-2 space-y-4 lg:order-1">
            {fields.length === 0 ? (
              <Card>
                <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
                  <AlertCircle className="size-8 text-muted-foreground" />
                  <p className="max-w-md text-sm text-muted-foreground">
                    {info.hasXfa
                      ? 'This PDF uses an XFA form, which only Adobe Reader can fill.'
                      : 'This PDF has no fillable fields. You can still type text anywhere on it in the PDF Workspace.'}
                  </p>
                  <div className="flex gap-2">
                    <Button asChild variant="outline" size="sm">
                      <Link to="/workspace">Open PDF Workspace</Link>
                    </Button>
                    <Button variant="ghost" size="sm" onClick={reset}>
                      Choose another file
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ) : (
              pagesWithFields.map((pi) => (
                <div key={pi} className="space-y-1.5">
                  <div className="text-xs font-medium text-muted-foreground">
                    Page {pi + 1} of {info.pageCount}
                  </div>
                  <FormPage
                    sid={sid!}
                    pageIndex={pi}
                    box={info.pageBoxes[pi]}
                    fields={fields}
                    values={values}
                    active={active}
                    onChange={setValue}
                    onFocusField={focusField}
                  />
                </div>
              ))
            )}
          </div>

          {/* Side panel */}
          <div className="order-1 lg:order-2">
            <Card className="lg:sticky lg:top-4">
              <CardHeader className="space-y-3">
                <div className="flex items-start gap-3">
                  <FileText className="mt-0.5 size-5 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <CardTitle className="truncate text-base">{file.name}</CardTitle>
                    <CardDescription>
                      {fillable.length} field(s) · {info.pageCount} page(s)
                    </CardDescription>
                  </div>
                  <Button variant="ghost" size="xs" onClick={reset}>
                    Change
                  </Button>
                </div>
                {fillable.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>
                        {filledCount} / {fillable.length} filled
                      </span>
                      {required.length > 0 &&
                        (missing.length ? (
                          <Badge variant="warning">{missing.length} required left</Badge>
                        ) : (
                          <Badge variant="success">All required filled</Badge>
                        ))}
                    </div>
                    <Progress value={(filledCount / Math.max(1, fillable.length)) * 100} />
                  </div>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                {fields.length > 0 && (
                  <div className="max-h-[46vh] space-y-1 overflow-y-auto pr-1">
                    {fields
                      .filter((f) => f.kind !== 'button')
                      .map((f) => (
                        <FieldEditor
                          key={f.name}
                          field={f}
                          value={values[f.name]}
                          active={active === f.name}
                          onChange={(v) => setValue(f.name, v)}
                          onFocus={() => setActive(f.name)}
                        />
                      ))}
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
                  <div>
                    <Label htmlFor="ff-flatten" className="text-[13px]">
                      Flatten (lock values)
                    </Label>
                    <p className="text-xs text-muted-foreground">Recipients can’t edit the answers.</p>
                  </div>
                  <Switch id="ff-flatten" checked={flatten} onCheckedChange={setFlatten} />
                </div>

                <Button className="w-full" disabled={busy || fields.length === 0} onClick={handleDownload}>
                  <Download className="size-4" />
                  {busy ? 'Saving…' : 'Download filled PDF'}
                </Button>

                <div className="grid grid-cols-3 gap-1.5">
                  <Button variant="outline" size="xs" onClick={clearAll} disabled={!fields.length}>
                    <Eraser className="size-3" /> Clear
                  </Button>
                  <Button variant="outline" size="xs" onClick={exportJson} disabled={!fields.length} title="Save your answers to reuse on this form later">
                    <FileJson className="size-3" /> Save data
                  </Button>
                  <Button variant="outline" size="xs" onClick={() => jsonInputRef.current?.click()} disabled={!fields.length}>
                    <Upload className="size-3" /> Load data
                  </Button>
                  <input
                    ref={jsonInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (f) importJson(f)
                      e.target.value = ''
                    }}
                  />
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {!file && (
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            { icon: ClipboardList, t: 'Fill on the page', d: 'Click any box on the PDF and type, or use the field list.' },
            { icon: FileJson, t: 'Reuse your answers', d: 'Save your data as JSON and load it into the same form next time.' },
            { icon: Lock, t: 'Flatten when done', d: 'Lock the answers so the form can’t be changed after sending.' },
          ].map((x) => (
            <div key={x.t} className="flex gap-3 rounded-xl border bg-card p-4">
              <x.icon className="size-5 shrink-0 text-primary" />
              <div>
                <div className="text-sm font-medium">{x.t}</div>
                <div className="text-xs text-muted-foreground">{x.d}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
