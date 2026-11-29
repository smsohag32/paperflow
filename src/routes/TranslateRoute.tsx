import * as React from 'react'
import { Link, useNavigate } from 'react-router'
import {
  Languages,
  ArrowLeftRight,
  Download,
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
  Bot,
  HardDrive,
  RefreshCw,
  FileEdit,
  Clock,
  Layers,
  RotateCcw,
  LayoutGrid,
  TableProperties,
  Trash2,
  Bookmark,
  BookmarkCheck,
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
  probeOllamaServer,
  type BrowserTranslatorSupport,
  type TranslationEngineKind,
} from '@/lib/pdf/translate-engine'
import {
  analyzePdfForTranslation,
  translatePdfDocument,
  type AnalyzedPdfInfo,
  type TranslateOutputMode,
  type TranslatePdfResult,
  type TranslateProgressEvent,
} from '@/lib/pdf/translate-pdf'
import { parsePageRange } from '@/lib/pdf/page-range'
import { convertedTextLayers } from '@/lib/pdf/convert'
import { downloadBlob, pdfBlob } from '@/lib/utils/download'
import { formatBytes, formatRelativeTime, withSuffix } from '@/lib/utils/format'
import {
  addHistory,
  addLibraryFile,
  deleteLibraryFile,
  getLibraryFile,
  listLibraryFiles,
} from '@/lib/storage/repo'
import { kvGet, kvSet } from '@/lib/storage/db'
import { useWorkspace } from '@/stores/workspace'
import { cn } from '@/lib/utils/cn'

interface TranslatedProjectRecord {
  id: string
  libraryFileId: string
  sourceName: string
  outputName: string
  srcLang: string
  tgtLang: string
  mode: TranslateOutputMode
  engine?: TranslationEngineKind
  dpi?: '120' | '150' | '200'
  pageRange?: string
  pageCount: number
  size: number
  status: 'translated' | 'draft'
  createdAt: number
}

const RECENT_TRANSLATED_KEY = 'translate:recent-projects'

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
    subtitle: 'Keeps photos, charts, headings, colors & design intact in-place.',
    badge: 'Recommended',
    icon: LayoutTemplate,
  },
  {
    id: 'clean',
    title: 'Clean Reading PDF',
    subtitle: 'Reflows translated text onto crisp A4 pages — ideal for 50–200 page books.',
    icon: BookOpen,
  },
  {
    id: 'bilingual',
    title: 'Bilingual Side-by-Side',
    subtitle: 'Original on the left column, translated on the right for easy review.',
    icon: Columns2,
  },
]

const ENGINE_LABELS: Record<TranslationEngineKind, string> = {
  browser: 'Browser On-Device AI',
  ollama: 'Local Ollama (Pro AI)',
  'local-nllb': 'Offline NLLB-200',
  'local-ai': 'Offline M2M100',
  libre: 'LibreTranslate',
}

function formatDuration(ms: number): string {
  const sec = Math.max(1, Math.round(ms / 1000))
  if (sec < 60) return `${sec}s`
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m}m ${s}s`
}

function getStageIndex(stage?: TranslateProgressEvent['stage']): number {
  if (!stage || stage === 'preparing') return 0
  if (stage === 'analyzing' || stage === 'ocr' || stage === 'translating') return 1
  return 2
}

export default function TranslateRoute() {
  const navigate = useNavigate()
  const openWorkspaceFile = useWorkspace((s) => s.openFile)

  const [file, setFile] = React.useState<File | null>(null)
  const [analysis, setAnalysis] = React.useState<AnalyzedPdfInfo | null>(null)
  const [analyzing, setAnalyzing] = React.useState(false)

  // Language & engine settings
  const [srcLang, setSrcLang] = React.useState('auto')
  const [tgtLang, setTgtLang] = React.useState('bn')
  const [engine, setEngine] = React.useState<TranslationEngineKind>('browser')
  const [browserSupport, setBrowserSupport] = React.useState<BrowserTranslatorSupport | null>(null)
  const [ollamaUrl, setOllamaUrl] = React.useState('http://localhost:11434')
  const [ollamaModel, setOllamaModel] = React.useState('gemma3:4b')
  const [ollamaModels, setOllamaModels] = React.useState<string[]>([])
  const [ollamaStatus, setOllamaStatus] = React.useState<'idle' | 'checking' | 'connected' | 'offline'>('idle')
  const [libreUrl, setLibreUrl] = React.useState('http://localhost:5000/translate')
  const [libreApiKey, setLibreApiKey] = React.useState('')

  // Output settings
  const [mode, setMode] = React.useState<TranslateOutputMode>('preserve')
  const [dpi, setDpi] = React.useState<'120' | '150' | '200'>('150')
  const [pageRange, setPageRange] = React.useState('')
  const [autoOcr, setAutoOcr] = React.useState(true)

  // Full Translation Job state
  const [running, setRunning] = React.useState(false)
  const [progressEv, setProgressEv] = React.useState<TranslateProgressEvent | null>(null)
  const [elapsedMs, setElapsedMs] = React.useState(0)
  const [result, setResult] = React.useState<TranslatePdfResult | null>(null)
  const [openingWorkspace, setOpeningWorkspace] = React.useState(false)
  const startedAtRef = React.useRef<number>(0)
  const abortRef = React.useRef<AbortController | null>(null)

  // Recent Translate Projects ONLY (Box / Table view)
  const [recentProjects, setRecentProjects] = React.useState<TranslatedProjectRecord[]>([])
  const [recentLoading, setRecentLoading] = React.useState(true)
  const [recentView, setRecentView] = React.useState<'cards' | 'table'>('cards')
  const [recentFilter, setRecentFilter] = React.useState<'all' | 'translated' | 'draft'>('all')
  const [busyRecentId, setBusyRecentId] = React.useState<string | null>(null)
  const [savingProject, setSavingProject] = React.useState(false)
  const [projectSaved, setProjectSaved] = React.useState(false)

  const loadRecentProjects = React.useCallback(async () => {
    setRecentLoading(true)
    try {
      const [savedTranslated, libFiles] = await Promise.all([
        kvGet<TranslatedProjectRecord[]>(RECENT_TRANSLATED_KEY).then((v) => v ?? []),
        listLibraryFiles(50),
      ])

      const libIds = new Set(libFiles.map((f) => f.id))
      // ONLY show projects saved or translated inside the PDF Translator!
      const valid = savedTranslated
        .filter((rec) => libIds.has(rec.libraryFileId))
        .map((rec) => ({ ...rec, status: rec.status ?? ('translated' as const) }))
        .sort((a, b) => b.createdAt - a.createdAt)
      setRecentProjects(valid.slice(0, 24))
    } catch {
      /* ignore IndexedDB errors */
    } finally {
      setRecentLoading(false)
    }
  }, [])

  React.useEffect(() => {
    loadRecentProjects()
  }, [loadRecentProjects])

  // Live elapsed timer while translating
  React.useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAtRef.current)
    }, 500)
    return () => window.clearInterval(timer)
  }, [running])

  // Auto-detect browser native Translator API support whenever language pair changes
  React.useEffect(() => {
    let cancelled = false
    checkBrowserTranslatorSupport(srcLang, tgtLang).then((sup) => {
      if (cancelled) return
      setBrowserSupport(sup)
      if (!sup.supported && engine === 'browser') {
        setEngine('local-nllb')
      }
    })
    return () => {
      cancelled = true
    }
  }, [srcLang, tgtLang])

  const checkOllama = async () => {
    setOllamaStatus('checking')
    const probe = await probeOllamaServer(ollamaUrl)
    if (probe.ok) {
      setOllamaStatus('connected')
      setOllamaModels(probe.models)
      if (probe.models.length > 0 && !probe.models.includes(ollamaModel)) {
        setOllamaModel(probe.models[0])
      }
      toast.success(`Ollama connected (${probe.models.length} model${probe.models.length === 1 ? '' : 's'} found)`)
    } else {
      setOllamaStatus('offline')
      setOllamaModels([])
      toast.error(probe.error || 'Could not reach Ollama')
    }
  }

  const handleFiles = async (files: File[]) => {
    const picked = files.find((f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'))
    if (!picked) {
      toast.error('Please upload a valid PDF file.')
      return
    }
    setFile(picked)
    setAnalysis(null)
    setResult(null)
    setProgressEv(null)
    setProjectSaved(false)
    setPageRange('')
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
    setResult(null)
  }

  const applyQuickPair = (src: string, tgt: string) => {
    setSrcLang(src)
    setTgtLang(tgt)
    setResult(null)
  }

  const resolveSelectedPages = (): number[] | undefined => {
    if (!analysis) return undefined
    const trimmed = pageRange.trim()
    if (!trimmed) return undefined
    return parsePageRange(trimmed, analysis.pageCount)
  }

  const getOutputFilename = () => {
    if (!file) return `translated-${tgtLang}.pdf`
    const suffix = mode === 'bilingual' ? `-${srcLang}-${tgtLang}-bilingual` : `-${tgtLang}`
    return withSuffix(file.name, suffix)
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
    setElapsedMs(0)
    startedAtRef.current = Date.now()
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
        ollamaUrl,
        ollamaModel,
        libreUrl,
        libreApiKey,
        signal: ac.signal,
        onProgress: setProgressEv,
      })
      setResult(res)
      const outName = getOutputFilename()
      const outBlob = pdfBlob(res.bytes)

      // Persist translated PDF in IndexedDB library so it appears in Recent Projects & opens in Workspace anytime
      try {
        const savedMeta = await addLibraryFile(outBlob, outName, { pageCount: res.pageCount })
        if (res.textLayerPages.length > 0) {
          await kvSet(`textlayer:${savedMeta.id}`, res.textLayerPages)
        }
        const existing = (await kvGet<TranslatedProjectRecord[]>(RECENT_TRANSLATED_KEY)) ?? []
        const newRec: TranslatedProjectRecord = {
          id: `tr-${Date.now()}`,
          libraryFileId: savedMeta.id,
          sourceName: file.name,
          outputName: outName,
          srcLang,
          tgtLang,
          mode,
          pageCount: res.pageCount,
          size: res.bytes.byteLength,
          engine,
          dpi,
          pageRange: pageRange.trim() || undefined,
          status: 'translated',
          createdAt: Date.now(),
        }
        await kvSet(RECENT_TRANSLATED_KEY, [newRec, ...existing].slice(0, 24))
        setProjectSaved(true)
        loadRecentProjects()
      } catch {
        /* best-effort persistence */
      }

      await addHistory({
        tool: 'translate',
        title: `Translated ${res.pageCount} page(s) (${srcLang.toUpperCase()} → ${tgtLang.toUpperCase()})`,
        inputNames: [file.name],
        outputNames: [outName],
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
    downloadBlob(pdfBlob(result.bytes), getOutputFilename())
  }

  const handleOpenInWorkspace = async () => {
    if (!result || !file) return
    setOpeningWorkspace(true)
    try {
      const outName = getOutputFilename()
      const blob = pdfBlob(result.bytes)
      const translatedFile = new File([blob], outName, { type: 'application/pdf', lastModified: Date.now() })
      if (result.textLayerPages.length > 0) {
        convertedTextLayers.set(translatedFile, result.textLayerPages)
      }
      await openWorkspaceFile(translatedFile)
      navigate('/workspace')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to open in PDF Workspace')
    } finally {
      setOpeningWorkspace(false)
    }
  }

  const handleSaveProject = async () => {
    if (!file) return
    setSavingProject(true)
    try {
      const isTranslated = Boolean(result)
      const saveBlob = isTranslated && result ? pdfBlob(result.bytes) : file
      const saveName = isTranslated ? getOutputFilename() : file.name
      const pageCount = isTranslated && result ? result.pageCount : (analysis?.pageCount ?? 1)
      const savedMeta = await addLibraryFile(saveBlob, saveName, { pageCount })
      const existing = (await kvGet<TranslatedProjectRecord[]>(RECENT_TRANSLATED_KEY)) ?? []
      const newRec: TranslatedProjectRecord = {
        id: `tr-${Date.now()}`,
        libraryFileId: savedMeta.id,
        sourceName: file.name,
        outputName: saveName,
        srcLang,
        tgtLang,
        mode,
        engine,
        dpi,
        pageRange: pageRange.trim() || undefined,
        pageCount,
        size: saveBlob.size,
        status: isTranslated ? 'translated' : 'draft',
        createdAt: Date.now(),
      }
      // Replace any duplicate with same outputName + status so list stays tidy
      const deduped = existing.filter((r) => !(r.outputName === saveName && r.status === newRec.status))
      await kvSet(RECENT_TRANSLATED_KEY, [newRec, ...deduped].slice(0, 24))
      setProjectSaved(true)
      await loadRecentProjects()
      toast.success(isTranslated ? 'Translated project saved!' : 'Draft project saved to Translate Projects!')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save project')
    } finally {
      setSavingProject(false)
    }
  }

  const handleOpenRecentInTranslator = async (item: TranslatedProjectRecord) => {
    setBusyRecentId(item.id)
    try {
      const found = await getLibraryFile(item.libraryFileId)
      if (!found) {
        toast.error('File no longer available in local storage.')
        await loadRecentProjects()
        return
      }
      await handleFiles([found.file])
      // Restore saved project preferences
      setSrcLang(item.srcLang)
      setTgtLang(item.tgtLang)
      setMode(item.mode)
      if (item.engine) setEngine(item.engine)
      if (item.dpi) setDpi(item.dpi)
      if (item.pageRange) setPageRange(item.pageRange)
    } finally {
      setBusyRecentId(null)
    }
  }

  const handleOpenRecentInWorkspace = async (item: TranslatedProjectRecord) => {
    setBusyRecentId(item.id)
    try {
      const found = await getLibraryFile(item.libraryFileId)
      if (!found) {
        toast.error('File no longer available in local storage.')
        await loadRecentProjects()
        return
      }
      await openWorkspaceFile(found.file, { existingSourceId: item.libraryFileId })
      navigate('/workspace')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to open in PDF Workspace')
    } finally {
      setBusyRecentId(null)
    }
  }

  const handleDownloadRecent = async (item: TranslatedProjectRecord) => {
    setBusyRecentId(item.id)
    try {
      const found = await getLibraryFile(item.libraryFileId)
      if (!found) {
        toast.error('File no longer available in local storage.')
        return
      }
      downloadBlob(found.file, item.outputName)
    } finally {
      setBusyRecentId(null)
    }
  }

  const handleDeleteRecent = async (item: TranslatedProjectRecord) => {
    setBusyRecentId(item.id)
    try {
      await deleteLibraryFile(item.libraryFileId)
      const existing = (await kvGet<TranslatedProjectRecord[]>(RECENT_TRANSLATED_KEY)) ?? []
      await kvSet(
        RECENT_TRANSLATED_KEY,
        existing.filter((r) => r.id !== item.id && r.libraryFileId !== item.libraryFileId),
      )
      toast.success(`Removed ${item.outputName}`)
      await loadRecentProjects()
    } finally {
      setBusyRecentId(null)
    }
  }

  const filteredRecentItems = React.useMemo(() => {
    if (recentFilter === 'translated') return recentProjects.filter((i) => i.status === 'translated')
    if (recentFilter === 'draft') return recentProjects.filter((i) => i.status === 'draft')
    return recentProjects
  }, [recentProjects, recentFilter])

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

  const pct = Math.min(100, Math.max(0, Math.round((progressEv?.progress ?? 0) * 100)))
  const etaMs =
    running && progressEv && progressEv.progress > 0.08 && elapsedMs > 1500
      ? Math.max(1000, (elapsedMs / progressEv.progress) * (1 - progressEv.progress))
      : null
  const activeStage = getStageIndex(progressEv?.stage)

  return (
    <div className="w-full space-y-6 p-4 pb-16 sm:p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary ring-1 ring-primary/20">
            <Languages className="size-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">PDF Translator Studio</h1>
          
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Translate full PDFs (5–200+ pages) between English, Bangla (বাংলা), and 8+ languages directly in your browser.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" asChild className="gap-1.5">
            <Link to="/models">
              <HardDrive className="size-3.5" /> Offline Models
            </Link>
          </Button>
          {file && (
            <>
              <Button
                variant={projectSaved ? 'secondary' : 'outline'}
                size="sm"
                disabled={running || savingProject}
                onClick={handleSaveProject}
                className="gap-1.5"
              >
                {projectSaved ? (
                  <>
                    <BookmarkCheck className="size-3.5 text-emerald-500" /> Saved
                  </>
                ) : (
                  <>
                    <Bookmark className="size-3.5" /> {savingProject ? 'Saving…' : 'Save Project'}
                  </>
                )}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={running}
                onClick={() => {
                  setFile(null)
                  setAnalysis(null)
                  setResult(null)
                  setProgressEv(null)
                  setProjectSaved(false)
                }}
              >
                <X className="size-3.5" /> Change PDF
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Upload Dropzone */}
      {!file ? (
        <div className="space-y-4">
          <FileDropzone
            accept=".pdf,application/pdf"
            multiple={false}
            onFiles={handleFiles}
            title="Drop any PDF to translate (English ↔ বাংলা & more)"
            description="Supports 5–200+ page documents, mixed Bangla + English PDFs, scanned pages (Auto-OCR), and legacy Bijoy fonts."
          />

          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="border-border/70 bg-card/60">
              <CardContent className="flex items-start gap-3 p-4">
                <Zap className="mt-0.5 size-4 shrink-0 text-amber-500" />
                <div>
                  <p className="text-sm font-medium">Crisp Bangla & Mixed PDFs</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Auto-detects mixed English + বাংলা and renders every যুক্তবর্ণ & কার cleanly.
                  </p>
                </div>
              </CardContent>
            </Card>
            <Card className="border-border/70 bg-card/60">
              <CardContent className="flex items-start gap-3 p-4">
                <LayoutTemplate className="mt-0.5 size-4 shrink-0 text-primary" />
                <div>
                  <p className="text-sm font-medium">Preserve Layout or Bilingual</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Keep original headings, colors & photos intact, or export a clean Bilingual study PDF.
                  </p>
                </div>
              </CardContent>
            </Card>
            <Card className="border-border/70 bg-card/60">
              <CardContent className="flex items-start gap-3 p-4">
                <ScanText className="mt-0.5 size-4 shrink-0 text-emerald-500" />
                <div>
                  <p className="text-sm font-medium">Auto-OCR + Workspace Ready</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Multi-language OCR for scanned pages, then download or open straight in PDF Workspace.
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Recent Translate Projects ONLY (Box / Table View) */}
          <Card className="border-border/80">
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-3">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <Clock className="size-4 text-primary" /> Recent Projects
              </CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 rounded-lg border border-border bg-secondary/35 p-0.5">
                  {(
                    [
                      { id: 'all', label: `All (${recentProjects.length})` },
                      {
                        id: 'translated',
                        label: `Translated (${recentProjects.filter((i) => i.status === 'translated').length})`,
                      },
                      {
                        id: 'draft',
                        label: `Drafts (${recentProjects.filter((i) => i.status === 'draft').length})`,
                      },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setRecentFilter(tab.id)}
                      className={cn(
                        'cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                        recentFilter === tab.id
                          ? 'bg-background text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <Segmented
                  value={recentView}
                  onValueChange={(v) => setRecentView(v)}
                  size="sm"
                  ariaLabel="Recent projects view mode"
                  options={[
                    { value: 'cards', label: <LayoutGrid className="size-3.5" />, title: 'Card Box View' },
                    { value: 'table', label: <TableProperties className="size-3.5" />, title: 'Table View' },
                  ]}
                />
              </div>
            </CardHeader>

            <CardContent>
              {recentLoading ? (
                <p className="py-6 text-center text-xs text-muted-foreground">Loading translate projects…</p>
              ) : filteredRecentItems.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-secondary/15 px-4 py-8 text-center">
                  <Bookmark className="size-5 text-muted-foreground/70" />
                  <p className="mt-2 text-sm font-medium">No translate projects yet</p>
                  <p className="mt-0.5 max-w-md text-xs text-muted-foreground">
                    Upload a PDF above to translate it, or click <strong>Save Project</strong> to save a draft here for quick access later.
                  </p>
                </div>
              ) : recentView === 'cards' ? (
                /* Compact Box / Card Grid View */
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {filteredRecentItems.map((item) => {
                    const busy = busyRecentId === item.id
                    const isTranslated = item.status === 'translated'
                    const langLabel = `${item.srcLang.toUpperCase()} → ${item.tgtLang.toUpperCase()}`
                    return (
                      <div
                        key={item.id}
                        className={cn(
                          'group flex flex-col justify-between rounded-xl border p-3.5 transition-all hover:border-primary/45 hover:bg-secondary/20',
                          isTranslated ? 'border-emerald-500/30 bg-emerald-500/[0.02]' : 'border-border/80 bg-card',
                        )}
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div
                              className={cn(
                                'flex size-8 shrink-0 items-center justify-center rounded-lg',
                                isTranslated
                                  ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-primary/10 text-primary',
                              )}
                            >
                              {isTranslated ? <CheckCircle2 className="size-4" /> : <Bookmark className="size-4" />}
                            </div>
                            <Badge
                              className={cn(
                                'text-[10px]',
                                isTranslated
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-secondary text-muted-foreground',
                              )}
                            >
                              {isTranslated ? `Translated · ${langLabel}` : `Draft · ${langLabel}`}
                            </Badge>
                          </div>

                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold" title={item.outputName}>
                              {item.outputName}
                            </p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              {formatBytes(item.size)}
                              {item.pageCount ? ` · ${item.pageCount}p` : ''}
                              {` · ${formatRelativeTime(item.createdAt)}`}
                            </p>
                          </div>
                        </div>

                        <div className="mt-3 flex items-center gap-1.5 border-t border-border/60 pt-2.5">
                          {isTranslated ? (
                            <>
                              <Button
                                size="sm"
                                variant="secondary"
                                className="h-7 flex-1 gap-1 px-2 text-xs"
                                disabled={busy}
                                onClick={() => handleOpenRecentInWorkspace(item)}
                              >
                                <FileEdit className="size-3 text-primary" /> Workspace
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 px-2 text-xs"
                                disabled={busy}
                                onClick={() => handleDownloadRecent(item)}
                                title="Download PDF"
                              >
                                <Download className="size-3" />
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 px-2 text-xs"
                                disabled={busy}
                                onClick={() => handleOpenRecentInTranslator(item)}
                                title="Open in Translator"
                              >
                                <Languages className="size-3" />
                              </Button>
                            </>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              className="h-7 flex-1 gap-1 px-2 text-xs"
                              disabled={busy}
                              onClick={() => handleOpenRecentInTranslator(item)}
                            >
                              <Languages className="size-3 text-primary" /> Resume Translate
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-1.5 text-muted-foreground hover:text-destructive"
                            disabled={busy}
                            onClick={() => handleDeleteRecent(item)}
                            title="Delete project"
                          >
                            <Trash2 className="size-3" />
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                /* Compact Table View */
                <div className="overflow-x-auto rounded-xl border border-border/80">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border/80 bg-secondary/40 text-[11px] font-medium text-muted-foreground">
                      <tr>
                        <th className="px-3.5 py-2.5">Project</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="px-3 py-2.5">Pages / Size</th>
                        <th className="px-3 py-2.5">Saved</th>
                        <th className="px-3.5 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {filteredRecentItems.map((item) => {
                        const busy = busyRecentId === item.id
                        const isTranslated = item.status === 'translated'
                        const langLabel = `${item.srcLang.toUpperCase()} → ${item.tgtLang.toUpperCase()}`
                        return (
                          <tr key={item.id} className="transition-colors hover:bg-secondary/25">
                            <td className="max-w-[260px] px-3.5 py-2.5">
                              <div className="flex items-center gap-2">
                                {isTranslated ? (
                                  <CheckCircle2 className="size-3.5 shrink-0 text-emerald-500" />
                                ) : (
                                  <Bookmark className="size-3.5 shrink-0 text-primary" />
                                )}
                                <span className="truncate font-medium" title={item.outputName}>
                                  {item.outputName}
                                </span>
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              {isTranslated ? (
                                <Badge className="bg-emerald-500/15 text-[10px] text-emerald-600 dark:text-emerald-400">
                                  Translated · {langLabel}
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-[10px]">
                                  Saved Draft · {langLabel}
                                </Badge>
                              )}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
                              {item.pageCount ? `${item.pageCount}p · ` : ''}
                              {formatBytes(item.size)}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
                              {formatRelativeTime(item.createdAt)}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <div className="flex items-center justify-end gap-1.5">
                                <Button
                                  size="sm"
                                  variant={isTranslated ? 'outline' : 'secondary'}
                                  className="h-7 gap-1 px-2 text-xs"
                                  disabled={busy}
                                  onClick={() => handleOpenRecentInTranslator(item)}
                                >
                                  <Languages className="size-3" /> {isTranslated ? 'Translate' : 'Resume'}
                                </Button>
                                {isTranslated && (
                                  <>
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      className="h-7 gap-1 px-2 text-xs"
                                      disabled={busy}
                                      onClick={() => handleOpenRecentInWorkspace(item)}
                                    >
                                      <FileEdit className="size-3 text-primary" /> Workspace
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-7 px-2 text-xs"
                                      disabled={busy}
                                      onClick={() => handleDownloadRecent(item)}
                                      title="Download"
                                    >
                                      <Download className="size-3" />
                                    </Button>
                                  </>
                                )}
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-1.5 text-muted-foreground hover:text-destructive"
                                  disabled={busy}
                                  onClick={() => handleDeleteRecent(item)}
                                  title="Delete"
                                >
                                  <Trash2 className="size-3" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Compact Top File Banner */}
          <Card className="border-border/80 bg-card/80">
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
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
                          ·{' '}
                          {analysis.scannedPages.length > 0 && analysis.sampleText.length < 25
                            ? 'Scanned PDF (Auto EN + বাংলা OCR)'
                            : analysis.isMixedLanguage
                              ? 'Mixed Languages Detected'
                              : `Detected: ${PDF_TRANSLATE_LANGUAGES.find((l) => l.code === analysis.detectedLanguage)?.name ?? analysis.detectedLanguage}`}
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
                    Bijoy Bangla Auto-Fix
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

          {/* Main 2-Column Studio Grid */}
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_390px]">
            {/* Left Column: Languages, Layout Mode & Prominent Action/Progress/Result Hero */}
            <div className="space-y-5">
              {/* Step 1: Language Selection */}
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">1. Languages</CardTitle>
                  <CardDescription>Choose source & target languages, or tap a quick pair.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
                    <div className="space-y-1.5">
                      <Label>From (Source PDF)</Label>
                      <Select value={srcLang} onValueChange={setSrcLang} disabled={running}>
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
                      disabled={running}
                      title="Swap languages"
                      aria-label="Swap languages"
                    >
                      <ArrowLeftRight className="size-4" />
                    </Button>

                    <div className="space-y-1.5">
                      <Label>To (Target PDF)</Label>
                      <Select value={tgtLang} onValueChange={setTgtLang} disabled={running}>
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

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-xs text-muted-foreground">Quick pairs:</span>
                    {QUICK_PAIRS.map((pair) => {
                      const active = srcLang === pair.src && tgtLang === pair.tgt
                      return (
                        <button
                          key={pair.label}
                          type="button"
                          disabled={running}
                          onClick={() => applyQuickPair(pair.src, pair.tgt)}
                          className={cn(
                            'cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors',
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

              {/* Step 2: Output Layout */}
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">2. Output PDF Layout</CardTitle>
                  <CardDescription>Keep the original visual layout or generate a clean reading/bilingual document.</CardDescription>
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
                          disabled={running}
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

              {/* Step 3: Prominent Translate Action, Rich Live Progress & Result Hero Card */}
              <Card
                className={cn(
                  'transition-all',
                  result && !running
                    ? 'border-emerald-500/40 bg-emerald-500/[0.04]'
                    : running
                      ? 'border-primary/40 bg-primary/[0.03]'
                      : 'border-primary/25',
                )}
              >
                <CardContent className="p-5 sm:p-6">
                  {/* Idle State */}
                  {!running && !result && (
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="space-y-1">
                        <h3 className="text-base font-semibold">Ready to Translate</h3>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                          <Badge variant="outline" className="font-normal">
                            {ENGINE_LABELS[engine]}
                          </Badge>
                          <Badge variant="outline" className="font-normal">
                            {OUTPUT_MODES.find((m) => m.id === mode)?.title}
                          </Badge>
                          <Badge variant="outline" className="font-normal">
                            {selectedPageCount} {selectedPageCount === 1 ? 'page' : 'pages'} · {dpi} DPI
                          </Badge>
                        </div>
                      </div>
                      <Button
                        size="lg"
                        className="shrink-0 gap-2 px-6"
                        onClick={handleTranslateAll}
                        disabled={!file || analyzing || srcLang === tgtLang || selectedPageCount === 0}
                      >
                        <Languages className="size-4" />
                        Translate {selectedPageCount > 0 ? `${selectedPageCount} Page${selectedPageCount > 1 ? 's' : ''}` : 'PDF'} ({srcMeta?.code.toUpperCase()} → {tgtMeta?.nativeName})
                      </Button>
                    </div>
                  )}

                  {/* Running State — Rich, Organized Live Progress */}
                  {running && (
                    <div className="space-y-5">
                      {/* Stage Stepper + Big Percentage */}
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          {['Preparing', 'Translating Pages', 'Building PDF'].map((label, idx) => {
                            const done = idx < activeStage
                            const current = idx === activeStage
                            return (
                              <div
                                key={label}
                                className={cn(
                                  'flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                                  done
                                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                    : current
                                      ? 'border-primary/50 bg-primary/12 text-primary'
                                      : 'border-border/70 bg-secondary/30 text-muted-foreground',
                                )}
                              >
                                <span
                                  className={cn(
                                    'flex size-4 items-center justify-center rounded-full text-[10px] font-bold',
                                    done
                                      ? 'bg-emerald-500 text-white'
                                      : current
                                        ? 'bg-primary text-primary-foreground'
                                        : 'bg-muted text-muted-foreground',
                                  )}
                                >
                                  {done ? '✓' : idx + 1}
                                </span>
                                {label}
                              </div>
                            )
                          })}
                        </div>
                        <span className="font-mono text-2xl font-bold tracking-tight text-primary">{pct}%</span>
                      </div>

                      {/* Progress Bar + Live Status Text */}
                      <div className="space-y-2">
                        <Progress value={pct} className="h-2.5" />
                        <p className="truncate text-xs font-medium text-muted-foreground">
                          {progressEv?.message || 'Processing…'}
                        </p>
                      </div>

                      {/* 4 Clean Live Metrics */}
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        <div className="rounded-xl border border-border/70 bg-background/80 p-3">
                          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            <Layers className="size-3.5 text-primary" /> Pages
                          </div>
                          <p className="mt-1 font-mono text-sm font-semibold">
                            {progressEv?.currentPage ?? 0} / {progressEv?.totalPages ?? selectedPageCount}
                          </p>
                        </div>
                        <div className="rounded-xl border border-border/70 bg-background/80 p-3">
                          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            <Languages className="size-3.5 text-violet-500" /> Blocks Done
                          </div>
                          <p className="mt-1 font-mono text-sm font-semibold">{progressEv?.translatedBlocks ?? 0}</p>
                        </div>
                        <div className="rounded-xl border border-border/70 bg-background/80 p-3">
                          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            <Zap className="size-3.5 text-emerald-500" /> Cache Saved
                          </div>
                          <p className="mt-1 font-mono text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                            {progressEv?.cacheHits ?? 0} hits
                          </p>
                        </div>
                        <div className="rounded-xl border border-border/70 bg-background/80 p-3">
                          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            <Clock className="size-3.5 text-amber-500" /> Time / ETA
                          </div>
                          <p className="mt-1 truncate font-mono text-sm font-semibold">
                            {formatDuration(elapsedMs)}
                            {etaMs ? <span className="text-xs font-normal text-muted-foreground"> · ~{formatDuration(etaMs)}</span> : null}
                          </p>
                        </div>
                      </div>

                      <div className="flex justify-end">
                        <Button variant="outline" size="sm" className="gap-1.5" onClick={handleCancel}>
                          <Square className="size-3.5" /> Cancel Translation
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Completed State — Prominent Download + Open in PDF Workspace */}
                  {result && !running && (
                    <div className="space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="size-5" />
                          </div>
                          <div>
                            <h3 className="text-base font-semibold text-emerald-700 dark:text-emerald-400">
                              Translated PDF Ready!
                            </h3>
                            <p className="text-xs text-muted-foreground">
                              {getOutputFilename()} · {result.translatedBlocks} blocks translated
                              {result.ocrPages > 0 ? ` · ${result.ocrPages} OCR page(s)` : ''}
                            </p>
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="gap-1.5 text-xs text-muted-foreground"
                          onClick={() => setResult(null)}
                        >
                          <RotateCcw className="size-3.5" /> Translate Again
                        </Button>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        <div className="rounded-xl border border-border/70 bg-background/80 p-3">
                          <span className="text-[11px] text-muted-foreground">Total Pages</span>
                          <p className="mt-0.5 text-sm font-semibold">{result.pageCount}</p>
                        </div>
                        <div className="rounded-xl border border-border/70 bg-background/80 p-3">
                          <span className="text-[11px] text-muted-foreground">File Size</span>
                          <p className="mt-0.5 text-sm font-semibold">{formatBytes(result.bytes.byteLength)}</p>
                        </div>
                        <div className="rounded-xl border border-border/70 bg-background/80 p-3">
                          <span className="text-[11px] text-muted-foreground">Time Taken</span>
                          <p className="mt-0.5 text-sm font-semibold">{formatDuration(result.elapsedMs)}</p>
                        </div>
                        <div className="rounded-xl border border-border/70 bg-background/80 p-3">
                          <span className="text-[11px] text-muted-foreground">Cache Saved</span>
                          <p className="mt-0.5 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                            {result.cacheHits} blocks
                          </p>
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <Button size="lg" className="w-full gap-2" onClick={handleDownload}>
                          <Download className="size-4" /> Download Translated PDF
                        </Button>
                        <Button
                          size="lg"
                          variant="secondary"
                          className="w-full gap-2 border border-primary/25"
                          onClick={handleOpenInWorkspace}
                          disabled={openingWorkspace}
                        >
                          <FileEdit className="size-4 text-primary" />
                          {openingWorkspace ? 'Opening Workspace…' : 'Open in PDF Workspace'}
                        </Button>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Right Column: Engine Picker & Compact Options */}
            <div className="space-y-5">
              {/* Translation Engine Picker */}
              <Card>
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-base">Translation Engine</CardTitle>
                    <Button variant="ghost" size="sm" asChild className="h-7 gap-1 px-2 text-xs text-primary">
                      <Link to="/models">
                        <HardDrive className="size-3.5" /> Manage Models
                      </Link>
                    </Button>
                  </div>
                  <CardDescription>100% free & open-source. Pick speed or max accuracy.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  {/* Browser On-Device AI */}
                  <button
                    type="button"
                    disabled={running || !browserSupport?.supported}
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
                        <Badge className="bg-emerald-500/15 text-[10px] text-emerald-600 dark:text-emerald-400">
                          ~92% · Fastest
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px]">
                          Unavailable
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {browserSupport?.supported
                        ? 'Chrome/Edge native translator — translates 100–200 pages in seconds, locally.'
                        : browserSupport?.reason || 'Requires Chrome/Edge 138+ desktop.'}
                    </p>
                  </button>

                  {/* Local Ollama */}
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => setEngine('ollama')}
                    className={cn(
                      'w-full cursor-pointer rounded-xl border p-3 text-left transition-all',
                      engine === 'ollama'
                        ? 'border-primary bg-primary/8 ring-2 ring-primary/20'
                        : 'border-border/80 hover:border-primary/40',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Bot className="size-4 text-violet-500" />
                        <span className="text-sm font-semibold">Local Ollama (Pro AI)</span>
                      </div>
                      <Badge className="bg-violet-500/15 text-[10px] text-violet-600 dark:text-violet-400">
                        ~96% · Best
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Free local LLMs (Gemma 3, Qwen 2.5) on your PC for human-grade accuracy.
                    </p>
                  </button>

                  {engine === 'ollama' && (
                    <div className="space-y-2.5 rounded-lg border border-border/70 bg-secondary/25 p-3">
                      <div className="flex items-end gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <Label htmlFor="ollama-url" className="text-xs">
                            Ollama Server URL
                          </Label>
                          <Input
                            id="ollama-url"
                            value={ollamaUrl}
                            onChange={(e) => setOllamaUrl(e.target.value)}
                            placeholder="http://localhost:11434"
                            className="h-8 text-xs"
                          />
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          className="h-8 gap-1 text-xs"
                          onClick={checkOllama}
                          disabled={ollamaStatus === 'checking'}
                        >
                          <RefreshCw className={cn('size-3', ollamaStatus === 'checking' && 'animate-spin')} />
                          Test
                        </Button>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="ollama-model" className="text-xs">
                          Model Name {ollamaStatus === 'connected' ? `(${ollamaModels.length} installed)` : ''}
                        </Label>
                        {ollamaModels.length > 0 ? (
                          <Select value={ollamaModel} onValueChange={setOllamaModel}>
                            <SelectTrigger id="ollama-model" size="sm">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {ollamaModels.map((m) => (
                                <SelectItem key={m} value={m}>
                                  {m}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <Input
                            id="ollama-model"
                            value={ollamaModel}
                            onChange={(e) => setOllamaModel(e.target.value)}
                            placeholder="gemma3:4b or qwen2.5:7b"
                            className="h-8 text-xs"
                          />
                        )}
                      </div>
                    </div>
                  )}

                  {/* Offline NLLB-200 */}
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => setEngine('local-nllb')}
                    className={cn(
                      'w-full cursor-pointer rounded-xl border p-3 text-left transition-all',
                      engine === 'local-nllb'
                        ? 'border-primary bg-primary/8 ring-2 ring-primary/20'
                        : 'border-border/80 hover:border-primary/40',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Sparkles className="size-4 text-primary" />
                        <span className="text-sm font-semibold">Offline NLLB-200 (600M)</span>
                      </div>
                      <Badge variant="secondary" className="text-[10px]">
                        ~88% · Offline বাংলা
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Meta 200-language model cached in browser (~620 MB). Strong offline Bangla.
                    </p>
                  </button>

                  {/* Offline M2M100 */}
                  <button
                    type="button"
                    disabled={running}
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
                        <Cpu className="size-4 text-muted-foreground" />
                        <span className="text-sm font-semibold">Offline M2M100 (418M)</span>
                      </div>
                      <Badge variant="outline" className="text-[10px]">
                        Lighter (~470 MB)
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Lighter offline model for low-RAM devices. Works in every browser.
                    </p>
                  </button>

                  {/* Self-Hosted LibreTranslate */}
                  <button
                    type="button"
                    disabled={running}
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
                      Connect to your own free local/Docker LibreTranslate server.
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

                  {(engine === 'local-ai' || engine === 'local-nllb') && selectedPageCount > 15 && (
                    <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/8 p-2.5 text-xs text-amber-700 dark:text-amber-300">
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                      <span>
                        Translating {selectedPageCount} pages on CPU/WASM takes a few minutes. Use Chrome On-Device AI or Ollama for instant speed.
                      </span>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Options */}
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
                      disabled={running}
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
                        Runs local multi-language OCR when a page has no selectable text.
                      </p>
                    </div>
                    <Switch checked={autoOcr} onCheckedChange={setAutoOcr} disabled={running} />
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
