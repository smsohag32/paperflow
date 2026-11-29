import * as React from 'react'
import { Link } from 'react-router'
import {
  HardDrive,
  Download,
  Trash2,
  Cpu,
  CheckCircle2,
  RefreshCw,
  Sparkles,
  Languages,
  Bot,
  Zap,
  MemoryStick,
  ExternalLink,
  PowerOff,
  Play,
  ArrowRight,
  Database,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Label } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Badge } from '@/components/ui/misc'
import {
  LOCAL_MODELS,
  clearAllCachedModels,
  getCachedModelIds,
  removeCachedModel,
  type AiTaskKind,
  type LocalModelSpec,
} from '@/lib/ai/models'
import { aiClient, type AiProgressEvent } from '@/lib/ai/engine'
import {
  checkBrowserTranslatorSupport,
  probeOllamaServer,
  type BrowserTranslatorSupport,
} from '@/lib/pdf/translate-engine'
import { probeWebGPU } from '@/lib/performance/device'
import { formatBytes } from '@/lib/utils/format'
import { cn } from '@/lib/utils/cn'

type FilterTab = 'all' | AiTaskKind

interface DownloadState {
  modelId: string
  status: string
  file?: string
  progress: number
}

export default function ModelsRoute() {
  const [filter, setFilter] = React.useState<FilterTab>('all')
  const [cachedIds, setCachedIds] = React.useState<Set<string>>(new Set())
  const [loadedIds, setLoadedIds] = React.useState<Set<string>>(() => new Set(aiClient.loadedModels))
  const [downloading, setDownloading] = React.useState<DownloadState | null>(null)
  const [busyModelId, setBusyModelId] = React.useState<string | null>(null)

  // Storage & Hardware diagnostics
  const [storageUsage, setStorageUsage] = React.useState<{ usage: number; quota: number } | null>(null)
  const [webgpuOk, setWebgpuOk] = React.useState<boolean | null>(null)
  const [webgpuInfo, setWebgpuInfo] = React.useState<string>('')

  // External free local engines status
  const [browserEnBn, setBrowserEnBn] = React.useState<BrowserTranslatorSupport | null>(null)
  const [browserBnEn, setBrowserBnEn] = React.useState<BrowserTranslatorSupport | null>(null)
  const [ollamaUrl, setOllamaUrl] = React.useState('http://localhost:11434')
  const [ollamaChecking, setOllamaChecking] = React.useState(false)
  const [ollamaConnected, setOllamaConnected] = React.useState<boolean | null>(null)
  const [ollamaModels, setOllamaModels] = React.useState<string[]>([])

  const refreshAll = React.useCallback(async () => {
    const [cached, gpu, enBn, bnEn] = await Promise.all([
      getCachedModelIds(),
      probeWebGPU(),
      checkBrowserTranslatorSupport('en', 'bn'),
      checkBrowserTranslatorSupport('bn', 'en'),
    ])
    setCachedIds(cached)
    setLoadedIds(new Set(aiClient.loadedModels))
    setWebgpuOk(gpu.ok)
    setWebgpuInfo(gpu.adapterInfo || (gpu.ok ? 'WebGPU Active' : 'CPU / WASM Mode'))
    setBrowserEnBn(enBn)
    setBrowserBnEn(bnEn)

    if (navigator.storage?.estimate) {
      try {
        const est = await navigator.storage.estimate()
        setStorageUsage({ usage: est.usage ?? 0, quota: est.quota ?? 0 })
      } catch {
        /* ignore */
      }
    }
  }, [])

  React.useEffect(() => {
    refreshAll()
  }, [refreshAll])

  const handleDownloadAndLoad = async (model: LocalModelSpec) => {
    if (downloading) {
      toast.info('Another model is currently downloading. Please wait.')
      return
    }
    setDownloading({ modelId: model.id, status: 'Starting download…', progress: 0.02 })
    try {
      await aiClient.loadModel(model.id, (ev: AiProgressEvent) => {
        setDownloading({
          modelId: model.id,
          status: ev.status || 'Downloading…',
          file: ev.file,
          progress: ev.progress ?? 0.4,
        })
      })
      toast.success(`${model.name} is cached offline & ready to use!`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Failed to download ${model.name}`)
    } finally {
      setDownloading(null)
      await refreshAll()
    }
  }

  const handleUnload = async (model: LocalModelSpec) => {
    setBusyModelId(model.id)
    try {
      await aiClient.unload(model.id)
      toast.success(`Unloaded ${model.name} from RAM`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to unload model')
    } finally {
      setBusyModelId(null)
      await refreshAll()
    }
  }

  const handleUnloadAll = async () => {
    try {
      await aiClient.unload()
      toast.success('All models unloaded from RAM')
      await refreshAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to unload models')
    }
  }

  const handleDeleteCache = async (model: LocalModelSpec) => {
    setBusyModelId(model.id)
    try {
      if (aiClient.loadedModels.has(model.id)) {
        await aiClient.unload(model.id)
      }
      const removed = await removeCachedModel(model.id)
      toast.success(`Deleted ${model.name} from browser cache (${removed} file${removed === 1 ? '' : 's'})`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete model cache')
    } finally {
      setBusyModelId(null)
      await refreshAll()
    }
  }

  const handleClearAllCache = async () => {
    try {
      await aiClient.unload()
      await clearAllCachedModels()
      toast.success('All offline AI models cleared from browser storage')
      await refreshAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to clear model cache')
    }
  }

  const handleCheckOllama = async () => {
    setOllamaChecking(true)
    const probe = await probeOllamaServer(ollamaUrl)
    setOllamaChecking(false)
    setOllamaConnected(probe.ok)
    setOllamaModels(probe.models)
    if (probe.ok) {
      toast.success(`Ollama connected — ${probe.models.length} local model(s) found`)
    } else {
      toast.error(probe.error || 'Could not reach Ollama server')
    }
  }

  const filteredModels = LOCAL_MODELS.filter((m) => filter === 'all' || m.task === filter)
  const cachedCount = cachedIds.size
  const loadedCount = loadedIds.size
  const estimatedCachedBytes = LOCAL_MODELS.filter((m) => cachedIds.has(m.id)).reduce((s, m) => s + m.sizeBytes, 0)

  return (
    <div className="w-full space-y-6 p-4 pb-16 sm:p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary ring-1 ring-primary/20">
            <HardDrive className="size-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Offline Models Manager</h1>
              <Badge variant="secondary" className="gap-1 text-[11px]">
                <Database className="size-3 text-primary" /> Browser Cache Storage
              </Badge>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Download, preload, unload RAM, or delete open-source AI & translation models stored locally in your browser — 100% free & offline-ready.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={refreshAll} className="gap-1.5">
            <RefreshCw className="size-3.5" /> Refresh
          </Button>
          {loadedCount > 0 && (
            <Button variant="outline" size="sm" onClick={handleUnloadAll} className="gap-1.5">
              <PowerOff className="size-3.5" /> Unload All RAM ({loadedCount})
            </Button>
          )}
          {cachedCount > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleClearAllCache}
              disabled={Boolean(downloading)}
              className="gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 className="size-3.5" /> Clear All Cache
            </Button>
          )}
        </div>
      </div>

      {/* Top Stats Row */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-border/80">
          <CardContent className="flex items-center gap-3.5 p-4">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="size-5" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Downloaded Offline</p>
              <p className="text-lg font-semibold">
                {cachedCount} / {LOCAL_MODELS.length}{' '}
                <span className="text-xs font-normal text-muted-foreground">
                  ({estimatedCachedBytes > 0 ? `~${formatBytes(estimatedCachedBytes)}` : '0 MB'})
                </span>
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/80">
          <CardContent className="flex items-center gap-3.5 p-4">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
              <MemoryStick className="size-5" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Active in RAM</p>
              <p className="text-lg font-semibold">
                {loadedCount} <span className="text-xs font-normal text-muted-foreground">loaded now</span>
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/80">
          <CardContent className="flex items-center gap-3.5 p-4">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-sky-500/12 text-sky-600 dark:text-sky-400">
              <HardDrive className="size-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Browser Storage</p>
              <p className="truncate text-lg font-semibold">
                {storageUsage ? formatBytes(storageUsage.usage) : '—'}
                {storageUsage && storageUsage.quota > 0 && (
                  <span className="text-xs font-normal text-muted-foreground">
                    {' '}
                    / {formatBytes(storageUsage.quota)}
                  </span>
                )}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/80">
          <CardContent className="flex items-center gap-3.5 p-4">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-amber-500/12 text-amber-600 dark:text-amber-400">
              <Cpu className="size-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Compute Engine</p>
              <p className="truncate text-sm font-semibold">
                {webgpuOk === null ? 'Detecting…' : webgpuOk ? 'WebGPU Accelerated' : 'WASM (CPU)'}
              </p>
              <p className="truncate text-[11px] text-muted-foreground">{webgpuInfo}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Category Filter Pills + Quick Links */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `All Models (${LOCAL_MODELS.length})` },
              {
                id: 'translation',
                label: `Translation (${LOCAL_MODELS.filter((m) => m.task === 'translation').length})`,
              },
              { id: 'chat', label: `Document AI (${LOCAL_MODELS.filter((m) => m.task === 'chat').length})` },
              {
                id: 'embeddings',
                label: `Embeddings (${LOCAL_MODELS.filter((m) => m.task === 'embeddings').length})`,
              },
            ] as { id: FilterTab; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={cn(
                'cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors',
                filter === tab.id
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" asChild className="gap-1.5">
            <Link to="/translate">
              <Languages className="size-3.5" /> Open PDF Translator <ArrowRight className="size-3.5" />
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild className="gap-1.5">
            <Link to="/ai">
              <Sparkles className="size-3.5" /> AI Workspace
            </Link>
          </Button>
        </div>
      </div>

      {/* Offline Model Catalog Grid */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {filteredModels.map((model) => {
          const isCached = cachedIds.has(model.id)
          const isLoaded = loadedIds.has(model.id)
          const isDownloadingThis = downloading?.modelId === model.id
          const isBusy = busyModelId === model.id
          const isNllb = model.id.includes('nllb')

          return (
            <Card
              key={model.id}
              className={cn(
                'flex flex-col justify-between transition-all',
                isLoaded
                  ? 'border-primary/50 ring-1 ring-primary/20'
                  : isCached
                    ? 'border-emerald-500/35'
                    : 'border-border/80',
              )}
            >
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div
                      className={cn(
                        'flex size-8 shrink-0 items-center justify-center rounded-lg',
                        model.task === 'translation'
                          ? 'bg-primary/12 text-primary'
                          : model.task === 'chat'
                            ? 'bg-violet-500/12 text-violet-600 dark:text-violet-400'
                            : 'bg-sky-500/12 text-sky-600 dark:text-sky-400',
                      )}
                    >
                      {model.task === 'translation' ? (
                        <Languages className="size-4" />
                      ) : model.task === 'chat' ? (
                        <Sparkles className="size-4" />
                      ) : (
                        <Database className="size-4" />
                      )}
                    </div>
                    <Badge variant="outline" className="text-[10px] capitalize">
                      {model.task}
                    </Badge>
                    {isNllb && (
                      <Badge className="bg-primary/15 text-[10px] text-primary">Best Offline বাংলা</Badge>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    {isLoaded ? (
                      <Badge className="bg-emerald-500/15 text-[10px] text-emerald-600 dark:text-emerald-400">
                        In RAM
                      </Badge>
                    ) : isCached ? (
                      <Badge variant="secondary" className="text-[10px] text-emerald-600 dark:text-emerald-400">
                        Cached
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px] text-muted-foreground">
                        Not Downloaded
                      </Badge>
                    )}
                  </div>
                </div>

                <CardTitle className="mt-2.5 text-base leading-snug">{model.name}</CardTitle>
                <CardDescription className="text-xs leading-relaxed">{model.description}</CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                {/* Specs */}
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-secondary/35 p-2.5 text-[11px]">
                  <div>
                    <span className="text-muted-foreground">Size</span>
                    <p className="font-semibold">{model.sizeLabel}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Memory</span>
                    <p className="truncate font-semibold">{model.ramEstimate.replace(' RAM', '')}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">License</span>
                    <a
                      href={model.licenseUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-0.5 font-semibold text-primary hover:underline"
                    >
                      {model.license} <ExternalLink className="size-2.5" />
                    </a>
                  </div>
                </div>

                {/* Task Tags */}
                <div className="flex flex-wrap gap-1">
                  {model.supportedTasks.map((t) => (
                    <span
                      key={t}
                      className="rounded-md bg-secondary/60 px-2 py-0.5 text-[11px] text-muted-foreground"
                    >
                      {t}
                    </span>
                  ))}
                </div>

                {/* Live Download Progress */}
                {isDownloadingThis && (
                  <div className="space-y-1.5 rounded-lg border border-primary/25 bg-primary/5 p-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate font-medium">
                        {downloading.file ? `Downloading ${downloading.file}` : downloading.status}
                      </span>
                      <span className="shrink-0 font-mono">{Math.round(downloading.progress * 100)}%</span>
                    </div>
                    <Progress value={Math.round(downloading.progress * 100)} />
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex items-center gap-2 pt-1">
                  {!isLoaded ? (
                    <Button
                      size="sm"
                      variant={isCached ? 'secondary' : 'default'}
                      className="flex-1 gap-1.5"
                      disabled={Boolean(downloading) || isBusy}
                      onClick={() => handleDownloadAndLoad(model)}
                    >
                      {isCached ? (
                        <>
                          <Play className="size-3.5" /> Load into RAM
                        </>
                      ) : (
                        <>
                          <Download className="size-3.5" /> Download ({model.sizeLabel})
                        </>
                      )}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1 gap-1.5"
                      disabled={isBusy}
                      onClick={() => handleUnload(model)}
                    >
                      <PowerOff className="size-3.5" /> Unload RAM
                    </Button>
                  )}

                  {isCached && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={Boolean(downloading) || isBusy}
                      onClick={() => handleDeleteCache(model)}
                      title="Delete cached model files"
                      aria-label={`Delete ${model.name} cache`}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>

      {/* Native & Local Desktop Engines Section */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Chrome / Edge On-Device Translator Status */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Zap className="size-4 text-amber-500" /> Browser On-Device Translator API
              </CardTitle>
              <Badge
                variant={browserEnBn?.supported ? 'success' : 'outline'}
              >
                {browserEnBn?.supported ? 'Ready (~92% Accuracy)' : 'Not Detected'}
              </Badge>
            </div>
            <CardDescription>
              Built into Chrome/Edge 138+ desktop. Downloads compact native language packs automatically — zero manual setup, fastest speed for 100-page PDFs.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-border/70 bg-secondary/25 p-3 text-xs">
              <p className="font-medium">English → বাংলা (EN → BN)</p>
              <p className="mt-1 text-muted-foreground capitalize">
                Status: <strong>{browserEnBn?.status ?? 'checking…'}</strong>
              </p>
            </div>
            <div className="rounded-lg border border-border/70 bg-secondary/25 p-3 text-xs">
              <p className="font-medium">বাংলা → English (BN → EN)</p>
              <p className="mt-1 text-muted-foreground capitalize">
                Status: <strong>{browserBnEn?.status ?? 'checking…'}</strong>
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Local Ollama Pro Accuracy Status */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Bot className="size-4 text-violet-500" /> Local Ollama Server (~96% Pro Accuracy)
              </CardTitle>
              {ollamaConnected === true ? (
                <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  Connected ({ollamaModels.length})
                </Badge>
              ) : ollamaConnected === false ? (
                <Badge variant="outline">Offline</Badge>
              ) : (
                <Badge variant="secondary">Optional</Badge>
              )}
            </div>
            <CardDescription>
              Run free open-source LLMs (<code>gemma3:4b</code>, <code>qwen2.5:7b</code>) on your own PC for human-grade English ↔ বাংলা translation.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1 space-y-1">
                <Label htmlFor="models-ollama-url" className="text-xs">
                  Ollama Local URL
                </Label>
                <Input
                  id="models-ollama-url"
                  value={ollamaUrl}
                  onChange={(e) => setOllamaUrl(e.target.value)}
                  placeholder="http://localhost:11434"
                  className="h-8 text-xs"
                />
              </div>
              <Button
                size="sm"
                variant="secondary"
                className="h-8 gap-1.5 text-xs"
                onClick={handleCheckOllama}
                disabled={ollamaChecking}
              >
                <RefreshCw className={cn('size-3.5', ollamaChecking && 'animate-spin')} />
                Scan Models
              </Button>
            </div>

            {ollamaModels.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {ollamaModels.map((name) => (
                  <Badge key={name} variant="secondary" className="font-mono text-[11px]">
                    {name}
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="rounded-lg bg-secondary/35 px-3 py-2 text-[11px] text-muted-foreground">
                Quick setup: install free Ollama, run <code>ollama pull gemma3:4b</code>, and start with{' '}
                <code>OLLAMA_ORIGINS=&quot;*&quot; ollama serve</code>.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
