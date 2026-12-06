import * as React from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import {
  Star,
  Search,
  FileText,
  Trash2,
  Download,
  Play,
  Layers,
  ShieldCheck,
  ArrowUpRight,
} from 'lucide-react'
import { toast } from 'sonner'
import { Input, Label } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { SimpleSelect } from '@/components/ui/select'
import { Badge } from '@/components/ui/misc'
import { Paginated } from '@/components/ui/pagination'
import { FileDropzone } from '@/components/upload/FileDropzone'
import { CATEGORY_LABELS, TOOLS, type ToolCategory, type ToolDef } from '@/app/config/tools'
import { usePreferences } from '@/stores/preferences'
import { useQueueStore } from '@/stores/queue'
import { useWorkspace } from '@/stores/workspace'
import { deleteLibraryFile, getLibraryFile, listLibraryFiles } from '@/lib/storage/repo'
import { compressPdf, COMPRESSION_PRESETS } from '@/lib/pdf/compress'
import { stripMetadata } from '@/lib/security/security'
import { downloadBlob, downloadOutputs, pdfBlob } from '@/lib/utils/download'
import { formatBytes, formatRelativeTime, withSuffix } from '@/lib/utils/format'
import type { LibraryFile } from '@/types/common'
import { cn } from '@/lib/utils/cn'

// Keyword-bearing section headings for the grouped view (each is an <h2>).
const CATEGORY_HEADINGS: Record<ToolCategory, { title: string; text: string }> = {
  edit: { title: 'Edit & sign PDF', text: 'Edit, annotate, sign and create documents.' },
  organize: { title: 'Organize PDF', text: 'Merge, split and rearrange pages.' },
  optimize: { title: 'Optimize PDF', text: 'Shrink file size and process files in bulk.' },
  convert: { title: 'Convert PDF', text: 'Turn PDFs into images, Word, text or HTML, and back.' },
  scan: { title: 'Scan & OCR', text: 'Make scans searchable and clean them up.' },
  ai: {
    title: 'AI & data extraction',
    text: 'Summarize, translate and pull data out of PDFs, on your device.',
  },
  security: { title: 'PDF security', text: 'Password-protect, unlock and redact.' },
}
const CATEGORY_ORDER: ToolCategory[] = ['organize', 'optimize', 'edit', 'convert', 'scan', 'ai', 'security']

export default function ToolsRoute() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const activeTab = params.get('tab') || 'all'

  const favoriteIds = usePreferences((s) => s.favoriteTools)
  const toggleFavorite = usePreferences((s) => s.toggleFavorite)
  const pushRecentTool = usePreferences((s) => s.pushRecentTool)
  const openFile = useWorkspace((s) => s.openFile)

  const jobs = useQueueStore((s) => s.jobs)
  const enqueue = useQueueStore((s) => s.enqueue)

  const [query, setQuery] = React.useState('')
  const [category, setCategory] = React.useState<'all' | ToolCategory>('all')
  const [recentFiles, setRecentFiles] = React.useState<LibraryFile[]>([])

  // Batch processing state
  const [batchFiles, setBatchFiles] = React.useState<File[]>([])
  const [batchAction, setBatchAction] = React.useState<'compress' | 'strip-meta' | 'rename'>('compress')
  const [batchPrefix, setBatchPrefix] = React.useState('processed-')

  React.useEffect(() => {
    listLibraryFiles(1000)
      .then(setRecentFiles)
      .catch(() => {})
  }, [activeTab])

  const filteredTools = TOOLS.filter((t) => {
    if (activeTab === 'favorites' && !favoriteIds.includes(t.id)) return false
    if (category !== 'all' && t.category !== category) return false
    if (!query.trim()) return true
    const q = query.toLowerCase()
    return (
      t.name.toLowerCase().includes(q) ||
      t.description.toLowerCase().includes(q) ||
      t.keywords.some((k) => k.includes(q))
    )
  })

  const runBatch = () => {
    if (batchFiles.length === 0) return
    for (const file of batchFiles) {
      enqueue(
        {
          tool: `batch-${batchAction}`,
          title: `${batchAction === 'compress' ? 'Compress' : batchAction === 'strip-meta' ? 'Clean metadata' : 'Rename'}: ${file.name}`,
          fileName: file.name,
        },
        async ({ signal, setProgress }) => {
          if (batchAction === 'compress') {
            const res = await compressPdf(file, {
              preset: 'balanced',
              ...COMPRESSION_PRESETS.balanced,
              signal,
              onProgress: (p, status) => setProgress(p, status),
            })
            return { name: withSuffix(file.name, '-compressed', 'pdf'), blob: pdfBlob(res.bytes) }
          }
          if (batchAction === 'strip-meta') {
            setProgress(0.4, 'Removing metadata…')
            const bytes = await stripMetadata(file)
            setProgress(1, 'Done')
            return { name: withSuffix(file.name, '-clean', 'pdf'), blob: pdfBlob(bytes) }
          }
          setProgress(1, 'Renamed')
          return { name: `${batchPrefix}${file.name}`, blob: file }
        },
      )
    }
    toast.success(`Queued ${batchFiles.length} files for local batch processing`)
    setBatchFiles([])
  }

  const completedOutputs = jobs.filter((j) => j.status === 'done' && j.output).map((j) => j.output!)

  return (
    <div className="mx-auto w-full max-w-[1320px] space-y-8 px-4 py-8 md:px-8 lg:py-10">
      <header className="space-y-3">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-card px-2.5 py-1 text-[12px] font-medium text-muted-foreground shadow-xs">
          <ShieldCheck className="size-3.5 text-primary" />
          {TOOLS.filter((t) => t.id !== 'batch').length} free tools · no upload · open source
        </span>
        <h1 className="text-[28px] leading-tight font-semibold md:text-[32px]">All PDF Tools</h1>
        <p className="max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
          Merge, split, compress, edit, sign, convert, OCR, translate and protect PDF files for free. Every
          tool runs in your browser, so your documents are never uploaded to a server.
        </p>
      </header>

      <Tabs value={activeTab} onValueChange={(v) => setParams(v === 'all' ? {} : { tab: v })}>
        <TabsList>
          <TabsTrigger value="all">All Tools</TabsTrigger>
          <TabsTrigger value="favorites">Favorites ({favoriteIds.length})</TabsTrigger>
          <TabsTrigger value="recent">Recent Files ({recentFiles.length})</TabsTrigger>
          <TabsTrigger value="batch">Batch &amp; Queue</TabsTrigger>
        </TabsList>

        <TabsContent value="all" className="mt-6 space-y-8">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter tools by name or capability…"
                className="pl-9"
              />
            </div>
            <SimpleSelect
              className="w-48"
              value={category}
              onValueChange={(v) => setCategory(v as 'all' | ToolCategory)}
              options={[
                { value: 'all', label: 'All categories' },
                ...Object.entries(CATEGORY_LABELS).map(([k, v]) => ({ value: k as ToolCategory, label: v })),
              ]}
            />
          </div>

          {query.trim() || category !== 'all' ? (
            filteredTools.length ? (
              <ToolGrid
                tools={filteredTools}
                favoriteIds={favoriteIds}
                onFav={toggleFavorite}
                onOpen={pushRecentTool}
              />
            ) : (
              <div className="rounded-xl border border-dashed border-input px-6 py-12 text-center text-sm text-muted-foreground">
                No tools match “{query}”.
              </div>
            )
          ) : (
            <div className="space-y-12">
              {CATEGORY_ORDER.map((cat) => {
                const list = TOOLS.filter((t) => t.category === cat)
                if (!list.length) return null
                return (
                  <section key={cat} aria-labelledby={`cat-${cat}`} className="space-y-4">
                    <div className="space-y-1">
                      <h2 id={`cat-${cat}`} className="text-lg font-semibold">
                        {CATEGORY_HEADINGS[cat].title}
                      </h2>
                      <p className="text-sm text-muted-foreground">{CATEGORY_HEADINGS[cat].text}</p>
                    </div>
                    <ToolGrid
                      tools={list}
                      favoriteIds={favoriteIds}
                      onFav={toggleFavorite}
                      onOpen={pushRecentTool}
                    />
                  </section>
                )
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="favorites" className="mt-5">
          {filteredTools.length === 0 ? (
            <Card className="p-8 text-center text-sm text-muted-foreground">
              No favorite tools yet. Click the star on any tool to pin it here.
            </Card>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredTools.map((tool) => {
                const Icon = tool.icon
                return (
                  <Card
                    key={tool.id}
                    onClick={() => navigate(tool.route)}
                    className="cursor-pointer transition-colors hover:border-primary/40"
                  >
                    <CardHeader className="pb-2">
                      <CardTitle className="flex items-center gap-2">
                        <Icon className="size-4 text-primary" /> {tool.name}
                      </CardTitle>
                      <CardDescription>{tool.description}</CardDescription>
                    </CardHeader>
                  </Card>
                )
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="recent" className="mt-5">
          <Card>
            <CardHeader>
              <CardTitle>Recent Local Files</CardTitle>
              <CardDescription>
                Saved inside your browser&apos;s IndexedDB for instant reopening.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {recentFiles.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  No recent files stored locally.
                </p>
              ) : (
                <Paginated
                  items={recentFiles}
                  pageSize={10}
                  pageSizeOptions={[10, 20, 50]}
                  storageKey="tools-recent"
                  itemLabel="files"
                >
                  {(pageFiles) => (
                    <div className="divide-y">
                      {pageFiles.map((f) => (
                        <div key={f.id} className="flex items-center justify-between gap-3 py-2.5">
                          <button
                            type="button"
                            onClick={async () => {
                              const found = await getLibraryFile(f.id)
                              if (found) {
                                await openFile(found.file, { existingSourceId: f.id })
                                navigate('/workspace')
                              }
                            }}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left hover:underline"
                          >
                            <FileText className="size-4 shrink-0 text-primary" />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium">{f.name}</p>
                              <p className="text-xs text-muted-foreground">
                                {formatBytes(f.size)} · {formatRelativeTime(f.lastOpenedAt)}
                              </p>
                            </div>
                          </button>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            onClick={async () => {
                              await deleteLibraryFile(f.id)
                              setRecentFiles((prev) => prev.filter((x) => x.id !== f.id))
                            }}
                          >
                            <Trash2 className="size-4 text-muted-foreground" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </Paginated>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="batch" className="mt-5 space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Layers className="size-4 text-primary" /> Batch Processor
              </CardTitle>
              <CardDescription>
                Process multiple PDFs with bounded concurrency so low-end devices stay responsive.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <FileDropzone
                compact
                multiple
                onFiles={(files) => setBatchFiles((prev) => [...prev, ...files])}
                title="Add PDFs to batch"
                description="Select multiple PDFs to queue together"
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Batch action</Label>
                  <SimpleSelect
                    value={batchAction}
                    onValueChange={(v) => setBatchAction(v as typeof batchAction)}
                    options={[
                      { value: 'compress', label: 'Compress (Balanced preset)' },
                      { value: 'strip-meta', label: 'Remove metadata (Privacy clean)' },
                      { value: 'rename', label: 'Batch rename with prefix' },
                    ]}
                  />
                </div>
                {batchAction === 'rename' && (
                  <div className="space-y-1.5">
                    <Label>Filename prefix</Label>
                    <Input value={batchPrefix} onChange={(e) => setBatchPrefix(e.target.value)} />
                  </div>
                )}
              </div>
              {batchFiles.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>{batchFiles.length} file(s) ready</span>
                    <Button variant="ghost" size="xs" onClick={() => setBatchFiles([])}>
                      Clear list
                    </Button>
                  </div>
                  <Button onClick={runBatch}>
                    <Play className="size-3.5" /> Start Batch ({batchFiles.length} files)
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          {jobs.length > 0 && (
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle>Queue Results ({jobs.length})</CardTitle>
                {completedOutputs.length > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => downloadOutputs(completedOutputs, 'paperflow-batch.zip')}
                  >
                    <Download className="size-3.5" /> Download All ({completedOutputs.length})
                  </Button>
                )}
              </CardHeader>
              <CardContent className="divide-y">
                {jobs.map((j) => (
                  <div key={j.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{j.title}</p>
                      <p className="text-xs text-muted-foreground">{j.detail || j.status}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={
                          j.status === 'done' ? 'success' : j.status === 'error' ? 'destructive' : 'secondary'
                        }
                      >
                        {j.status}
                      </Badge>
                      {j.output && (
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => downloadBlob(j.output!.blob, j.output!.name)}
                        >
                          Download
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  )
}

function ToolGrid({
  tools,
  favoriteIds,
  onFav,
  onOpen,
}: {
  tools: ToolDef[]
  favoriteIds: string[]
  onFav: (id: string) => void
  onOpen: (id: string) => void
}) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {tools.map((tool) => {
        const Icon = tool.icon
        const isFav = favoriteIds.includes(tool.id)
        return (
          <li key={tool.id} className="group relative flex">
            {/* A real link, so crawlers can follow it and users can open it in a new tab */}
            <Link
              to={tool.route}
              onClick={() => onOpen(tool.id)}
              className="flex w-full flex-col gap-4 rounded-xl border border-border/70 bg-card p-5 shadow-xs transition-[transform,box-shadow,border-color] duration-200 ease-out-soft hover:-translate-y-0.5 hover:border-border hover:shadow-md"
            >
              <div className="flex size-10 items-center justify-center rounded-[10px] bg-secondary text-foreground/70 ring-1 ring-border/60 transition-colors group-hover:bg-primary/10 group-hover:text-primary group-hover:ring-primary/15">
                <Icon className="size-[18px]" />
              </div>
              <div className="space-y-1.5">
                <h3 className="flex items-center gap-2 text-[14.5px] font-semibold tracking-tight">
                  {tool.name}
                  {tool.ai && <Badge variant="primary">Local AI</Badge>}
                </h3>
                <p className="text-[13px] leading-relaxed text-muted-foreground">{tool.description}</p>
              </div>
            </Link>
            <div className="absolute top-4 right-4 flex items-center gap-1">
              <button
                type="button"
                aria-label={isFav ? `Remove ${tool.name} from favorites` : `Add ${tool.name} to favorites`}
                onClick={() => onFav(tool.id)}
                className={cn(
                  'rounded-md p-1.5 transition-[opacity,background-color] hover:bg-secondary focus-visible:opacity-100',
                  isFav ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
                )}
              >
                <Star
                  className={cn('size-4', isFav ? 'fill-warning text-warning' : 'text-muted-foreground')}
                />
              </button>
              <ArrowUpRight className="pointer-events-none size-4 text-muted-foreground/40 transition-[transform,color] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary" />
            </div>
          </li>
        )
      })}
    </ul>
  )
}
