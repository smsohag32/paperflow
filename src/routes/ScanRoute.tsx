import * as React from 'react'
import {
  Camera,
  ImagePlus,
  Download,
  Trash2,
  RotateCw,
  Crop,
  ChevronLeft,
  ChevronRight,
  X,
  Check,
  ScanLine,
  Maximize,
  SwitchCamera,
  Zap,
} from 'lucide-react'
import { toast } from 'sonner'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input, Label } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Segmented } from '@/components/ui/radio'
import { Progress } from '@/components/ui/progress'
import { Badge } from '@/components/ui/misc'
import { FileDropzone } from '@/components/upload/FileDropzone'
import {
  SCAN_FILTERS,
  applyScanFilter,
  canvasToBlob,
  detectDocumentQuad,
  fileToCanvas,
  fullQuad,
  rotateCanvas,
  warpQuad,
  type Quad,
  type ScanFilter,
} from '@/lib/image/scanner'
import { imagesToPdf } from '@/lib/pdf/convert'
import { downloadBlob, pdfBlob } from '@/lib/utils/download'
import { formatBytes } from '@/lib/utils/format'
import { addHistory } from '@/lib/storage/repo'
import { cn } from '@/lib/utils/cn'

interface ScanPage {
  id: string
  raw: HTMLCanvasElement
  quad: Quad
  autoDetected: boolean
  warped: HTMLCanvasElement | null
  filter: ScanFilter
  thumb: string
}

let seq = 0
const pid = () => `scan-${(seq++).toString(36)}`

function makeThumb(canvas: HTMLCanvasElement): string {
  const k = Math.min(1, 320 / Math.max(canvas.width, canvas.height))
  const c = document.createElement('canvas')
  c.width = Math.round(canvas.width * k)
  c.height = Math.round(canvas.height * k)
  c.getContext('2d')!.drawImage(canvas, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.8)
}

function processPage(p: ScanPage): ScanPage {
  const warped = warpQuad(p.raw, p.quad)
  return { ...p, warped, thumb: makeThumb(applyScanFilter(scaled(warped, 640), p.filter)) }
}

/** Cheap downscale for thumbnails so filters stay fast. */
function scaled(src: HTMLCanvasElement, maxSide: number) {
  const k = Math.min(1, maxSide / Math.max(src.width, src.height))
  if (k === 1) return src
  const c = document.createElement('canvas')
  c.width = Math.round(src.width * k)
  c.height = Math.round(src.height * k)
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height)
  return c
}

/* ───────────────────────── Corner editor ───────────────────────── */

function CropEditor({
  page,
  onCancel,
  onDone,
}: {
  page: ScanPage
  onCancel: () => void
  onDone: (p: ScanPage) => void
}) {
  const [raw, setRaw] = React.useState(page.raw)
  const [quad, setQuad] = React.useState<Quad>(page.quad)
  const [drag, setDrag] = React.useState<number | null>(null)
  const svgRef = React.useRef<SVGSVGElement>(null)
  const src = React.useMemo(() => raw.toDataURL('image/jpeg', 0.85), [raw])
  const W = raw.width
  const H = raw.height
  const handleR = Math.max(W, H) * 0.022

  const toImage = (e: React.PointerEvent) => {
    const svg = svgRef.current!
    const r = svg.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(W, ((e.clientX - r.left) / r.width) * W)),
      y: Math.max(0, Math.min(H, ((e.clientY - r.top) / r.height) * H)),
    }
  }

  const rotate = () => {
    const next = rotateCanvas(raw, 90)
    setRaw(next)
    setQuad(detectDocumentQuad(next, next.width, next.height) ?? fullQuad(next.width, next.height))
  }

  const nudge = (i: number, e: React.KeyboardEvent) => {
    const step = (e.shiftKey ? 0.02 : 0.005) * Math.max(W, H)
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
    if (!d) return
    e.preventDefault()
    setQuad((q) => q.map((p, k) => (k === i ? { x: Math.max(0, Math.min(W, p.x + d[0])), y: Math.max(0, Math.min(H, p.y + d[1])) } : p)) as Quad)
  }

  const names = ['top-left', 'top-right', 'bottom-right', 'bottom-left']

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-semibold">Adjust corners</h2>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            const q = detectDocumentQuad(raw, W, H)
            if (q) setQuad(q)
            else toast.info('Could not find the page edges. Drag the corners by hand.')
          }}
        >
          <ScanLine className="size-4" /> Auto-detect
        </Button>
        <Button variant="outline" size="sm" onClick={() => setQuad(fullQuad(W, H))}>
          <Maximize className="size-4" /> Whole photo
        </Button>
        <Button variant="outline" size="sm" onClick={rotate}>
          <RotateCw className="size-4" /> Rotate
        </Button>
      </div>
      <div className="flex justify-center rounded-xl bg-neutral-900 p-3">
        <div className="relative inline-block max-h-[65vh]" style={{ aspectRatio: `${W} / ${H}` }}>
          <img src={src} alt="Captured page" className="block max-h-[65vh] w-auto select-none" draggable={false} />
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="absolute inset-0 size-full touch-none"
            onPointerMove={(e) => {
              if (drag === null) return
              const p = toImage(e)
              setQuad((q) => q.map((c, i) => (i === drag ? p : c)) as Quad)
            }}
            onPointerUp={() => setDrag(null)}
            onPointerLeave={() => setDrag(null)}
          >
            <path
              fillRule="evenodd"
              fill="rgba(0,0,0,0.5)"
              d={`M0 0H${W}V${H}H0Z M${quad.map((p) => `${p.x} ${p.y}`).join(' L')}Z`}
            />
            <polygon
              points={quad.map((p) => `${p.x},${p.y}`).join(' ')}
              fill="none"
              stroke="#6366f1"
              strokeWidth={handleR * 0.25}
            />
            {quad.map((p, i) => (
              <circle
                key={i}
                cx={p.x}
                cy={p.y}
                r={handleR}
                tabIndex={0}
                role="slider"
                aria-label={`Move ${names[i]} corner (arrow keys)`}
                aria-valuetext={`${Math.round(p.x)}, ${Math.round(p.y)}`}
                fill="rgba(99,102,241,0.25)"
                stroke="#fff"
                strokeWidth={handleR * 0.25}
                className="cursor-grab outline-none focus:fill-[rgba(99,102,241,0.6)]"
                onPointerDown={(e) => {
                  ;(e.target as Element).setPointerCapture?.(e.pointerId)
                  setDrag(i)
                }}
                onKeyDown={(e) => nudge(i, e)}
              />
            ))}
          </svg>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button onClick={() => onDone(processPage({ ...page, raw, quad }))}>
          <Check className="size-4" /> Apply crop
        </Button>
      </div>
    </div>
  )
}

/* ───────────────────────── Camera ───────────────────────── */

function CameraView({ onCapture, onClose, count }: { onCapture: (c: HTMLCanvasElement) => void; onClose: () => void; count: number }) {
  const videoRef = React.useRef<HTMLVideoElement>(null)
  const [facing, setFacing] = React.useState<'environment' | 'user'>('environment')
  const [ready, setReady] = React.useState(false)
  const [flash, setFlash] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    let stream: MediaStream | null = null
    let cancelled = false
    setReady(false)
    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: { ideal: facing }, width: { ideal: 3840 }, height: { ideal: 2160 } },
        audio: false,
      })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop())
        stream = s
        const v = videoRef.current
        if (v) {
          v.srcObject = s
          v.play().then(() => setReady(true)).catch(() => setReady(true))
        }
      })
      .catch((e: Error) => {
        setError(
          e.name === 'NotAllowedError'
            ? 'Camera permission was denied. Allow camera access in your browser settings, or upload photos instead.'
            : e.name === 'NotFoundError'
              ? 'No camera found on this device. Upload photos instead.'
              : `Camera unavailable: ${e.message}`,
        )
      })
    return () => {
      cancelled = true
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [facing])

  const capture = () => {
    const v = videoRef.current
    if (!v || !v.videoWidth) return
    const c = document.createElement('canvas')
    c.width = v.videoWidth
    c.height = v.videoHeight
    c.getContext('2d')!.drawImage(v, 0, 0)
    setFlash(true)
    setTimeout(() => setFlash(false), 150)
    onCapture(c)
  }

  if (error) {
    return (
      <Card>
        <CardContent className="space-y-3 py-10 text-center">
          <Camera className="mx-auto size-8 text-muted-foreground" />
          <p className="mx-auto max-w-md text-sm text-muted-foreground">{error}</p>
          <Button variant="outline" onClick={onClose}>
            Back
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="relative overflow-hidden rounded-2xl bg-black">
      <video ref={videoRef} playsInline muted className="mx-auto max-h-[70vh] w-full object-contain" />
      {!ready && <div className="absolute inset-0 flex items-center justify-center text-sm text-white/70">Starting camera…</div>}
      <div className={cn('pointer-events-none absolute inset-0 bg-white transition-opacity duration-150', flash ? 'opacity-80' : 'opacity-0')} />
      {/* Framing guide */}
      <div className="pointer-events-none absolute inset-[8%] rounded-lg border-2 border-dashed border-white/40" />
      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-4 bg-gradient-to-t from-black/80 to-transparent p-4">
        <Button variant="secondary" size="sm" onClick={onClose}>
          <X className="size-4" /> {count ? `Done (${count})` : 'Close'}
        </Button>
        <button
          type="button"
          aria-label="Capture page"
          disabled={!ready}
          onClick={capture}
          className="size-16 rounded-full border-4 border-white bg-white/30 transition-transform active:scale-90 disabled:opacity-40"
        />
        <Button
          variant="secondary"
          size="icon-sm"
          aria-label="Switch camera"
          onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))}
        >
          <SwitchCamera className="size-4" />
        </Button>
      </div>
    </div>
  )
}

/* ───────────────────────── Route ───────────────────────── */

export default function ScanRoute() {
  const [pages, setPages] = React.useState<ScanPage[]>([])
  const [mode, setMode] = React.useState<'list' | 'camera'>('list')
  const [editing, setEditing] = React.useState<string | null>(null)
  const [quick, setQuick] = React.useState(true)
  const [defaultFilter, setDefaultFilter] = React.useState<ScanFilter>('magic')
  const [pageSize, setPageSize] = React.useState<'a4' | 'letter' | 'fit'>('a4')
  const [name, setName] = React.useState(() => `Scan ${new Date().toISOString().slice(0, 10)}`)
  const [progress, setProgress] = React.useState<number | null>(null)
  const photoInputRef = React.useRef<HTMLInputElement>(null)
  const canUseCamera = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

  const addCanvas = React.useCallback(
    (raw: HTMLCanvasElement, openEditor: boolean) => {
      const detected = detectDocumentQuad(raw, raw.width, raw.height)
      const base: ScanPage = {
        id: pid(),
        raw,
        quad: detected ?? fullQuad(raw.width, raw.height),
        autoDetected: !!detected,
        warped: null,
        filter: defaultFilter,
        thumb: '',
      }
      const page = processPage(base)
      setPages((ps) => [...ps, page])
      if (openEditor) setEditing(page.id)
      return page
    },
    [defaultFilter],
  )

  const addPhotos = async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith('image/'))
    if (!images.length) {
      toast.error('Choose image files (JPG, PNG, HEIC from your phone camera, …)')
      return
    }
    setProgress(0)
    try {
      for (let i = 0; i < images.length; i++) {
        try {
          addCanvas(await fileToCanvas(images[i]), images.length === 1 && !quick)
        } catch {
          toast.error(`${images[i].name}: this image format isn't supported by your browser`)
        }
        setProgress((i + 1) / images.length)
        // Let the UI breathe between heavy warps.
        await new Promise((r) => setTimeout(r, 0))
      }
    } finally {
      setProgress(null)
    }
  }

  const update = (id: string, patch: Partial<ScanPage>) => setPages((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)))

  const setFilter = (p: ScanPage, filter: ScanFilter) => {
    if (!p.warped) return
    update(p.id, { filter, thumb: makeThumb(applyScanFilter(scaled(p.warped, 640), filter)) })
  }

  const move = (i: number, dir: -1 | 1) =>
    setPages((ps) => {
      const j = i + dir
      if (j < 0 || j >= ps.length) return ps
      const next = [...ps]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })

  const exportPdf = async () => {
    if (!pages.length) return
    setProgress(0.02)
    try {
      const files: File[] = []
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i]
        const img = applyScanFilter(p.warped ?? warpQuad(p.raw, p.quad), p.filter)
        const blob = await canvasToBlob(img, 'image/jpeg', p.filter === 'bw' ? 0.8 : 0.86)
        files.push(new File([blob], `page-${i + 1}.jpg`, { type: 'image/jpeg' }))
        setProgress(((i + 1) / pages.length) * 0.7)
        await new Promise((r) => setTimeout(r, 0))
      }
      const bytes = await imagesToPdf(files, {
        pageSize,
        orientation: 'portrait',
        margin: 0,
        fitMode: 'fit',
        align: 'center',
        bgColor: '#ffffff',
        onProgress: (x) => setProgress(0.7 + x * 0.3),
      })
      const out = `${name.trim().replace(/\.pdf$/i, '') || 'scan'}.pdf`
      downloadBlob(pdfBlob(bytes), out)
      await addHistory({
        tool: 'scan',
        title: `Scanned ${pages.length} page(s)`,
        inputNames: [],
        outputNames: [out],
        outputSize: bytes.byteLength,
      })
      toast.success(`Saved ${out} (${formatBytes(bytes.byteLength)})`, {
        description: 'Want searchable text? Open it in OCR.',
      })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed')
    } finally {
      setProgress(null)
    }
  }

  const editingPage = pages.find((p) => p.id === editing)

  return (
    <div className="w-full space-y-6 px-4 py-6 md:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Camera Scanner</h1>
          <p className="text-sm text-muted-foreground">
            Photograph documents, receipts or notes: the page edges are found and straightened automatically, then saved as a clean PDF.
          </p>
        </div>
        {pages.length > 0 && <Badge variant="primary">{pages.length} page(s)</Badge>}
      </div>

      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        multiple
        className="sr-only"
        onChange={(e) => {
          if (e.target.files) addPhotos(Array.from(e.target.files))
          e.target.value = ''
        }}
      />

      {editingPage ? (
        <CropEditor
          key={editingPage.id}
          page={editingPage}
          onCancel={() => setEditing(null)}
          onDone={(p) => {
            update(p.id, { ...p, autoDetected: true })
            setEditing(null)
          }}
        />
      ) : mode === 'camera' ? (
        <CameraView
          count={pages.length}
          onClose={() => setMode('list')}
          onCapture={(c) => {
            const page = addCanvas(c, !quick)
            if (!quick) setMode('list')
            else if (!page.autoDetected) toast.info('Page edges not found: the whole photo was kept. Tap Crop later to adjust.')
          }}
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              disabled={!canUseCamera}
              onClick={() => setMode('camera')}
              className="flex items-center gap-4 rounded-2xl border bg-card p-5 text-left shadow-xs transition hover:border-primary/50 hover:bg-primary/5 disabled:opacity-50"
            >
              <span className="flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                <Camera className="size-6" />
              </span>
              <span>
                <span className="block font-medium">Use camera</span>
                <span className="block text-xs text-muted-foreground">
                  {canUseCamera ? 'Snap pages one after another' : 'Camera not available in this browser'}
                </span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => photoInputRef.current?.click()}
              className="flex items-center gap-4 rounded-2xl border bg-card p-5 text-left shadow-xs transition hover:border-primary/50 hover:bg-primary/5"
            >
              <span className="flex size-12 items-center justify-center rounded-xl bg-secondary">
                <ImagePlus className="size-6" />
              </span>
              <span>
                <span className="block font-medium">Upload photos</span>
                <span className="block text-xs text-muted-foreground">From your gallery, or take a photo on mobile</span>
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border bg-card px-4 py-3">
            <div className="flex items-center gap-2">
              <Switch id="scan-quick" checked={quick} onCheckedChange={setQuick} />
              <Label htmlFor="scan-quick" className="flex items-center gap-1 text-[13px]">
                <Zap className="size-3.5 text-primary" /> Quick mode (auto-crop, keep shooting)
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[13px] text-muted-foreground">Filter for new pages</span>
              <select
                aria-label="Default filter"
                value={defaultFilter}
                onChange={(e) => setDefaultFilter(e.target.value as ScanFilter)}
                className="h-8 rounded-lg border border-input bg-card px-2 text-[13px]"
              >
                {SCAN_FILTERS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {progress !== null && <Progress value={progress * 100} />}

          {pages.length === 0 ? (
            <FileDropzone
              multiple
              accept="image/*"
              onFiles={addPhotos}
              compact
              title="…or drop photos of documents here"
              description="JPG, PNG, WebP: several at once becomes a multi-page PDF"
            />
          ) : (
            <>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {pages.map((p, i) => (
                  <div key={p.id} className="group space-y-2 rounded-xl border bg-card p-2 shadow-xs">
                    <div className="relative flex aspect-[1/1.3] items-center justify-center overflow-hidden rounded-lg bg-secondary/50">
                      {p.thumb && <img src={p.thumb} alt={`Page ${i + 1}`} className="max-h-full max-w-full object-contain" />}
                      <span className="absolute top-1.5 left-1.5 rounded-md bg-black/60 px-1.5 text-[11px] font-medium text-white">{i + 1}</span>
                      {!p.autoDetected && (
                        <span className="absolute top-1.5 right-1.5 rounded-md bg-amber-500 px-1.5 text-[10px] font-medium text-white" title="Edges not detected">
                          Check crop
                        </span>
                      )}
                    </div>
                    <select
                      aria-label={`Filter for page ${i + 1}`}
                      value={p.filter}
                      onChange={(e) => setFilter(p, e.target.value as ScanFilter)}
                      className="h-7 w-full rounded-md border border-input bg-card px-1.5 text-xs"
                    >
                      {SCAN_FILTERS.map((f) => (
                        <option key={f.value} value={f.value}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                    <div className="flex justify-between">
                      <Button variant="ghost" size="icon-xs" aria-label={`Move page ${i + 1} left`} disabled={i === 0} onClick={() => move(i, -1)}>
                        <ChevronLeft className="size-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon-xs" aria-label={`Crop page ${i + 1}`} onClick={() => setEditing(p.id)}>
                        <Crop className="size-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Rotate page ${i + 1}`}
                        onClick={() => {
                          const raw = rotateCanvas(p.raw, 90)
                          const quad = detectDocumentQuad(raw, raw.width, raw.height) ?? fullQuad(raw.width, raw.height)
                          update(p.id, processPage({ ...p, raw, quad }))
                        }}
                      >
                        <RotateCw className="size-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Delete page ${i + 1}`}
                        className="hover:text-destructive"
                        onClick={() => setPages((ps) => ps.filter((x) => x.id !== p.id))}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Move page ${i + 1} right`}
                        disabled={i === pages.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        <ChevronRight className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 rounded-xl border bg-background/95 p-3 shadow-lg backdrop-blur">
                <Input aria-label="File name" value={name} onChange={(e) => setName(e.target.value)} className="max-w-xs" />
                <Segmented
                  value={pageSize}
                  onValueChange={setPageSize}
                  options={[
                    { value: 'a4', label: 'A4' },
                    { value: 'letter', label: 'Letter' },
                    { value: 'fit', label: 'Fit photo' },
                  ]}
                />
                <div className="ml-auto flex items-center gap-2">
                  <Button variant="ghost" size="sm" asChild>
                    <Link to="/ocr">Make searchable (OCR)</Link>
                  </Button>
                  <Button onClick={exportPdf} disabled={progress !== null}>
                    <Download className="size-4" /> Save PDF
                  </Button>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
