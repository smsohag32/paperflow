import * as React from 'react'
import { useNavigate } from 'react-router'
import {
  FileText,
  Star,
  Clock,
  FolderOpen,
  ArrowUpRight,
  Trash2,
  History,
  Upload,
  ShieldCheck,
  Layers,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Paginated } from '@/components/ui/pagination'
import { TOOLS, type ToolCategory } from '@/app/config/tools'
import { usePreferences } from '@/stores/preferences'
import { useWorkspace } from '@/stores/workspace'
import { deleteLibraryFile, getLibraryFile, listLibraryFiles } from '@/lib/storage/repo'
import { getDB, type StoredProject } from '@/lib/storage/db'
import type { LibraryFile } from '@/types/common'
import { formatBytes, formatRelativeTime } from '@/lib/utils/format'
import { ACCEPTED_UNIVERSAL_FILES, ensurePdfFile } from '@/lib/pdf/convert'
import { cn } from '@/lib/utils/cn'

type FilterTab = 'all' | 'pinned' | 'edit' | 'organize' | 'convert' | 'ai' | 'security'

const FILTER_TABS: { id: FilterTab; label: string }[] = [
  { id: 'all', label: 'All Tools' },
  { id: 'edit', label: 'Edit & Docs' },
  { id: 'organize', label: 'Organize' },
  { id: 'convert', label: 'Convert & Scan' },
  { id: 'ai', label: 'Local AI' },
  { id: 'security', label: 'Security' },
]

const CATEGORY_LABEL: Record<ToolCategory, string> = {
  edit: 'Edit',
  organize: 'Organize',
  optimize: 'Optimize',
  convert: 'Convert',
  scan: 'Scan',
  ai: 'Local AI',
  security: 'Security',
}

const FORMATS = ['PDF', 'DOCX', 'Markdown', 'HTML', 'TXT', 'PNG · JPG · WebP']

// 12 core tools -> balanced 4x3 grid on desktop (zero orphan cards)
const DASHBOARD_TOOLS = TOOLS.filter((t) => t.id !== 'batch')

export default function DashboardRoute() {
  const navigate = useNavigate()
  const openFile = useWorkspace((s) => s.openFile)
  const appendFile = useWorkspace((s) => s.appendFile)
  const loadSavedProject = useWorkspace((s) => s.loadSavedProject)
  const restoreAutosave = useWorkspace((s) => s.restoreAutosave)
  const hasAutosaveFn = useWorkspace((s) => s.hasAutosave)

  const favoriteIds = usePreferences((s) => s.favoriteTools)
  const toggleFavorite = usePreferences((s) => s.toggleFavorite)
  const pushRecentTool = usePreferences((s) => s.pushRecentTool)

  const [recentFiles, setRecentFiles] = React.useState<LibraryFile[]>([])
  const [projects, setProjects] = React.useState<StoredProject[]>([])
  const [canRestore, setCanRestore] = React.useState(false)
  const [activeFilter, setActiveFilter] = React.useState<FilterTab>('all')
  const [activityTab, setActivityTab] = React.useState<'recent' | 'projects'>('recent')
  const [dragging, setDragging] = React.useState(false)
  const uploadInputRef = React.useRef<HTMLInputElement>(null)

  const refresh = React.useCallback(async () => {
    const [files, db, auto] = await Promise.all([listLibraryFiles(1000), getDB(), hasAutosaveFn()])
    setRecentFiles(files)
    const projs = await db.getAllFromIndex('projects', 'byUpdated')
    setProjects(projs.reverse())
    setCanRestore(auto)
  }, [hasAutosaveFn])

  React.useEffect(() => {
    refresh().catch(() => {})
  }, [refresh])

  const handleUpload = async (files: File[]) => {
    if (files.length === 0) return
    try {
      const prepared = await Promise.all(files.map((f) => ensurePdfFile(f)))
      await openFile(prepared[0].file)
      for (let i = 1; i < prepared.length; i++) {
        await appendFile(prepared[i].file)
      }
      const convertedCount = prepared.filter((p) => p.converted).length
      if (prepared.length > 1) {
        toast.success(
          convertedCount > 0
            ? `Converted & opened ${prepared.length} files in Workspace`
            : `Opened ${prepared.length} PDFs in Workspace`,
        )
      } else if (prepared[0].converted) {
        toast.success(`Converted ${files[0].name} to PDF & opened in Workspace`)
      } else {
        toast.success(`Opened ${files[0].name}`)
      }
      navigate('/workspace')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open file')
    }
  }

  const openRecent = async (id: string) => {
    try {
      const found = await getLibraryFile(id)
      if (!found) {
        toast.error('File not found in local storage.')
        refresh()
        return
      }
      await openFile(found.file, { existingSourceId: id })
      navigate('/workspace')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to open file')
    }
  }

  const removeRecent = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    await deleteLibraryFile(id)
    setRecentFiles((prev) => prev.filter((f) => f.id !== id))
    toast.success('Removed from local storage')
  }

  const filteredTools = React.useMemo(() => {
    switch (activeFilter) {
      case 'pinned':
        return DASHBOARD_TOOLS.filter((t) => favoriteIds.includes(t.id))
      case 'edit':
        return DASHBOARD_TOOLS.filter((t) => t.category === 'edit')
      case 'organize':
        return DASHBOARD_TOOLS.filter((t) => t.category === 'organize' || t.category === 'optimize')
      case 'convert':
        return DASHBOARD_TOOLS.filter((t) => t.category === 'convert' || t.category === 'scan')
      case 'ai':
        return DASHBOARD_TOOLS.filter((t) => t.category === 'ai')
      case 'security':
        return DASHBOARD_TOOLS.filter((t) => t.category === 'security')
      default:
        return DASHBOARD_TOOLS
    }
  }, [activeFilter, favoriteIds])

  const segBtn = (active: boolean) =>
    cn(
      'inline-flex h-8 items-center gap-1.5 rounded-[9px] px-3 text-[13px] font-medium whitespace-nowrap transition-[color,background-color,box-shadow] duration-150',
      active
        ? 'bg-card text-foreground shadow-sm ring-1 ring-border/50'
        : 'text-muted-foreground hover:text-foreground',
    )

  return (
    <div className="mx-auto w-full max-w-[1320px] space-y-10 px-4 py-8 md:px-8 lg:py-10">
      {/* Page header */}
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div className="space-y-3">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-card px-2.5 py-1 text-[12px] font-medium text-muted-foreground shadow-xs">
            <ShieldCheck className="size-3.5 text-primary" />
            Private by design — files never leave this device
          </span>
          <div className="space-y-1.5">
            <h1 className="text-[28px] leading-tight font-semibold text-foreground md:text-[32px]">
              What are you working on today?
            </h1>
            <p className="max-w-xl text-[15px] leading-relaxed text-muted-foreground">
              Open a document to start editing, or pick a tool below. Everything is processed locally in your
              browser.
            </p>
          </div>
        </div>
        {canRestore && (
          <Button
            variant="outline"
            onClick={async () => {
              const ok = await restoreAutosave()
              if (ok) navigate('/workspace')
              else toast.error('Could not restore previous session')
            }}
          >
            <History className="size-4" />
            Resume last workspace
          </Button>
        )}
      </header>

      {/* Upload panel */}
      <div className="rounded-2xl border border-border/70 bg-card p-2 shadow-sm">
        <div
          role="button"
          tabIndex={0}
          aria-label="Drop or browse files to open in Workspace"
          onClick={() => uploadInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              uploadInputRef.current?.click()
            }
          }}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            const files = Array.from(e.dataTransfer.files)
            if (files.length) handleUpload(files)
          }}
          className={cn(
            'group flex cursor-pointer flex-col items-center gap-6 rounded-xl border border-dashed px-6 py-10 text-center transition-[border-color,background-color] duration-200 md:flex-row md:px-10 md:text-left',
            dragging
              ? 'border-primary bg-primary/[0.05]'
              : 'border-input bg-background/60 hover:border-primary/40 hover:bg-primary/[0.02]',
          )}
        >
          <input
            ref={uploadInputRef}
            type="file"
            multiple
            accept={ACCEPTED_UNIVERSAL_FILES}
            className="sr-only"
            onChange={(e) => {
              const list = e.target.files ? Array.from(e.target.files) : []
              if (list.length) handleUpload(list)
              e.target.value = ''
            }}
          />

          <div
            className={cn(
              'flex size-14 shrink-0 items-center justify-center rounded-2xl bg-card text-primary shadow-md ring-1 ring-border/60 transition-transform duration-300 ease-out-soft',
              dragging ? '-translate-y-1 scale-105' : 'group-hover:-translate-y-0.5',
            )}
          >
            <Upload className="size-6" />
          </div>

          <div className="min-w-0 flex-1 space-y-3">
            <div className="space-y-1">
              <p className="text-[17px] font-semibold tracking-tight text-foreground">
                {dragging ? 'Release to open your files' : 'Drop files here to open in Workspace'}
              </p>
              <p className="text-sm text-muted-foreground">
                Multiple files are merged into one document. Non-PDF files are converted automatically.
              </p>
            </div>
            <ul
              className="flex flex-wrap justify-center gap-1.5 md:justify-start"
              aria-label="Supported formats"
            >
              {FORMATS.map((f) => (
                <li
                  key={f}
                  className="rounded-md border border-border/70 bg-card px-2 py-0.5 text-[11.5px] font-medium text-muted-foreground"
                >
                  {f}
                </li>
              ))}
            </ul>
          </div>

          <Button
            size="lg"
            className="shrink-0"
            onClick={(e) => {
              e.stopPropagation()
              uploadInputRef.current?.click()
            }}
          >
            Browse Files
          </Button>
        </div>
      </div>

      {/* Tools */}
      <section className="space-y-5" aria-labelledby="tools-heading">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <h2 id="tools-heading" className="text-lg font-semibold text-foreground">
              Tools
            </h2>
            <p className="text-sm text-muted-foreground">
              {filteredTools.length} {filteredTools.length === 1 ? 'tool' : 'tools'} · pin the ones you use
              most
            </p>
          </div>
          <div
            role="tablist"
            aria-label="Filter tools by category"
            className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl bg-secondary p-1 scrollbar-thin"
          >
            {FILTER_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeFilter === tab.id}
                onClick={() => setActiveFilter(tab.id)}
                className={segBtn(activeFilter === tab.id)}
              >
                {tab.label}
              </button>
            ))}
            {favoriteIds.length > 0 && (
              <button
                type="button"
                role="tab"
                aria-selected={activeFilter === 'pinned'}
                onClick={() => setActiveFilter('pinned')}
                className={segBtn(activeFilter === 'pinned')}
              >
                <Star className="size-3.5 fill-warning text-warning" /> Pinned
                <span className="text-muted-foreground tabular-nums">{favoriteIds.length}</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredTools.map((tool) => {
            const Icon = tool.icon
            const isFav = favoriteIds.includes(tool.id)
            return (
              <div
                key={tool.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  pushRecentTool(tool.id)
                  navigate(tool.route)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    pushRecentTool(tool.id)
                    navigate(tool.route)
                  }
                }}
                className="group relative flex cursor-pointer flex-col gap-5 rounded-xl border border-border/70 bg-card p-5 shadow-xs transition-[transform,box-shadow,border-color] duration-200 ease-out-soft hover:-translate-y-0.5 hover:border-border hover:shadow-md"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-secondary text-foreground/70 ring-1 ring-border/60 transition-colors duration-200 group-hover:bg-primary/10 group-hover:text-primary group-hover:ring-primary/15">
                    <Icon className="size-[18px]" />
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={isFav ? `Unpin ${tool.name}` : `Pin ${tool.name}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        toggleFavorite(tool.id)
                      }}
                      className={cn(
                        'rounded-md p-1.5 transition-[opacity,background-color] hover:bg-secondary focus-visible:opacity-100',
                        isFav ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
                      )}
                    >
                      <Star
                        className={cn(
                          'size-3.5',
                          isFav ? 'fill-warning text-warning' : 'text-muted-foreground',
                        )}
                      />
                    </button>
                    <ArrowUpRight className="size-4 text-muted-foreground/40 transition-[transform,color] duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[14.5px] font-semibold tracking-tight text-foreground">{tool.name}</p>
                  <p className="line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">
                    {tool.description}
                  </p>
                </div>

                <span className="mt-auto text-[11px] font-semibold tracking-[0.06em] text-muted-foreground/70 uppercase">
                  {CATEGORY_LABEL[tool.category]}
                </span>
              </div>
            )
          })}
        </div>

        {filteredTools.length === 0 && (
          <div className="rounded-xl border border-dashed border-input px-6 py-12 text-center text-sm text-muted-foreground">
            No tools in this category yet.
          </div>
        )}
      </section>

      {/* Recent activity */}
      <section
        className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-sm"
        aria-label="Recent activity"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-5 py-4">
          <div
            role="tablist"
            aria-label="Activity"
            className="flex items-center gap-0.5 rounded-xl bg-secondary p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activityTab === 'recent'}
              onClick={() => setActivityTab('recent')}
              className={segBtn(activityTab === 'recent')}
            >
              <Clock className="size-3.5" />
              Recent Documents
              {recentFiles.length > 0 && (
                <span className="text-muted-foreground tabular-nums">{recentFiles.length}</span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activityTab === 'projects'}
              onClick={() => setActivityTab('projects')}
              className={segBtn(activityTab === 'projects')}
            >
              <FolderOpen className="size-3.5" />
              Saved Projects
              {projects.length > 0 && (
                <span className="text-muted-foreground tabular-nums">{projects.length}</span>
              )}
            </button>
          </div>

          {activityTab === 'recent' && recentFiles.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => navigate('/tools?tab=recent')}>
              Manage all
              <ArrowUpRight className="size-3.5" />
            </Button>
          )}
        </div>

        <div className="p-2">
          {activityTab === 'recent' ? (
            recentFiles.length === 0 ? (
              <EmptyState
                icon={FileText}
                title="No recent documents"
                text="Files you open are stored privately in your browser and appear here."
              />
            ) : (
              <Paginated
                items={recentFiles}
                pageSize={5}
                pageSizeOptions={[5, 10, 20]}
                storageKey="dashboard-recent"
                itemLabel="documents"
                className="px-2 pb-2"
              >
                {(pageFiles) => (
                  <ul>
                    {pageFiles.map((f) => (
                      <li
                        key={f.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => openRecent(f.id)}
                        onKeyDown={(e) => e.key === 'Enter' && openRecent(f.id)}
                        className="group flex cursor-pointer items-center gap-4 rounded-[10px] px-3 py-3 transition-colors hover:bg-secondary/60"
                      >
                        <div className="flex h-10 w-8 shrink-0 items-center justify-center rounded-md border border-border/70 bg-background text-primary shadow-xs">
                          <FileText className="size-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-foreground">{f.name}</p>
                          <p className="mt-0.5 text-[12.5px] text-muted-foreground tabular-nums">
                            {formatBytes(f.size)}
                            {f.pageCount ? ` · ${f.pageCount} pages` : ''}
                          </p>
                        </div>
                        <span className="hidden shrink-0 text-[12.5px] text-muted-foreground sm:inline">
                          {formatRelativeTime(f.lastOpenedAt)}
                        </span>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Remove ${f.name}`}
                          className="opacity-0 group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100"
                          onClick={(e) => removeRecent(f.id, e)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </Paginated>
            )
          ) : projects.length === 0 ? (
            <EmptyState
              icon={Layers}
              title="No saved projects"
              text="Save a snapshot from the PDF Workspace to pick up your annotations anytime."
            />
          ) : (
            <Paginated
              items={projects}
              pageSize={5}
              pageSizeOptions={[5, 10, 20]}
              storageKey="dashboard-projects"
              itemLabel="projects"
              className="px-2 pb-2"
            >
              {(pageProjects) => (
                <ul>
                  {pageProjects.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await loadSavedProject(p.id)
                            navigate('/workspace')
                          } catch (e) {
                            toast.error(e instanceof Error ? e.message : 'Failed to load project')
                          }
                        }}
                        className="flex w-full items-center gap-4 rounded-[10px] px-3 py-3 text-left transition-colors hover:bg-secondary/60"
                      >
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-secondary text-foreground/70 ring-1 ring-border/60">
                          <FolderOpen className="size-4" />
                        </div>
                        <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
                        <span className="shrink-0 text-[12.5px] text-muted-foreground tabular-nums">
                          {p.pageCount} pages
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Paginated>
          )}
        </div>
      </section>
    </div>
  )
}

function EmptyState({
  icon: Icon,
  title,
  text,
}: {
  icon: React.ComponentType<{ className?: string }>
  title: string
  text: string
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <div className="flex size-11 items-center justify-center rounded-xl bg-secondary text-muted-foreground ring-1 ring-border/60">
        <Icon className="size-5" />
      </div>
      <div className="space-y-1">
        <p className="text-sm font-medium text-foreground">{title}</p>
        <p className="max-w-sm text-[13px] leading-relaxed text-muted-foreground">{text}</p>
      </div>
    </div>
  )
}
