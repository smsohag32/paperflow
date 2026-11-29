import * as React from 'react'
import { useNavigate } from 'react-router'
import {
  ScanText,
  Download,
  Copy,
  X,
  FileSearch,
  AlertTriangle,
  FileEdit,
  CheckCircle2,
  MousePointerClick,
  Sparkles,
  FileText,
  ChevronDown,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input, Label } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Badge } from '@/components/ui/misc'
import { FileDropzone } from '@/components/upload/FileDropzone'
import {
  buildSearchablePdf,
  detectScannedScript,
  OCR_LANGUAGES,
  ocrResultsToTextLayers,
  runOcrOnPdf,
  type OcrPageResult,
} from '@/lib/ocr/ocr'
import { convertedTextLayers, type UnicodeTextSpan } from '@/lib/pdf/convert'
import { parsePageRange } from '@/lib/pdf/page-range'
import { getPageCount } from '@/lib/pdf/ops'
import { downloadBlob, pdfBlob } from '@/lib/utils/download'
import { baseName, formatBytes } from '@/lib/utils/format'
import { useWorkspace } from '@/stores/workspace'
import { cn } from '@/lib/utils/cn'

type OcrMode = 'selectable' | 'extract'

const LANG_PRESETS: { label: string; codes: string[] }[] = [
  { label: 'English + বাংলা (Recommended)', codes: ['eng', 'ben'] },
  { label: 'বাংলা Only', codes: ['ben'] },
  { label: 'English Only', codes: ['eng'] },
  { label: 'English + हिन्दी', codes: ['eng', 'hin'] },
  { label: 'English + العربية', codes: ['eng', 'ara'] },
]

export default function OcrRoute() {
  const navigate = useNavigate()
  const openWorkspaceFile = useWorkspace((s) => s.openFile)

  const [mode, setMode] = React.useState<OcrMode>('selectable')
  const [file, setFile] = React.useState<File | null>(null)
  const [pageCount, setPageCount] = React.useState(1)
  const [autoDetectLang, setAutoDetectLang] = React.useState(true)
  const [detectedScriptLabel, setDetectedScriptLabel] = React.useState<string | null>(null)
  const [languages, setLanguages] = React.useState<string[]>(['eng', 'ben'])
  const [showAllLangs, setShowAllLangs] = React.useState(false)
  const [pageExpr, setPageExpr] = React.useState('')

  const [running, setRunning] = React.useState(false)
  const [progress, setProgress] = React.useState(0)
  const [stage, setStage] = React.useState('')
  const [results, setResults] = React.useState<OcrPageResult[]>([])
  const [searchableResult, setSearchableResult] = React.useState<{
    bytes: Uint8Array
    textLayers: UnicodeTextSpan[][]
    name: string
  } | null>(null)
  const [openingWorkspace, setOpeningWorkspace] = React.useState(false)
  const [searchTerm, setSearchTerm] = React.useState('')
  const abortRef = React.useRef<AbortController | null>(null)

  const handleFile = async (files: File[]) => {
    const f = files[0]
    if (!f) return
    setFile(f)
    setResults([])
    setSearchableResult(null)
    setDetectedScriptLabel(null)
    if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) {
      try {
        const n = await getPageCount(f)
        setPageCount(n)
        setPageExpr('')
      } catch {
        setPageCount(1)
      }
    } else {
      setPageCount(1)
      setPageExpr('')
    }
  }

  const toggleLang = (code: string) => {
    setAutoDetectLang(false)
    setLanguages((prev) =>
      prev.includes(code) ? (prev.length > 1 ? prev.filter((c) => c !== code) : prev) : [...prev, code],
    )
  }

  const startOcr = async () => {
    if (!file) return
    let pages: number[] | undefined
    if (pageExpr.trim() && pageCount > 1) {
      try {
        pages = parsePageRange(pageExpr, pageCount)
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Invalid page range')
        return
      }
    }
    const ac = new AbortController()
    abortRef.current = ac
    setRunning(true)
    setProgress(0.03)
    setStage(autoDetectLang ? 'Auto-detecting document script (Page 1)…' : 'Loading local OCR engine…')
    setResults([])
    setSearchableResult(null)
    setDetectedScriptLabel(null)
    try {
      let activeLangs = languages
      if (autoDetectLang) {
        const detected = await detectScannedScript(file, { signal: ac.signal })
        activeLangs = detected.languages
        setLanguages(activeLangs)
        const names = activeLangs
          .map((c) => OCR_LANGUAGES.find((l) => l.code === c)?.nativeName ?? c)
          .join(' + ')
        setDetectedScriptLabel(`${detected.script} (${names})`)
        setStage(`Detected ${detected.script} → running ${names} OCR…`)
        setProgress(0.1)
      }

      const res = await runOcrOnPdf(file, {
        languages: activeLangs,
        pages,
        dpi: 220,
        signal: ac.signal,
        onProgress: (p) => {
          const base = autoDetectLang ? 0.1 : 0
          const span = mode === 'selectable' ? 0.8 : 0.9
          const overall = base + ((p.pageIndex + p.progress) / Math.max(1, p.totalPages)) * span
          setProgress(overall)
          setStage(`Page ${p.pageIndex + 1}/${p.totalPages} — ${p.stage}`)
        },
      })
      setResults(res)

      if (mode === 'selectable') {
        setStage('Embedding selectable text layer into PDF…')
        setProgress(0.95)
        const bytes = await buildSearchablePdf(file, res)
        const textLayers = ocrResultsToTextLayers(res, pageCount)
        const outName = `${baseName(file.name)}-selectable.pdf`
        setSearchableResult({ bytes, textLayers, name: outName })
        setProgress(1)
        toast.success('Selectable PDF ready! Download or open in PDF Workspace.')
      } else {
        setProgress(1)
        toast.success(`OCR completed for ${res.length} page(s)`)
      }
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') {
        toast.error(
          e instanceof Error
            ? e.message
            : 'OCR failed. Verify internet if downloading a new language for the first time.',
        )
      }
    } finally {
      setRunning(false)
      abortRef.current = null
    }
  }

  const handleBuildAndDownloadSelectable = async () => {
    if (searchableResult) {
      downloadBlob(pdfBlob(searchableResult.bytes), searchableResult.name)
      return
    }
    if (!file || !results.length) return
    try {
      const bytes = await buildSearchablePdf(file, results)
      const textLayers = ocrResultsToTextLayers(results, pageCount)
      const outName = `${baseName(file.name)}-selectable.pdf`
      setSearchableResult({ bytes, textLayers, name: outName })
      downloadBlob(pdfBlob(bytes), outName)
      toast.success('Selectable PDF downloaded!')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to build selectable PDF')
    }
  }

  const handleOpenInWorkspace = async () => {
    if (!file) return
    setOpeningWorkspace(true)
    try {
      let target = searchableResult
      if (!target && results.length > 0) {
        const bytes = await buildSearchablePdf(file, results)
        const textLayers = ocrResultsToTextLayers(results, pageCount)
        target = { bytes, textLayers, name: `${baseName(file.name)}-selectable.pdf` }
        setSearchableResult(target)
      }
      if (!target) return
      const outFile = new File([pdfBlob(target.bytes)], target.name, {
        type: 'application/pdf',
        lastModified: Date.now(),
      })
      convertedTextLayers.set(outFile, target.textLayers)
      await openWorkspaceFile(outFile)
      navigate('/workspace')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to open in PDF Workspace')
    } finally {
      setOpeningWorkspace(false)
    }
  }

  const fullText = results.map((r) => `--- Page ${r.pageIndex + 1} (${r.confidence}% conf) ---\n${r.text}`).join('\n\n')
  const avgConfidence = results.length
    ? Math.round(results.reduce((s, r) => s + r.confidence, 0) / results.length)
    : 0
  const totalWords = results.reduce((s, r) => s + r.words.length, 0)

  return (
    <div className="w-full space-y-6 p-4 pb-16 sm:p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary ring-1 ring-primary/20">
            <ScanText className="size-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">OCR &amp; Selectable PDF</h1>
              <Badge variant="secondary" className="gap-1 text-[11px]">
                <Sparkles className="size-3 text-primary" /> 100% Local · EN + বাংলা
              </Badge>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Turn scanned/image PDFs into selectable, copyable &amp; searchable PDFs — or extract plain text locally.
            </p>
          </div>
        </div>
        {file && (
          <Button
            variant="outline"
            size="sm"
            disabled={running}
            onClick={() => {
              setFile(null)
              setResults([])
              setSearchableResult(null)
            }}
          >
            <X className="size-3.5" /> Change File
          </Button>
        )}
      </div>

      {/* Mode Switcher Cards — Super Clear Separation */}
      <div className="grid gap-3 sm:grid-cols-2">
        <button
          type="button"
          disabled={running}
          onClick={() => setMode('selectable')}
          className={cn(
            'flex cursor-pointer items-start gap-3.5 rounded-xl border p-4 text-left transition-all',
            mode === 'selectable'
              ? 'border-primary bg-primary/8 ring-2 ring-primary/20'
              : 'border-border/80 bg-card hover:border-primary/40',
          )}
        >
          <div
            className={cn(
              'flex size-10 shrink-0 items-center justify-center rounded-lg',
              mode === 'selectable' ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground',
            )}
          >
            <MousePointerClick className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="text-sm font-semibold">Make Scanned PDF Selectable</p>
              <Badge variant="secondary" className="text-[10px]">
                Recommended
              </Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Adds an invisible selectable Bangla + English text layer so you can select, copy, highlight &amp; search in PDF Workspace.
            </p>
          </div>
        </button>

        <button
          type="button"
          disabled={running}
          onClick={() => setMode('extract')}
          className={cn(
            'flex cursor-pointer items-start gap-3.5 rounded-xl border p-4 text-left transition-all',
            mode === 'extract'
              ? 'border-primary bg-primary/8 ring-2 ring-primary/20'
              : 'border-border/80 bg-card hover:border-primary/40',
          )}
        >
          <div
            className={cn(
              'flex size-10 shrink-0 items-center justify-center rounded-lg',
              mode === 'extract' ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground',
            )}
          >
            <FileText className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Extract Text (OCR to TXT / JSON)</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Read text out of scanned PDFs or photos, search inside results, copy to clipboard, or export TXT/JSON.
            </p>
          </div>
        </button>
      </div>

      {/* Main Setup Card */}
      <Card>
        <CardContent className="space-y-5 p-5">
          <FileDropzone
            compact={Boolean(file)}
            accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
            onFiles={handleFile}
            title={
              file
                ? `${file.name} (${formatBytes(file.size)} · ${pageCount} page${pageCount === 1 ? '' : 's'})`
                : 'Drop a scanned PDF or image here'
            }
            description="Supports Bangla, English, Hindi, Arabic & 6+ languages — processed 100% locally in your browser."
          />

          {/* Zero-Friction Default Language Bar (Collapsible) */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-secondary/25 px-3 py-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-muted-foreground">OCR Language:</span>
                {autoDetectLang ? (
                  <Badge variant="secondary" className="gap-1 bg-primary/12 font-medium text-primary">
                    <Sparkles className="size-3" />
                    {detectedScriptLabel ? `Auto: ${detectedScriptLabel}` : 'Auto-Detect Script (Recommended)'}
                  </Badge>
                ) : (
                  <Badge variant="secondary" className="font-medium">
                    {languages
                      .map((code) => OCR_LANGUAGES.find((l) => l.code === code)?.nativeName ?? code)
                      .join(' + ')}
                  </Badge>
                )}
              </div>
              <button
                type="button"
                disabled={running}
                onClick={() => setShowAllLangs((v) => !v)}
                className="flex cursor-pointer items-center gap-1 text-xs font-medium text-primary hover:underline disabled:opacity-50"
              >
                {showAllLangs ? 'Done' : 'Change language'}
                <ChevronDown className={cn('size-3.5 transition-transform', showAllLangs && 'rotate-180')} />
              </button>
            </div>

            {showAllLangs && (
              <div className="space-y-3 rounded-xl border border-border/70 bg-secondary/20 p-3.5">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => setAutoDetectLang(true)}
                    className={cn(
                      'cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                      autoDetectLang
                        ? 'border-primary bg-primary/12 text-primary'
                        : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground',
                    )}
                  >
                    Auto-Detect Script
                  </button>
                  {LANG_PRESETS.map((preset) => {
                    const active =
                      !autoDetectLang &&
                      preset.codes.length === languages.length &&
                      preset.codes.every((c) => languages.includes(c))
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        disabled={running}
                        onClick={() => {
                          setAutoDetectLang(false)
                          setLanguages(preset.codes)
                        }}
                        className={cn(
                          'cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                          active
                            ? 'border-primary bg-primary/12 text-primary'
                            : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground',
                        )}
                      >
                        {preset.label}
                      </button>
                    )
                  })}
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {OCR_LANGUAGES.map((lang) => {
                    const checked = languages.includes(lang.code)
                    return (
                      <label
                        key={lang.code}
                        className={cn(
                          'flex cursor-pointer items-center gap-2 rounded-lg border bg-card px-2.5 py-2 text-xs',
                          checked ? 'border-primary bg-primary/5' : 'hover:bg-secondary/40',
                        )}
                      >
                        <Checkbox checked={checked} onCheckedChange={() => toggleLang(lang.code)} />
                        <span className="truncate font-medium">{lang.name}</span>
                        <span className="ml-auto text-[10px] text-muted-foreground">{lang.approxSizeMB}M</span>
                      </label>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          {file && pageCount > 1 && (
            <div className="max-w-xs space-y-1">
              <Label htmlFor="ocr-page-range">Pages to process (blank = all {pageCount})</Label>
              <Input
                id="ocr-page-range"
                value={pageExpr}
                onChange={(e) => setPageExpr(e.target.value)}
                placeholder={`All ${pageCount} pages (or e.g. 1-5)`}
                disabled={running}
              />
            </div>
          )}

          {/* Action / Progress */}
          {!running ? (
            <Button size="lg" className="gap-2" onClick={startOcr} disabled={!file}>
              {mode === 'selectable' ? (
                <>
                  <MousePointerClick className="size-4" /> Make PDF Selectable &amp; Searchable
                </>
              ) : (
                <>
                  <ScanText className="size-4" /> Run OCR Text Extraction
                </>
              )}
            </Button>
          ) : (
            <div className="space-y-2.5 rounded-xl border border-primary/30 bg-primary/5 p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium">{stage}</span>
                <span className="font-mono font-semibold text-primary">{Math.round(progress * 100)}%</span>
              </div>
              <Progress value={Math.round(progress * 100)} />
              <div className="flex justify-end">
                <Button variant="outline" size="sm" onClick={() => abortRef.current?.abort()}>
                  <X className="size-3.5" /> Cancel
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Selectable PDF Ready Card */}
      {searchableResult && !running && (
        <Card className="border-emerald-500/40 bg-emerald-500/[0.04]">
          <CardContent className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="size-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-emerald-700 dark:text-emerald-400">
                    Selectable PDF Ready!
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {searchableResult.name} · {formatBytes(searchableResult.bytes.byteLength)} · {totalWords} words recognized ({avgConfidence}% confidence)
                  </p>
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Button size="lg" className="w-full gap-2" onClick={handleOpenInWorkspace} disabled={openingWorkspace}>
                <FileEdit className="size-4" />
                {openingWorkspace ? 'Opening Workspace…' : 'Open in PDF Workspace (Select & Copy)'}
              </Button>
              <Button size="lg" variant="outline" className="w-full gap-2" onClick={handleBuildAndDownloadSelectable}>
                <Download className="size-4" /> Download Searchable PDF
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Extracted Text Results (visible in Extract mode, or collapsible preview in Selectable mode) */}
      {results.length > 0 && !running && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base">Recognized Text ({results.length} page{results.length === 1 ? '' : 's'})</CardTitle>
                <CardDescription>
                  Average confidence: {avgConfidence}% · {totalWords} words detected
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    navigator.clipboard.writeText(fullText)
                    toast.success('Copied extracted text')
                  }}
                >
                  <Copy className="size-3.5" /> Copy
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    downloadBlob(new Blob([fullText], { type: 'text/plain;charset=utf-8' }), `${baseName(file?.name ?? 'ocr')}.txt`)
                  }
                >
                  <Download className="size-3.5" /> TXT
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    downloadBlob(
                      new Blob([JSON.stringify(results, null, 2)], { type: 'application/json' }),
                      `${baseName(file?.name ?? 'ocr')}.json`,
                    )
                  }
                >
                  <Download className="size-3.5" /> JSON
                </Button>
                {mode === 'extract' && (
                  <Button size="sm" onClick={handleOpenInWorkspace} disabled={openingWorkspace}>
                    <FileSearch className="size-3.5" /> Open Selectable in Workspace
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search inside recognized text…"
              className="max-w-sm"
            />
            <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
              {results
                .filter((r) => !searchTerm.trim() || r.text.toLowerCase().includes(searchTerm.toLowerCase()))
                .map((r) => (
                  <div key={r.pageIndex} className="rounded-xl border border-border/80 bg-secondary/20 p-3.5">
                    <div className="mb-2 flex items-center justify-between text-xs">
                      <span className="font-semibold">Page {r.pageIndex + 1}</span>
                      <div className="flex items-center gap-2">
                        {r.lowConfidenceCount > 5 && (
                          <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400">
                            <AlertTriangle className="size-3" /> {r.lowConfidenceCount} low-conf words
                          </span>
                        )}
                        <Badge variant="outline">{r.confidence}% conf</Badge>
                      </div>
                    </div>
                    <pre className="font-sans text-xs leading-relaxed whitespace-pre-wrap text-foreground/90">
                      {r.text || '(No text detected on this page)'}
                    </pre>
                  </div>
                ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
