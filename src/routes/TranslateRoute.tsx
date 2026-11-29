import * as React from 'react'
import {
  Languages,
  ArrowLeftRight,
  Download,
  Eye,
  FileText,
  Sparkles,
  Zap,
  Cpu,
  Server,
  CheckCircle2,
  AlertTriangle,
  X,
  Columns2,
  LayoutTemplate,
  BookOpen,
  ScanText,
  Square,
  SlidersHorizontal,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Label } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Progress } from '@/components/ui/progress'
import { Badge } from '@/components/ui/misc'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Segmented } from '@/components/ui/radio'
import { FileDropzone } from '@/components/upload/FileDropzone'
import {
  PDF_TRANSLATE_LANGUAGES,
  checkBrowserTranslatorSupport,
  type BrowserTranslatorSupport,
  type TranslationEngineKind,
} from '@/lib/pdf/translate-engine'
import {
  analyzePdfForTranslation,
  previewTranslatedPage,
  translatePdfDocument,
  type AnalyzedPdfInfo,
  type PagePreviewResult,
  type TranslateOutputMode,
  type TranslatePdfResult,
  type TranslateProgressEvent,
} from '@/lib/pdf/translate-pdf'
import { parsePageRange } from '@/lib/pdf/page-range'
import { downloadBlob, pdfBlob } from '@/lib/utils/download'
import { formatBytes, withSuffix } from '@/lib/utils/format'
import { addHistory } from '@/lib/storage/repo'
import { cn } from '@/lib/utils/cn'

const QUICK_PAIRS: { src: string; tgt: string; label: string }[] = [
  { src: 'auto', tgt: 'bn', label: 'Any / Mixed → বাংলা' },
  { src: 'auto', tgt: 'en', label: 'Any / Mixed → English' },
  { src: 'en', tgt: 'bn', label: 'English → বাংলা' },
  { src: 'bn', tgt: 'en', label: 'বাংলা → English' },
  { src: 'auto', tgt: 'hi', label: 'Any → हिन्दी' },
  { src: 'auto', tgt: 'ar', label: 'Any → العربية' },
]

const OUTPUT_MODES: {
  id: TranslateOutputMode
  title: string
  subtitle: string
  badge?: string
  icon: React.ComponentType<{ className?: string }>
}[] = [
  {
    id: 'preserve',
    title: 'Preserve Original Layout',
    subtitle: 'Keeps photos, charts, tables & colors intact; replaces text in-place with matched backgrounds.',
    badge: 'Recommended',
    icon: LayoutTemplate,
  },
  {
    id: 'clean',
    title: 'Clean Reading PDF',
    subtitle: 'Reflows translated text onto clean A4 pages. Ideal for 50–100 page books & study notes.',
    icon: BookOpen,
  },
  {
    id: 'bilingual',
    title: 'Bilingual Side-by-Side',
    subtitle: 'Original text on the left column, translated text on the right for easy comparison.',
    icon: Columns2,
  },
]

function formatDuration(ms: number): string {
  const sec = Math.max(1, Math.round(ms / 1000))
  if (sec < 60) return `${sec}s`
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m}m ${s}s`
}

export default function TranslateRoute() {
  const [file, setFile] = React.useState<File | null>(null)
  const [analysis, setAnalysis] = React.useState<AnalyzedPdfInfo | null>(null)
  const [analyzing, setAnalyzing] = React.useState(false)

  // Language & engine settings
  const [srcLang, setSrcLang] = React.useState('auto')
  const [tgtLang, setTgtLang] = React.useState('bn')
  const [engine, setEngine] = React.useState<TranslationEngineKind>('browser')
  const [browserSupport, setBrowserSupport] = React.useState<BrowserTranslatorSupport | null>(null)
  const [libreUrl, setLibreUrl] = React.useState('http://localhost:5000/translate')
  const [libreApiKey, setLibreApiKey] = React.useState('')

  // Output settings
  const [mode, setMode] = React.useState<TranslateOutputMode>('preserve')
  const [dpi, setDpi] = React.useState<'120' | '150' | '200'>('150')
  const [pageRange, setPageRange] = React.useState('')
  const [autoOcr, setAutoOcr] = React.useState(true)

  // Live Page Preview state
  const [previewPage, setPreviewPage] = React.useState(1)
  const [previewLoading, setPreviewLoading] = React.useState(false)
  const [previewData, setPreviewData] = React.useState<PagePreviewResult | null>(null)
  const [previewProgress, setPreviewProgress] = React.useState<TranslateProgressEvent | null>(null)
  const [comparePos, setComparePos] = React.useState(50)

  // Full Translation Job state
  const [running, setRunning] = React.useState(false)
  const [progressEv, setProgressEv] = React.useState<TranslateProgressEvent | null>(null)
  const [result, setResult] = React.useState<TranslatePdfResult | null>(null)
  const abortRef = React.useRef<AbortController | null>(null)

  // Auto-detect browser native Translator API support whenever language pair changes
  React.useEffect(() => {
    let cancelled = false
    checkBrowserTranslatorSupport(srcLang, tgtLang).then((sup) => {
      if (cancelled) return
      setBrowserSupport(sup)
      if (!sup.supported && engine === 'browser') {
        setEngine('local-ai')
      }
    })
    return () => {
      cancelled = true
    }
  }, [srcLang, tgtLang])

  const handleFiles = async (files: File[]) => {
    const picked = files.find((f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'))
    if (!picked) {
      toast.error('Please upload a valid PDF file.')
      return
    }
    setFile(picked)
    setAnalysis(null)
    setResult(null)
    setPreviewData(null)
    setPageRange('')
    setPreviewPage(1)
    setAnalyzing(true)
    try {
      const info = await analyzePdfForTranslation(picked)
      setAnalysis(info)
      if (info.isMixedLanguage) {
        setSrcLang('auto')
      } else if (info.detectedLanguage && info.detectedLanguage !== srcLang) {
        setSrcLang(info.detectedLanguage)
        if (info.detectedLanguage === tgtLang) {
          setTgtLang(info.detectedLanguage === 'en' ? 'bn' : 'en')
        }
      }
      if (info.scannedPages.length > 0) {
        setAutoOcr(true)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not analyze PDF')
    } finally {
      setAnalyzing(false)
    }
  }

  const swapLanguages = () => {
    if (srcLang === 'auto') {
      setTgtLang((prev) => (prev === 'bn' ? 'en' : 'bn'))
    } else {
      setSrcLang(tgtLang)
      setTgtLang(srcLang)
    }
    setPreviewData(null)
    setResult(null)
  }

  const applyQuickPair = (src: string, tgt: string) => {
    setSrcLang(src)
    setTgtLang(tgt)
    setPreviewData(null)
    setResult(null)
  }

  const resolveSelectedPages = (): number[] | undefined => {
    if (!analysis) return undefined
    const trimmed = pageRange.trim()
    if (!trimmed) return undefined
    return parsePageRange(trimmed, analysis.pageCount)
  }

  const handlePreviewPage = async () => {
    if (!file) return
    if (srcLang === tgtLang) {
      toast.error('Source and target languages must be different.')
      return
    }
    setPreviewLoading(true)
    setPreviewData(null)
    setPreviewProgress({ stage: 'preparing', message: 'Starting preview…', progress: 0.05 })
    const ac = new AbortController()
    abortRef.current = ac

    try {
      const res = await previewTranslatedPage(file, previewPage, {
        srcLang,
        tgtLang,
        engine,
        dpi: Number(dpi),
        autoOcr,
        libreUrl,
        libreApiKey,
        signal: ac.signal,
        onProgress: setPreviewProgress,
      })
      setPreviewData(res)
      setComparePos(50)
      toast.success(`Page ${previewPage} preview ready (${res.blockCount} blocks translated)`)
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        toast.error(err instanceof Error ? err.message : 'Preview failed')
      }
    } finally {
      setPreviewLoading(false)
      abortRef.current = null
    }
  }

  const handleTranslateAll = async () => {
    if (!file) return
    if (srcLang === tgtLang) {
      toast.error('Source and target languages must be different.')
      return
    }

    let pages: number[] | undefined
    try {
      pages = resolveSelectedPages()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Invalid page range')
      return
    }

    setRunning(true)
    setResult(null)
    setProgressEv({ stage: 'preparing', message: 'Initializing translation pipeline…', progress: 0.02 })
    const ac = new AbortController()
    abortRef.current = ac

    try {
      const res = await translatePdfDocument(file, {
        srcLang,
        tgtLang,
        engine,
        mode,
        pages,
        dpi: Number(dpi),
        autoOcr,
        libreUrl,
        libreApiKey,
        signal: ac.signal,
        onProgress: setProgressEv,
      })
      setResult(res)
      await addHistory({
        tool: 'translate',
        title: `Translated ${res.pageCount} page(s) (${srcLang.toUpperCase()} → ${tgtLang.toUpperCase()})`,
        inputNames: [file.name],
        outputNames: [withSuffix(file.name, `-${tgtLang}`)],
        outputSize: res.bytes.byteLength,
      })
      toast.success(`Translated ${res.pageCount} page(s) in ${formatDuration(res.elapsedMs)}!`)
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        toast.info('Translation cancelled.')
      } else {
        toast.error(err instanceof Error ? err.message : 'Translation failed')
      }
    } finally {
      setRunning(false)
      abortRef.current = null
    }
  }

  const handleCancel = () => {
    abortRef.current?.abort()
  }

  const handleDownload = () => {
    if (!result || !file) return
    const suffix = mode === 'bilingual' ? `-${srcLang}-${tgtLang}-bilingual` : `-${tgtLang}`
    downloadBlob(pdfBlob(result.bytes), withSuffix(file.name, suffix))
  }

  const srcMeta =
    srcLang === 'auto'
      ? { code: 'auto', name: 'Auto-Detect (Mixed)', nativeName: 'Auto' }
      : PDF_TRANSLATE_LANGUAGES.find((l) => l.code === srcLang)
  const tgtMeta = PDF_TRANSLATE_LANGUAGES.find((l) => l.code === tgtLang)
  const selectedPageCount = React.useMemo(() => {
    if (!analysis) return 0
    if (!pageRange.trim()) return analysis.pageCount
    try {
      return parsePageRange(pageRange, analysis.pageCount).length
    } catch {
      return 0
    }
  }, [analysis, pageRange])

  return (
    <div className="w-full space-y-6 p-4 pb-16 sm:p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary ring-1 ring-primary/20">
            <Languages className="size-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">PDF Translator Studio</h1>
              <Badge variant="secondary" className="gap-1 text-[11px]">
                <Sparkles className="size-3 text-primary" /> 100% Free & Local
              </Badge>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Translate entire PDFs (5–100+ pages) between English, Bangla (বাংলা), and 8+ languages directly in your browser — zero API keys, zero cloud uploads.
            </p>
          </div>
        </div>
        {file && (
          <Button
            variant="outline"
            size="sm"
            disabled={running || previewLoading}
            onClick={() => {
              setFile(null)
              setAnalysis(null)
              setResult(null)
              setPreviewData(null)
            }}
          >
            <X className="size-3.5" /> Change PDF
          </Button>
        )}
      </div>

      {/* Upload Dropzone */}
      {!file ? (
        <div className="space-y-4">
          <FileDropzone
            accept=".pdf,application/pdf"
            multiple={false}
            onFiles={handleFiles}
            title="Drop any PDF to translate (English ↔ বাংলা & more)"
            description="Supports multi-page documents (5–100+ pages), scanned PDFs (Auto-OCR), and legacy Bijoy Bangla fonts. Stays 100% on your device."
          />

          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="border-border/70 bg-card/60">
              <CardContent className="flex items-start gap-3 p-4">
                <Zap className="mt-0.5 size-4 shrink-0 text-amber-500" />
                <div>
                  <p className="text-sm font-medium">Crisp Bangla & Unicode</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Native HarfBuzz text shaping renders every বাংলা যুক্তবর্ণ & কার cleanly — never broken glyphs.
                  </p>
                </div>
              </CardContent>
            </Card>
            <Card className="border-border/70 bg-card/60">
              <CardContent className="flex items-start gap-3 p-4">
                <LayoutTemplate className="mt-0.5 size-4 shrink-0 text-primary" />
                <div>
                  <p className="text-sm font-medium">Layout-Preserving or Bilingual</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Keep original images & design intact, or export a clean Side-by-Side Bilingual study PDF.
                  </p>
                </div>
              </CardContent>
            </Card>
            <Card className="border-border/70 bg-card/60">
              <CardContent className="flex items-start gap-3 p-4">
                <ScanText className="mt-0.5 size-4 shrink-0 text-emerald-500" />
                <div>
                  <p className="text-sm font-medium">Auto-OCR + Bijoy Support</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Automatically detects scanned pages and legacy SutonnyMJ/Bijoy Bangla PDFs before translating.
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
          {/* Left Column: Language, Layout Mode, Live Preview & Output */}
          <div className="space-y-5">
            {/* File Summary Banner */}
            <Card className="border-border/80">
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <FileText className="size-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{file.name}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>{formatBytes(file.size)}</span>
                      {analyzing ? (
                        <span>· Analyzing document…</span>
                      ) : analysis ? (
                        <>
                          <span>· {analysis.pageCount} {analysis.pageCount === 1 ? 'page' : 'pages'}</span>
                          <span>
                            · Detected:{' '}
                            {analysis.isMixedLanguage
                              ? 'Mixed Languages'
                              : (PDF_TRANSLATE_LANGUAGES.find((l) => l.code === analysis.detectedLanguage)?.name ??
                                analysis.detectedLanguage)}
                          </span>
                        </>
                      ) : null}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {analysis?.isMixedLanguage && (
                    <Badge variant="secondary" className="bg-primary/12 text-primary">
                      Mixed EN + বাংলা · Pure Target Mode
                    </Badge>
                  )}
                  {analysis?.bijoyDetected && (
                    <Badge variant="secondary" className="bg-amber-500/12 text-amber-600 dark:text-amber-400">
                      Bijoy Bangla Auto-Fix Ready
                    </Badge>
                  )}
                  {analysis && analysis.scannedPages.length > 0 && (
                    <Badge variant="secondary" className="bg-sky-500/12 text-sky-600 dark:text-sky-400">
                      {analysis.scannedPages.length} Scanned Page(s) · OCR Ready
                    </Badge>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Language Direction Card */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">1. Choose Languages</CardTitle>
                <CardDescription>Pick source & target languages or tap a quick pair below.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
                  <div className="space-y-1.5">
                    <Label>From (Source PDF)</Label>
                    <Select value={srcLang} onValueChange={setSrcLang} disabled={running || previewLoading}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">Auto-Detect (Mixed EN + বাংলা)</SelectItem>
                        {PDF_TRANSLATE_LANGUAGES.map((lang) => (
                          <SelectItem key={lang.code} value={lang.code}>
                            {lang.name} ({lang.nativeName})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="mx-auto size-9 rounded-full"
                    onClick={swapLanguages}
                    disabled={running || previewLoading}
                    title="Swap languages"
                    aria-label="Swap languages"
                  >
                    <ArrowLeftRight className="size-4" />
                  </Button>

                  <div className="space-y-1.5">
                    <Label>To (Target PDF)</Label>
                    <Select value={tgtLang} onValueChange={setTgtLang} disabled={running || previewLoading}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PDF_TRANSLATE_LANGUAGES.map((lang) => (
                          <SelectItem key={lang.code} value={lang.code}>
                            {lang.name} ({lang.nativeName})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Quick Language Pair Pills */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-xs text-muted-foreground">Quick pairs:</span>
                  {QUICK_PAIRS.map((pair) => {
                    const active = srcLang === pair.src && tgtLang === pair.tgt
                    return (
                      <button
                        key={pair.label}
                        type="button"
                        disabled={running || previewLoading}
                        onClick={() => applyQuickPair(pair.src, pair.tgt)}
                        className={cn(
                          'cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                          active
                            ? 'border-primary bg-primary/12 text-primary'
                            : 'border-border bg-secondary/40 text-muted-foreground hover:border-primary/40 hover:text-foreground',
                        )}
                      >
                        {pair.label}
                      </button>
                    )
                  })}
                </div>
              </CardContent>
            </Card>

            {/* Output Layout Mode Card */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">2. Output PDF Layout</CardTitle>
                <CardDescription>Choose whether to preserve the original design or generate a clean reading PDF.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid gap-3 sm:grid-cols-3">
                  {OUTPUT_MODES.map((m) => {
                    const Icon = m.icon
                    const active = mode === m.id
                    return (
                      <button
                        key={m.id}
                        type="button"
                        disabled={running || previewLoading}
                        onClick={() => setMode(m.id)}
                        className={cn(
                          'flex cursor-pointer flex-col items-start rounded-xl border p-3.5 text-left transition-all',
                          active
                            ? 'border-primary bg-primary/8 ring-2 ring-primary/20'
                            : 'border-border/80 bg-card hover:border-primary/40 hover:bg-secondary/30',
                        )}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <div
                            className={cn(
                              'flex size-8 items-center justify-center rounded-lg',
                              active ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground',
                            )}
                          >
                            <Icon className="size-4" />
                          </div>
                          {m.badge && (
                            <Badge variant="secondary" className="text-[10px]">
                              {m.badge}
                            </Badge>
                          )}
                        </div>
                        <p className="mt-2.5 text-sm font-semibold">{m.title}</p>
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{m.subtitle}</p>
                      </button>
                    )
                  })}
                </div>
              </CardContent>
            </Card>

            {/* Live Before/After Preview Card */}
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">3. Instant Page Preview (Before / After)</CardTitle>
                    <CardDescription>
                      Test translation quality on a single page before translating all {analysis?.pageCount ?? '…'} pages.
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    {analysis && analysis.pageCount > 1 && (
                      <div className="flex items-center gap-1.5">
                        <Label htmlFor="preview-page-num" className="text-xs text-muted-foreground">
                          Page
                        </Label>
                        <Input
                          id="preview-page-num"
                          type="number"
                          min={1}
                          max={analysis.pageCount}
                          value={previewPage}
                          onChange={(e) =>
                            setPreviewPage(Math.max(1, Math.min(analysis.pageCount, Number(e.target.value) || 1)))
                          }
                          className="h-8 w-16 text-center text-xs"
                          disabled={previewLoading || running}
                        />
                      </div>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={handlePreviewPage}
                      disabled={previewLoading || running || srcLang === tgtLang}
                    >
                      <Eye className="size-3.5" />
                      {previewLoading ? 'Previewing…' : `Preview Page ${previewPage}`}
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {previewLoading && previewProgress && (
                  <div className="space-y-2 rounded-xl border border-border/70 bg-secondary/30 p-4">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">{previewProgress.message}</span>
                      <span className="text-muted-foreground">{Math.round(previewProgress.progress * 100)}%</span>
                    </div>
                    <Progress value={Math.round(previewProgress.progress * 100)} />
                  </div>
                )}

                {!previewLoading && !previewData && (
                  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-secondary/20 px-4 py-8 text-center">
                    <Eye className="size-6 text-muted-foreground/70" />
                    <p className="mt-2 text-sm font-medium">No preview yet</p>
                    <p className="mt-0.5 max-w-md text-xs text-muted-foreground">
                      Click <strong>Preview Page {previewPage}</strong> to compare the original {srcMeta?.name} page against the translated {tgtMeta?.nativeName} page with an interactive wipe slider.
                    </p>
                  </div>
                )}

                {previewData && !previewLoading && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline">Left: Original ({srcMeta?.name})</Badge>
                        <Badge variant="secondary">Right: Translated ({tgtMeta?.nativeName})</Badge>
                      </div>
                      <span>
                        {previewData.blockCount} blocks translated
                        {previewData.usedOcr ? ' · OCR used' : ''}
                        {previewData.bijoyConverted > 0 ? ` · ${previewData.bijoyConverted} Bijoy lines fixed` : ''}
                      </span>
                    </div>

                    {/* Interactive Wipe Comparison Slider */}
                    <div className="relative overflow-hidden rounded-xl border border-border bg-white shadow-sm select-none">
                      <img
                        src={previewData.translatedDataUrl}
                        alt="Translated page preview"
                        className="block h-auto w-full"
                        draggable={false}
                      />
                      <div
                        className="pointer-events-none absolute inset-0 overflow-hidden"
                        style={{ clipPath: `inset(0 ${100 - comparePos}% 0 0)` }}
                      >
                        <img
                          src={previewData.originalDataUrl}
                          alt="Original page preview"
                          className="block h-auto w-full"
                          draggable={false}
                        />
                      </div>
                      {/* Divider line */}
                      <div
                        className="pointer-events-none absolute inset-y-0 w-0.5 bg-primary shadow"
                        style={{ left: `${comparePos}%` }}
                      >
                        <div className="absolute top-1/2 left-1/2 flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-primary bg-background text-primary shadow-md">
                          <ArrowLeftRight className="size-3.5" />
                        </div>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={comparePos}
                        onChange={(e) => setComparePos(Number(e.target.value))}
                        aria-label="Compare original and translated page"
                        className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
                      />
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Right Column: Engine Selector, Options, Action & Result */}
          <div className="space-y-5">
            {/* Translation Engine Picker */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Free Translation Engine</CardTitle>
                <CardDescription>Zero paid APIs. Choose the fastest free engine for your device.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {/* Tier 1: Browser Native Translator API */}
                <button
                  type="button"
                  disabled={running || previewLoading || !browserSupport?.supported}
                  onClick={() => setEngine('browser')}
                  className={cn(
                    'w-full cursor-pointer rounded-xl border p-3 text-left transition-all disabled:cursor-not-allowed disabled:opacity-55',
                    engine === 'browser'
                      ? 'border-primary bg-primary/8 ring-2 ring-primary/20'
                      : 'border-border/80 hover:border-primary/40',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Zap className="size-4 text-amber-500" />
                      <span className="text-sm font-semibold">Browser On-Device AI</span>
                    </div>
                    {browserSupport?.supported ? (
                      <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">Fastest</Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px]">
                        Unavailable
                      </Badge>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {browserSupport?.supported
                      ? 'Chrome/Edge native on-device translator. Translates 100 pages in seconds, 100% locally.'
                      : browserSupport?.reason || 'Requires Chrome/Edge 138+ with built-in Translator API.'}
                  </p>
                </button>

                {/* Tier 2: Local ONNX Model */}
                <button
                  type="button"
                  disabled={running || previewLoading}
                  onClick={() => setEngine('local-ai')}
                  className={cn(
                    'w-full cursor-pointer rounded-xl border p-3 text-left transition-all',
                    engine === 'local-ai'
                      ? 'border-primary bg-primary/8 ring-2 ring-primary/20'
                      : 'border-border/80 hover:border-primary/40',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Cpu className="size-4 text-primary" />
                      <span className="text-sm font-semibold">Local Offline AI (M2M100)</span>
                    </div>
                    <Badge variant="secondary" className="text-[10px]">
                      Works Everywhere
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Meta open-source ONNX model (~470 MB, cached once in browser). Runs 100% offline in Web Worker.
                  </p>
                </button>

                {/* Tier 3: Self-Hosted LibreTranslate */}
                <button
                  type="button"
                  disabled={running || previewLoading}
                  onClick={() => setEngine('libre')}
                  className={cn(
                    'w-full cursor-pointer rounded-xl border p-3 text-left transition-all',
                    engine === 'libre'
                      ? 'border-primary bg-primary/8 ring-2 ring-primary/20'
                      : 'border-border/80 hover:border-primary/40',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Server className="size-4 text-sky-500" />
                      <span className="text-sm font-semibold">Self-Hosted LibreTranslate</span>
                    </div>
                    <Badge variant="outline" className="text-[10px]">
                      Open Source
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Connect to your own free local/Docker LibreTranslate server for instant bulk translation.
                  </p>
                </button>

                {engine === 'libre' && (
                  <div className="space-y-2.5 rounded-lg border border-border/70 bg-secondary/25 p-3">
                    <div className="space-y-1">
                      <Label htmlFor="libre-url" className="text-xs">
                        LibreTranslate Endpoint URL
                      </Label>
                      <Input
                        id="libre-url"
                        value={libreUrl}
                        onChange={(e) => setLibreUrl(e.target.value)}
                        placeholder="http://localhost:5000/translate"
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="libre-key" className="text-xs">
                        API Key (optional)
                      </Label>
                      <Input
                        id="libre-key"
                        type="password"
                        value={libreApiKey}
                        onChange={(e) => setLibreApiKey(e.target.value)}
                        placeholder="Leave empty for local server"
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                )}

                {engine === 'local-ai' && selectedPageCount > 15 && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/8 p-2.5 text-xs text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    <span>
                      Translating {selectedPageCount} pages on CPU/WASM can take a few minutes. Tip: test with a page range like <code>1-5</code> first, or use Chrome&apos;s On-Device AI for instant speed.
                    </span>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Fine-Tune Options */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <SlidersHorizontal className="size-4 text-muted-foreground" /> Options
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="page-range">Page Range</Label>
                    <span className="text-[11px] text-muted-foreground">
                      {pageRange.trim() ? `${selectedPageCount} selected` : `All ${analysis?.pageCount ?? 0} pages`}
                    </span>
                  </div>
                  <Input
                    id="page-range"
                    value={pageRange}
                    onChange={(e) => setPageRange(e.target.value)}
                    placeholder="All pages (or e.g. 1-5, 10-20)"
                    disabled={running || previewLoading}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>Render Clarity (DPI)</Label>
                  <Segmented
                    value={dpi}
                    onValueChange={(v) => setDpi(v)}
                    size="sm"
                    ariaLabel="Render quality DPI"
                    options={[
                      { value: '120', label: 'Fast (120)' },
                      { value: '150', label: 'Balanced (150)' },
                      { value: '200', label: 'Print HD (200)' },
                    ]}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-secondary/20 px-3 py-2.5">
                  <div>
                    <p className="text-xs font-medium">Auto-OCR Scanned Pages</p>
                    <p className="text-[11px] text-muted-foreground">
                      Runs local Tesseract OCR if a page has no selectable text.
                    </p>
                  </div>
                  <Switch checked={autoOcr} onCheckedChange={setAutoOcr} disabled={running || previewLoading} />
                </div>
              </CardContent>
            </Card>

            {/* Translate Action & Progress Card */}
            <Card className="border-primary/25 bg-card">
              <CardContent className="space-y-4 p-4">
                {!running ? (
                  <Button
                    size="lg"
                    className="w-full gap-2"
                    onClick={handleTranslateAll}
                    disabled={!file || analyzing || previewLoading || srcLang === tgtLang}
                  >
                    <Languages className="size-4" />
                    Translate {selectedPageCount > 0 ? `${selectedPageCount} Page${selectedPageCount > 1 ? 's' : ''}` : 'PDF'} ({srcMeta?.code.toUpperCase()} → {tgtMeta?.nativeName})
                  </Button>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-foreground">{progressEv?.message || 'Translating…'}</span>
                      <span className="font-mono text-muted-foreground">
                        {Math.round((progressEv?.progress ?? 0) * 100)}%
                      </span>
                    </div>
                    <Progress value={Math.round((progressEv?.progress ?? 0) * 100)} />
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span>
                        {progressEv?.currentPage ? `Page ${progressEv.currentPage} of ${progressEv.totalPages}` : 'Preparing…'}
                      </span>
                      {progressEv?.cacheHits ? (
                        <span className="text-emerald-600 dark:text-emerald-400">
                          {progressEv.cacheHits} cached hits saved
                        </span>
                      ) : null}
                    </div>
                    <Button variant="outline" size="sm" className="w-full gap-1.5" onClick={handleCancel}>
                      <Square className="size-3.5" /> Cancel Translation
                    </Button>
                  </div>
                )}

                {/* Completed Result Box */}
                {result && !running && (
                  <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/8 p-3.5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="size-4 shrink-0" />
                      Translated PDF Ready!
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-lg bg-background/70 px-2.5 py-1.5">
                        <span className="text-muted-foreground">Pages</span>
                        <p className="font-semibold">{result.pageCount}</p>
                      </div>
                      <div className="rounded-lg bg-background/70 px-2.5 py-1.5">
                        <span className="text-muted-foreground">File Size</span>
                        <p className="font-semibold">{formatBytes(result.bytes.byteLength)}</p>
                      </div>
                      <div className="rounded-lg bg-background/70 px-2.5 py-1.5">
                        <span className="text-muted-foreground">Time</span>
                        <p className="font-semibold">{formatDuration(result.elapsedMs)}</p>
                      </div>
                      <div className="rounded-lg bg-background/70 px-2.5 py-1.5">
                        <span className="text-muted-foreground">Cache Saved</span>
                        <p className="font-semibold">{result.cacheHits} blocks</p>
                      </div>
                    </div>
                    <Button className="w-full gap-2" onClick={handleDownload}>
                      <Download className="size-4" /> Download Translated PDF
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  )
}
