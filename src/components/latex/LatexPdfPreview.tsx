import * as React from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import {
  RefreshCw,
  Download,
  FileWarning,
  AlertCircle,
  AlertTriangle,
  Info,
  ZoomIn,
  ZoomOut,
  ChevronDown,
  ChevronUp,
  Moon,
  Sparkles,
  FileOutput,
  ExternalLink,
  CheckCircle2,
  Loader2,
  Terminal,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { closePdf, openPdf } from '@/lib/pdf/pdfjs'
import { downloadBlob } from '@/lib/utils/download'
import { cn } from '@/lib/utils/cn'
import type { LatexCompileResult, LatexDiagnostic, LatexSyncBlock } from '@/types/latex'

interface LatexPdfPreviewProps {
  result: LatexCompileResult | null
  compiling: boolean
  autoCompile: boolean
  draftMode: boolean
  highlightSync: LatexSyncBlock | null
  onRecompile: (opts?: { clean?: boolean }) => void
  onToggleAutoCompile: () => void
  onToggleDraftMode: () => void
  onJumpToDiagnostic: (diag: LatexDiagnostic) => void
  onAskAiFix: (diag: LatexDiagnostic) => void
  onInverseSync: (page: number, yRatio: number, matchedText?: string) => void
  onOpenInWorkspace: () => void
}

export function LatexPdfPreview({
  result,
  compiling,
  autoCompile,
  draftMode,
  highlightSync,
  onRecompile,
  onToggleAutoCompile,
  onToggleDraftMode,
  onJumpToDiagnostic,
  onAskAiFix,
  onInverseSync,
  onOpenInWorkspace,
}: LatexPdfPreviewProps) {
  const [viewMode, setViewMode] = React.useState<'pdf' | 'logs'>('pdf')
  const [logSubTab, setLogSubTab] = React.useState<'parsed' | 'raw' | 'outputs'>('parsed')
  const [zoom, setZoom] = React.useState(1.0)
  const [invertPdf, setInvertPdf] = React.useState(false)
  const [currentPage, setCurrentPage] = React.useState(1)
  const [numPages, setNumPages] = React.useState(0)
  const [pdfDoc, setPdfDoc] = React.useState<PDFDocumentProxy | null>(null)
  const pageRefs = React.useRef<Map<number, HTMLDivElement>>(new Map())

  const errorCount = result?.diagnostics.filter((d) => d.severity === 'error').length ?? 0
  const warnCount = result?.diagnostics.filter((d) => d.severity === 'warning').length ?? 0

  React.useEffect(() => {
    let cancelled = false
    let loadedDoc: PDFDocumentProxy | null = null
    if (!result?.pdfBlob) {
      setPdfDoc(null)
      setNumPages(0)
      return
    }
    openPdf(result.pdfBlob)
      .then((doc) => {
        if (cancelled) {
          void closePdf(doc)
          return
        }
        loadedDoc = doc
        setPdfDoc(doc)
        setNumPages(doc.numPages)
        setCurrentPage((p) => Math.min(Math.max(1, p), doc.numPages))
      })
      .catch(() => {
        if (!cancelled) {
          setPdfDoc(null)
          setNumPages(0)
        }
      })
    return () => {
      cancelled = true
      if (loadedDoc) void closePdf(loadedDoc)
    }
  }, [result?.pdfBlob])

  // Forward SyncTeX scroll to target page
  React.useEffect(() => {
    if (!highlightSync) return
    setViewMode('pdf')
    setCurrentPage(highlightSync.page)
    const el = pageRefs.current.get(highlightSync.page)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [highlightSync])

  const scrollToPage = (p: number) => {
    const safe = Math.min(Math.max(1, p), Math.max(1, numPages))
    setCurrentPage(safe)
    pageRefs.current.get(safe)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="flex h-full flex-col bg-[var(--canvas)]">
      {/* Overleaf-style Right Pane Toolbar */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-2.5">
        <div className="flex items-center gap-1.5">
          {/* Green Recompile Split Button */}
          <div className="inline-flex items-center overflow-hidden rounded-md shadow-xs">
            <button
              type="button"
              onClick={() => onRecompile()}
              disabled={compiling}
              className="inline-flex h-7 items-center gap-1.5 bg-emerald-600 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
            >
              {compiling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              <span>{compiling ? 'Compiling…' : 'Recompile'}</span>
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Compile options"
                  className="inline-flex h-7 items-center border-l border-emerald-700/60 bg-emerald-600 px-1.5 text-white transition-colors hover:bg-emerald-700"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56">
                <DropdownMenuItem onClick={() => onRecompile()}>
                  <RefreshCw className="mr-2 h-3.5 w-3.5" /> Recompile Now (Ctrl+S)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onRecompile({ clean: true })}>
                  <Terminal className="mr-2 h-3.5 w-3.5" /> Recompile from Scratch
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onToggleAutoCompile}>
                  <CheckCircle2 className={cn('mr-2 h-3.5 w-3.5', autoCompile ? 'text-emerald-500' : 'opacity-30')} />
                  Auto-Compile: {autoCompile ? 'ON' : 'OFF'}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onToggleDraftMode}>
                  <CheckCircle2 className={cn('mr-2 h-3.5 w-3.5', draftMode ? 'text-emerald-500' : 'opacity-30')} />
                  Fast Draft Mode: {draftMode ? 'ON' : 'OFF'}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {/* Logs & Output Files toggle button */}
          <Button
            size="sm"
            variant={viewMode === 'logs' ? 'secondary' : 'ghost'}
            className="h-7 gap-1 px-2 text-xs"
            onClick={() => setViewMode((m) => (m === 'logs' ? 'pdf' : 'logs'))}
            title="Logs and output files"
          >
            <FileWarning className="h-3.5 w-3.5" />
            {errorCount > 0 && (
              <span className="rounded bg-destructive/15 px-1 text-[10px] font-bold text-destructive">{errorCount}</span>
            )}
            {warnCount > 0 && (
              <span className="rounded bg-amber-500/15 px-1 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                {warnCount}
              </span>
            )}
          </Button>

          {/* Download PDF */}
          <Button
            size="sm"
            variant="ghost"
            className="h-7 w-7 p-0"
            disabled={!result?.pdfBlob}
            title="Download compiled PDF"
            onClick={() => result?.pdfBlob && downloadBlob(result.pdfBlob, 'output.pdf')}
          >
            <Download className="h-3.5 w-3.5" />
          </Button>

          {/* Open in PaperFlow PDF Workspace */}
          <Button
            size="sm"
            variant="ghost"
            className="hidden h-7 gap-1 px-2 text-xs xl:inline-flex"
            disabled={!result?.pdfBlob}
            title="Open compiled PDF in PaperFlow PDF Workspace"
            onClick={onOpenInWorkspace}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>PDF Studio</span>
          </Button>
        </div>

        {/* Right side: Page nav + Zoom + Night PDF */}
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant={invertPdf ? 'secondary' : 'ghost'}
            className="h-7 w-7 p-0"
            title="Toggle Night / Invert PDF preview"
            onClick={() => setInvertPdf((v) => !v)}
          >
            <Moon className="h-3.5 w-3.5" />
          </Button>

          {numPages > 0 && viewMode === 'pdf' && (
            <div className="flex items-center gap-0.5 text-xs text-muted-foreground">
              <Button
                size="sm"
                variant="ghost"
                className="h-7 w-6 p-0"
                disabled={currentPage <= 1}
                onClick={() => scrollToPage(currentPage - 1)}
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </Button>
              <span className="min-w-[44px] text-center font-mono text-[11px]">
                {currentPage} / {numPages}
              </span>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 w-6 p-0"
                disabled={currentPage >= numPages}
                onClick={() => scrollToPage(currentPage + 1)}
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}

          <div className="flex items-center gap-0.5">
            <Button
              size="sm"
              variant="ghost"
              className="h-7 w-6 p-0"
              onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(2)))}
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </Button>
            <button
              type="button"
              onClick={() => setZoom(1.0)}
              className="min-w-[40px] rounded px-1 py-0.5 text-center font-mono text-[11px] text-muted-foreground hover:bg-muted"
              title="Reset zoom to 100%"
            >
              {Math.round(zoom * 100)}%
            </button>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 w-6 p-0"
              onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.1).toFixed(2)))}
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Main Content Area: PDF Canvas OR Logs & Output Files */}
      {viewMode === 'logs' ? (
        <div className="flex min-h-0 flex-1 flex-col bg-background">
          <div className="flex items-center justify-between border-b border-border px-3 py-1.5">
            <div className="flex items-center gap-1">
              {(['parsed', 'raw', 'outputs'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setLogSubTab(tab)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors',
                    logSubTab === tab ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted',
                  )}
                >
                  {tab === 'parsed'
                    ? `Diagnostics (${result?.diagnostics.length ?? 0})`
                    : tab === 'raw'
                      ? 'Raw TeX Log'
                      : `Output Files (${result?.auxFiles.length ?? 0})`}
                </button>
              ))}
            </div>
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setViewMode('pdf')}>
              Back to PDF
            </Button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {logSubTab === 'parsed' && (
              <div className="space-y-2">
                {(!result || result.diagnostics.length === 0) && (
                  <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>
                      Clean build! No errors or warnings detected
                      {result ? ` (${result.durationMs} ms, ${result.pageCount} pages)` : ''}.
                    </span>
                  </div>
                )}
                {result?.diagnostics.map((d) => (
                  <div
                    key={d.id}
                    className={cn(
                      'rounded-lg border p-2.5 text-xs',
                      d.severity === 'error'
                        ? 'border-destructive/40 bg-destructive/5'
                        : d.severity === 'warning'
                          ? 'border-amber-500/40 bg-amber-500/5'
                          : 'border-border bg-card',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onJumpToDiagnostic(d)}
                        className="flex items-start gap-2 text-left hover:underline"
                      >
                        {d.severity === 'error' ? (
                          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
                        ) : d.severity === 'warning' ? (
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                        ) : (
                          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-500" />
                        )}
                        <div>
                          <div className="font-mono text-[11px] font-semibold text-foreground">
                            {d.filePath} : line {d.line}
                          </div>
                          <div className="mt-0.5 text-muted-foreground">{d.message}</div>
                        </div>
                      </button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-6 shrink-0 gap-1 px-2 text-[11px]"
                        onClick={() => onAskAiFix(d)}
                      >
                        <Sparkles className="h-3 w-3 text-primary" /> Fix with AI
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {logSubTab === 'raw' && (
              <pre className="whitespace-pre-wrap rounded-lg border border-border bg-card p-3 font-mono text-[11px] leading-relaxed text-foreground/90">
                {result?.rawLog || 'No compilation log yet. Click Recompile to build.'}
              </pre>
            )}

            {logSubTab === 'outputs' && (
              <div className="space-y-2">
                {result?.auxFiles.map((af) => (
                  <div
                    key={af.name}
                    className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 font-mono">
                      <FileOutput className="h-3.5 w-3.5 text-primary" />
                      <span>{af.name}</span>
                      <span className="text-[11px] text-muted-foreground">({af.content.length} B)</span>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 gap-1 text-xs"
                      onClick={() => downloadBlob(new Blob([af.content], { type: 'text/plain' }), af.name)}
                    >
                      <Download className="h-3 w-3" /> Download
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5">
          {!pdfDoc && (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-sm text-muted-foreground">
              {compiling ? (
                <>
                  <Loader2 className="h-7 w-7 animate-spin text-emerald-500" />
                  <span>Compiling LaTeX document…</span>
                </>
              ) : (
                <>
                  <span>Click Recompile to render your PDF preview.</span>
                  <Button size="sm" onClick={() => onRecompile()}>
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Recompile
                  </Button>
                </>
              )}
            </div>
          )}

          {pdfDoc && (
            <div className="mx-auto flex flex-col items-center gap-4">
              {Array.from({ length: numPages }, (_, idx) => idx + 1).map((pageNum) => (
                <div
                  key={pageNum}
                  ref={(el) => {
                    if (el) pageRefs.current.set(pageNum, el)
                    else pageRefs.current.delete(pageNum)
                  }}
                  onDoubleClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect()
                    const yRatio = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
                    const sel = window.getSelection()?.toString().trim()
                    onInverseSync(pageNum, yRatio, sel || undefined)
                  }}
                  title="Click or select any text on the PDF to highlight & jump to the exact LaTeX source"
                  className="relative overflow-hidden rounded-sm bg-white shadow-[var(--page-shadow)] ring-1 ring-black/10"
                >
                  <PdfPageCanvas
                    pdfDoc={pdfDoc}
                    pageNumber={pageNum}
                    zoom={zoom}
                    invert={invertPdf}
                    onSyncText={(yRatio, text) => onInverseSync(pageNum, yRatio, text)}
                  />
                  {highlightSync && highlightSync.page === pageNum && (
                    <div
                      style={{ top: `${Math.round(highlightSync.yRatio * 100)}%` }}
                      className="pointer-events-none absolute inset-x-0 h-6 -translate-y-1/2 animate-pulse bg-amber-400/35 ring-1 ring-amber-500/60"
                    />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Subtle Bottom Status Strip */}
      <div className="flex h-6 shrink-0 items-center justify-between border-t border-border bg-card px-3 text-[11px] text-muted-foreground">
        <span>
          {result
            ? `${result.engine} (${result.backend}) · ${result.durationMs} ms · ${result.pageCount} page${result.pageCount === 1 ? '' : 's'}`
            : 'Ready to compile'}
        </span>
        <span className="hidden sm:inline">Click or mark any PDF text to highlight in LaTeX editor</span>
      </div>
    </div>
  )
}

interface TextSpanBox {
  id: string
  str: string
  left: number
  top: number
  width: number
  height: number
  fontSize: number
  yRatio: number
}

function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  zoom,
  invert,
  onSyncText,
}: {
  pdfDoc: PDFDocumentProxy
  pageNumber: number
  zoom: number
  invert: boolean
  onSyncText: (yRatio: number, matchedText: string) => void
}) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null)
  const [spans, setSpans] = React.useState<TextSpanBox[]>([])
  const [activeSpanId, setActiveSpanId] = React.useState<string | null>(null)
  const [pageSize, setPageSize] = React.useState<{ w: number; h: number }>({ w: 0, h: 0 })

  React.useEffect(() => {
    let cancelled = false
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null

    pdfDoc
      .getPage(pageNumber)
      .then(async (page) => {
        if (cancelled) return
        const canvas = canvasRef.current
        if (!canvas) return
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const viewport = page.getViewport({ scale: zoom })
        const cssW = Math.floor(viewport.width)
        const cssH = Math.floor(viewport.height)
        setPageSize({ w: cssW, h: cssH })

        canvas.width = Math.floor(viewport.width * dpr)
        canvas.height = Math.floor(viewport.height * dpr)
        canvas.style.width = `${cssW}px`
        canvas.style.height = `${cssH}px`
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        renderTask = page.render({ canvas, canvasContext: ctx, viewport })
        await renderTask.promise

        if (cancelled) return
        const textContent = await page.getTextContent()
        if (cancelled) return

        const boxes: TextSpanBox[] = []
        const vt = viewport.transform
        textContent.items.forEach((rawItem, idx) => {
          const item = rawItem as { str?: string; transform?: number[]; width?: number; height?: number }
          if (!item.str || !item.str.trim() || !item.transform) return
          // Apply viewport transform to PDF text matrix
          const tx = vt[0] * item.transform[4] + vt[2] * item.transform[5] + vt[4]
          const ty = vt[1] * item.transform[4] + vt[3] * item.transform[5] + vt[5]
          const fontSize = Math.max(8, Math.hypot(item.transform[0], item.transform[1]) * zoom)
          const w = Math.max(10, (item.width ?? item.str.length * 5) * zoom)
          const h = Math.max(fontSize * 1.15, (item.height ?? fontSize) * zoom)
          const top = Math.max(0, ty - h * 0.85)
          boxes.push({
            id: `p${pageNumber}-s${idx}`,
            str: item.str,
            left: Math.max(0, tx),
            top,
            width: w,
            height: h,
            fontSize,
            yRatio: cssH > 0 ? Math.max(0, Math.min(1, top / cssH)) : 0,
          })
        })
        setSpans(boxes)
      })
      .catch(() => {
        /* ignore cancelled render */
      })

    return () => {
      cancelled = true
      renderTask?.cancel()
    }
  }, [pdfDoc, pageNumber, zoom])

  const handleLayerMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    const sel = window.getSelection()?.toString().trim()
    if (!sel || sel.length < 2) return
    const rect = e.currentTarget.getBoundingClientRect()
    const yRatio = rect.height > 0 ? Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)) : 0
    onSyncText(yRatio, sel)
  }

  return (
    <div className="relative select-text" style={{ width: pageSize.w || undefined, height: pageSize.h || undefined }}>
      <canvas
        ref={canvasRef}
        className={cn('block transition-[filter]', invert && 'invert hue-rotate-180 brightness-95 contrast-95')}
      />
      {/* Interactive Overleaf-style PDF Text Layer (click or drag-mark to sync with LaTeX editor) */}
      <div
        onMouseUp={handleLayerMouseUp}
        className="absolute inset-0 cursor-text overflow-hidden"
      >
        {spans.map((sp) => (
          <span
            key={sp.id}
            style={{
              left: `${sp.left}px`,
              top: `${sp.top}px`,
              minWidth: `${sp.width}px`,
              height: `${sp.height}px`,
              fontSize: `${sp.fontSize}px`,
              lineHeight: 1,
            }}
            onClick={(e) => {
              const sel = window.getSelection()?.toString().trim()
              if (sel && sel.length >= 2) return // handled by mouseUp drag-selection
              e.stopPropagation()
              setActiveSpanId(sp.id)
              onSyncText(sp.yRatio, sp.str)
              window.setTimeout(() => setActiveSpanId((curr) => (curr === sp.id ? null : curr)), 1800)
            }}
            className={cn(
              'absolute whitespace-pre rounded-[2px] text-transparent transition-colors selection:bg-amber-400/45 selection:text-transparent hover:bg-emerald-500/15',
              activeSpanId === sp.id && 'bg-amber-400/40 ring-1 ring-amber-500/70',
            )}
          >
            {sp.str}
          </span>
        ))}
      </div>
    </div>
  )
}
