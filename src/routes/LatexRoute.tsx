import * as React from 'react'
import { useNavigate } from 'react-router'
import {
  FolderTree,
  Search,
  MessageSquare,
  BookOpen,
  GitBranch,
  Sparkles,
  Settings,
  History,
  LayoutPanelLeft,
  Users,
  Undo2,
  Redo2,
  Bold,
  Italic,
  Code,
  Table2,
  Omega,
  Link2,
  Image as ImageIcon,
  Hash,
  Quote,
  List,
  ListOrdered,
  ArrowRight,
  ArrowLeft,
  Maximize2,
  Minimize2,
  X,
  ChevronDown,
  Plus,
  Download,
  FileArchive,
  Eye,
  PenLine,
  Radio,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { LatexCodeEditor, type LatexEditorHandle } from '@/components/latex/LatexCodeEditor'
import { LatexVisualEditor } from '@/components/latex/LatexVisualEditor'
import { LatexPdfPreview } from '@/components/latex/LatexPdfPreview'
import { LatexSidebarPanels, type RailTab } from '@/components/latex/LatexSidebarPanels'
import {
  ShareCollabModal,
  SymbolPickerModal,
  TableBuilderModal,
  TemplateGalleryModal,
  VersionHistoryModal,
} from '@/components/latex/LatexModals'
import {
  computeLatexStats,
  extractLatexLabels,
  lintLatexSource,
  parseBibEntries,
  parseLatexOutline,
} from '@/lib/latex/ast'
import { compileLatexProject } from '@/lib/latex/compiler'
import { runLatexErrorAssist } from '@/lib/latex/ai'
import {
  createFolderNode,
  createProjectFromTemplate,
  createProjectSnapshot,
  createTextFile,
  deleteLatexProject,
  deleteProjectComment,
  deleteProjectFile,
  ensureStarterProject,
  exportProjectZip,
  importUploadedFiles,
  labelProjectSnapshot,
  listAuditEvents,
  listLatexProjects,
  listProjectComments,
  listProjectFiles,
  listProjectSnapshots,
  listTrackedChanges,
  logAuditEvent,
  saveLatexProject,
  saveProjectComment,
  saveProjectFile,
  saveTrackedChange,
} from '@/lib/latex/storage'
import type { LatexTemplateSpec } from '@/lib/latex/templates'
import { usePreferences } from '@/stores/preferences'
import { useWorkspace } from '@/stores/workspace'
import { downloadBlob } from '@/lib/utils/download'
import { uid } from '@/lib/utils/id'
import { cn } from '@/lib/utils/cn'
import type {
  LatexAuditEvent,
  LatexCollaborator,
  LatexCommentThread,
  LatexCompileResult,
  LatexDiagnostic,
  LatexEditorMode,
  LatexFileNode,
  LatexLayoutMode,
  LatexProject,
  LatexRole,
  LatexSnapshot,
  LatexSyncBlock,
  LatexTrackedChange,
} from '@/types/latex'

export default function LatexRoute() {
  const navigate = useNavigate()
  const themePref = usePreferences((s) => s.theme)
  const openInPdfWorkspace = useWorkspace((s) => s.openFile)

  const [isDark, setIsDark] = React.useState(() => document.documentElement.classList.contains('dark'))
  React.useEffect(() => {
    const update = () => setIsDark(document.documentElement.classList.contains('dark'))
    update()
    const obs = new MutationObserver(update)
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => obs.disconnect()
  }, [themePref])

  /* Core Project & VFS State */
  const [projects, setProjects] = React.useState<LatexProject[]>([])
  const [project, setProject] = React.useState<LatexProject | null>(null)
  const [files, setFiles] = React.useState<LatexFileNode[]>([])
  const [openTabs, setOpenTabs] = React.useState<string[]>([])
  const [activeFilePath, setActiveFilePath] = React.useState<string>('main.tex')

  /* Layout & Mode State */
  const [railTab, setRailTab] = React.useState<RailTab>('files')
  const [sidebarOpen, setSidebarOpen] = React.useState(true)
  const [layoutMode, setLayoutMode] = React.useState<LatexLayoutMode>('split')
  const [editorMode, setEditorMode] = React.useState<LatexEditorMode>('code')
  const [reviewingMode, setReviewingMode] = React.useState(false)
  const [fullscreen, setFullscreen] = React.useState(false)
  const [splitRatio, setSplitRatio] = React.useState(52)
  const [cursorLine, setCursorLine] = React.useState(1)

  /* Compilation & SyncTeX State */
  const [compiling, setCompiling] = React.useState(false)
  const [compileResult, setCompileResult] = React.useState<LatexCompileResult | null>(null)
  const [highlightSync, setHighlightSync] = React.useState<LatexSyncBlock | null>(null)

  /* Paid / Enterprise State */
  const [snapshots, setSnapshots] = React.useState<LatexSnapshot[]>([])
  const [comments, setComments] = React.useState<LatexCommentThread[]>([])
  const [trackedChanges, setTrackedChanges] = React.useState<LatexTrackedChange[]>([])
  const [auditEvents, setAuditEvents] = React.useState<LatexAuditEvent[]>([])
  const [collabRoomId, setCollabRoomId] = React.useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search)
    return params.get('room')
  })
  const [collaborators, setCollaborators] = React.useState<LatexCollaborator[]>([
    { id: 'me', name: 'You', email: 'local@paperflow.ai', role: 'owner', color: '#5e6ad2', online: true },
  ])
  const [aiErrorPrompt, setAiErrorPrompt] = React.useState<string | null>(null)

  /* Modals */
  const [templatesOpen, setTemplatesOpen] = React.useState(false)
  const [symbolsOpen, setSymbolsOpen] = React.useState(false)
  const [tableOpen, setTableOpen] = React.useState(false)
  const [historyOpen, setHistoryOpen] = React.useState(false)
  const [shareOpen, setShareOpen] = React.useState(false)

  const editorRef = React.useRef<LatexEditorHandle | null>(null)
  const splitContainerRef = React.useRef<HTMLDivElement | null>(null)
  const autoCompileTimerRef = React.useRef<number | null>(null)
  const saveFileTimerRef = React.useRef<number | null>(null)

  /* Load initial starter project from IndexedDB */
  const loadProjectData = React.useCallback(async (proj: LatexProject) => {
    setProject(proj)
    const [pFiles, pSnaps, pComments, pChanges, pAudit] = await Promise.all([
      listProjectFiles(proj.id),
      listProjectSnapshots(proj.id),
      listProjectComments(proj.id),
      listTrackedChanges(proj.id),
      listAuditEvents(proj.id),
    ])
    setFiles(pFiles)
    setSnapshots(pSnaps)
    setComments(pComments)
    setTrackedChanges(pChanges)
    setAuditEvents(pAudit)

    const initialFile =
      pFiles.find((f) => !f.isFolder && f.path === proj.settings.mainFile)?.path ??
      pFiles.find((f) => !f.isFolder)?.path ??
      'main.tex'
    setActiveFilePath(initialFile)
    setOpenTabs([initialFile])

    // Initial compile
    setCompiling(true)
    try {
      const res = await compileLatexProject(proj, pFiles)
      setCompileResult(res)
    } finally {
      setCompiling(false)
    }
  }, [])

  React.useEffect(() => {
    let mounted = true
    ensureStarterProject().then((list) => {
      if (!mounted) return
      setProjects(list)
      if (list[0]) void loadProjectData(list[0])
    })
    return () => {
      mounted = false
    }
  }, [loadProjectData])

  /* Derived AST Intelligence */
  const activeFile = React.useMemo(
    () => files.find((f) => !f.isFolder && f.path === activeFilePath) ?? null,
    [files, activeFilePath],
  )
  const activeContent = activeFile?.content ?? ''

  const outline = React.useMemo(
    () => (activeFile?.kind === 'tex' && activeContent ? parseLatexOutline(activeContent, activeFile.path) : []),
    [activeFile?.kind, activeFile?.path, activeContent],
  )
  const allLabels = React.useMemo(() => extractLatexLabels(files), [files])
  const bibEntries = React.useMemo(() => parseBibEntries(files), [files])
  const imagePaths = React.useMemo(() => files.filter((f) => f.kind === 'image').map((f) => f.path), [files])
  const stats = React.useMemo(() => computeLatexStats(activeContent), [activeContent])

  const liveDiagnostics = React.useMemo(() => {
    const knownLabels = new Set(allLabels.map((l) => l.label))
    const knownCites = new Set(bibEntries.map((b) => b.key))
    const staticDiags =
      activeFile?.kind === 'tex' && activeContent
        ? lintLatexSource(activeContent, activeFile.path, knownLabels, knownCites)
        : []
    const merged = new Map<string, LatexDiagnostic>()
    for (const d of compileResult?.diagnostics ?? []) merged.set(`${d.filePath}:${d.line}:${d.message}`, d)
    for (const d of staticDiags) merged.set(`${d.filePath}:${d.line}:${d.message}`, d)
    return Array.from(merged.values())
  }, [activeFile?.kind, activeFile?.path, activeContent, allLabels, bibEntries, compileResult?.diagnostics])

  /* Compilation Handler */
  const runCompile = React.useCallback(
    async (targetProject?: LatexProject, targetFiles?: LatexFileNode[], opts?: { clean?: boolean }) => {
      const p = targetProject ?? project
      const fls = targetFiles ?? files
      if (!p) return
      setCompiling(true)
      try {
        const res = await compileLatexProject(p, fls)
        setCompileResult(res)
        if (opts?.clean) toast.success(`Clean compile finished in ${res.durationMs} ms`)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Compilation failed')
      } finally {
        setCompiling(false)
      }
    },
    [project, files],
  )

  /* File Content Update + Auto-save + Track Changes + Debounced Auto-Compile */
  const handleContentChange = React.useCallback(
    (
      nextValue: string,
      meta?: { inserted: string; deleted: string; line: number; from: number; to: number },
    ) => {
      if (!project || !activeFile) return

      const updatedFile: LatexFileNode = {
        ...activeFile,
        content: nextValue,
        size: new Blob([nextValue]).size,
        updatedAt: Date.now(),
      }

      const nextFiles = files.map((f) => (f.id === activeFile.id ? updatedFile : f))
      setFiles(nextFiles)

      // Record Track Change if Reviewing Mode is active
      if (reviewingMode && meta && (meta.inserted.trim() || meta.deleted.trim())) {
        const change: LatexTrackedChange = {
          id: uid('chg'),
          projectId: project.id,
          filePath: activeFile.path,
          type: meta.inserted ? 'insert' : 'delete',
          line: meta.line,
          from: meta.from,
          to: meta.to,
          text: (meta.inserted || meta.deleted).slice(0, 120),
          author: 'You',
          color: '#10b981',
          createdAt: Date.now(),
          status: 'pending',
        }
        setTrackedChanges((prev) => [change, ...prev.slice(0, 99)])
        void saveTrackedChange(change)
      }

      // Debounced IndexedDB persist
      if (saveFileTimerRef.current) window.clearTimeout(saveFileTimerRef.current)
      saveFileTimerRef.current = window.setTimeout(() => {
        void saveProjectFile(updatedFile)
      }, 350)

      // Debounced Auto-Compile
      if (project.settings.autoCompile) {
        if (autoCompileTimerRef.current) window.clearTimeout(autoCompileTimerRef.current)
        autoCompileTimerRef.current = window.setTimeout(() => {
          void runCompile(project, nextFiles)
        }, 700)
      }
    },
    [project, activeFile, files, reviewingMode, runCompile],
  )

  /* SyncTeX Handlers */
  const handleForwardSync = () => {
    const syncMap = compileResult?.syncMap ?? []
    if (syncMap.length === 0) {
      toast.info('Compile the document first to enable SyncTeX.')
      return
    }
    const line = editorRef.current?.getCurrentLine() ?? cursorLine
    const sameFile = syncMap.filter((b) => b.filePath === activeFilePath)
    const pool = sameFile.length > 0 ? sameFile : syncMap
    let best = pool[0]
    let bestDist = Infinity
    for (const blk of pool) {
      const dist = line >= blk.startLine && line <= blk.endLine ? 0 : Math.min(Math.abs(line - blk.startLine), Math.abs(line - blk.endLine))
      if (dist < bestDist) {
        bestDist = dist
        best = blk
      }
    }
    setHighlightSync({ ...best })
    setTimeout(() => setHighlightSync(null), 2200)
  }

  const handleInverseSync = (pageNum: number, yRatio: number) => {
    const syncMap = compileResult?.syncMap ?? []
    const onPage = syncMap.filter((b) => b.page === pageNum)
    if (onPage.length === 0) return
    let best = onPage[0]
    let bestDist = Infinity
    for (const blk of onPage) {
      const dist = Math.abs(blk.yRatio - yRatio)
      if (dist < bestDist) {
        bestDist = dist
        best = blk
      }
    }
    handleJumpToLine(best.filePath, best.startLine)
    toast.success(`Synced to ${best.filePath}:${best.startLine}`)
  }

  /* File Operations */
  const handleSelectFile = (path: string) => {
    setActiveFilePath(path)
    setOpenTabs((prev) => (prev.includes(path) ? prev : [...prev, path]))
  }

  const handleJumpToLine = (filePath: string, line: number) => {
    if (filePath !== activeFilePath) {
      handleSelectFile(filePath)
      setTimeout(() => editorRef.current?.jumpToLine(line), 80)
    } else {
      editorRef.current?.jumpToLine(line)
    }
  }

  const handleCreateFile = async (path: string) => {
    if (!project) return
    if (files.some((f) => f.path === path)) {
      toast.error(`"${path}" already exists`)
      return
    }
    const node = await createTextFile(project.id, path, path.endsWith('.tex') ? `% ${path}\n` : '')
    const next = [...files, node].sort((a, b) => a.path.localeCompare(b.path))
    setFiles(next)
    handleSelectFile(node.path)
    toast.success(`Created ${node.path}`)
  }

  const handleCreateFolder = async (path: string) => {
    if (!project) return
    const node = await createFolderNode(project.id, path)
    setFiles((prev) => [...prev, node].sort((a, b) => a.path.localeCompare(b.path)))
    toast.success(`Created folder ${node.path}`)
  }

  const handleDeleteFile = async (file: LatexFileNode) => {
    if (!project) return
    await deleteProjectFile(file.id)
    const next = files.filter((f) => f.id !== file.id)
    setFiles(next)
    setOpenTabs((prev) => prev.filter((p) => p !== file.path))
    if (activeFilePath === file.path) {
      setActiveFilePath(next.find((f) => !f.isFolder)?.path ?? project.settings.mainFile)
    }
    toast.success(`Deleted ${file.path}`)
  }

  const handleUploadFiles = async (uploaded: File[]) => {
    if (!project) return
    const created = await importUploadedFiles(project.id, uploaded)
    const refreshed = await listProjectFiles(project.id)
    setFiles(refreshed)
    toast.success(`Imported ${created.length} file(s)`)
  }

  const handleAppendBibtex = async (bibText: string) => {
    if (!project) return
    const existingBib = files.find((f) => !f.isFolder && f.kind === 'bib')
    if (!existingBib) {
      await createTextFile(project.id, 'references.bib', bibText + '\n')
    } else {
      await saveProjectFile({
        ...existingBib,
        content: `${(existingBib.content || '').trim()}\n\n${bibText.trim()}\n`,
        updatedAt: Date.now(),
      })
    }
    const refreshed = await listProjectFiles(project.id)
    setFiles(refreshed)
    void runCompile(project, refreshed)
  }

  const handleCreateFromTemplate = async (tpl: LatexTemplateSpec, customName: string) => {
    const { project: created } = await createProjectFromTemplate(tpl, customName)
    const all = await listLatexProjects()
    setProjects(all)
    await loadProjectData(created)
    toast.success(`Created "${created.name}"`)
  }

  const handleUpdateProject = async (patch: Partial<LatexProject>) => {
    if (!project) return
    const updated: LatexProject = { ...project, ...patch, updatedAt: Date.now() }
    setProject(updated)
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
    await saveLatexProject(updated)
  }

  /* AI Error Assist */
  const handleAskAiFix = async (diag: LatexDiagnostic) => {
    if (!project) return
    setRailTab('ai')
    setSidebarOpen(true)
    const targetFile = files.find((f) => f.path === diag.filePath)
    const suggestion = await runLatexErrorAssist(diag, targetFile?.content || activeContent, project.settings)
    const formatted = `Error Assist (${diag.filePath}:${diag.line}):\n${suggestion.explanation}${
      suggestion.suggestedCode ? `\n\nSuggested fix:\n${suggestion.suggestedCode}` : ''
    }`
    setAiErrorPrompt(formatted)
  }

  /* Open Compiled PDF directly in PaperFlow PDF Workspace */
  const handleOpenInWorkspace = async () => {
    if (!compileResult?.pdfBlob || !project) return
    const pdfFile = new File([compileResult.pdfBlob], `${project.name.replace(/\s+/g, '_')}.pdf`, {
      type: 'application/pdf',
    })
    await openInPdfWorkspace(pdfFile)
    navigate('/workspace')
  }

  /* Resizable Split Drag */
  const startSplitResize = (e: React.MouseEvent) => {
    e.preventDefault()
    const container = splitContainerRef.current
    if (!container) return
    const onMove = (ev: MouseEvent) => {
      const rect = container.getBoundingClientRect()
      const pct = ((ev.clientX - rect.left) / rect.width) * 100
      setSplitRatio(Math.min(76, Math.max(24, pct)))
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  if (!project) {
    return (
      <div className="flex h-[calc(100vh-3.5rem)] items-center justify-center text-sm text-muted-foreground">
        Loading Enterprise LaTeX Studio…
      </div>
    )
  }

  const pendingReviewCount =
    trackedChanges.filter((c) => c.status === 'pending').length + comments.filter((c) => !c.resolved).length

  return (
    <div
      className={cn(
        'flex flex-col overflow-hidden bg-background text-foreground',
        fullscreen ? 'fixed inset-0 z-50 h-screen w-screen' : 'h-[calc(100vh-3.5rem)] w-full',
      )}
    >
      {/* ═══════════════════════ 1. OVERLEAF TOP APPLICATION BAR ═══════════════════════ */}
      <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border bg-sidebar px-2.5 text-xs">
        {/* Left: Menu Bar (File, Edit, Insert, View, Format, Help) */}
        <div className="flex items-center gap-0.5">
          {/* File Menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs font-medium">
                File
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              <DropdownMenuItem onClick={() => setTemplatesOpen(true)}>
                <Plus className="mr-2 h-3.5 w-3.5" /> New Project from Template…
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={async () => {
                  const snap = await createProjectSnapshot(project.id, files, 'Manual checkpoint', undefined)
                  setSnapshots((prev) => [snap, ...prev])
                  toast.success('Version snapshot saved')
                }}
              >
                <History className="mr-2 h-3.5 w-3.5" /> Save Version Snapshot
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={async () => {
                  const zip = await exportProjectZip(project, files)
                  downloadBlob(zip, `${project.name.replace(/\s+/g, '_')}.zip`)
                  const ev = await logAuditEvent(project.id, 'You', 'project.export_zip', 'Downloaded source ZIP')
                  setAuditEvents((prev) => [ev, ...prev])
                }}
              >
                <FileArchive className="mr-2 h-3.5 w-3.5" /> Download Source (.zip)
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!compileResult?.pdfBlob}
                onClick={() => compileResult?.pdfBlob && downloadBlob(compileResult.pdfBlob, `${project.name}.pdf`)}
              >
                <Download className="mr-2 h-3.5 w-3.5" /> Download Compiled PDF
              </DropdownMenuItem>
              {projects.length > 1 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive"
                    onClick={async () => {
                      if (!window.confirm(`Delete project "${project.name}"?`)) return
                      await deleteLatexProject(project.id)
                      const remaining = await listLatexProjects()
                      setProjects(remaining)
                      if (remaining[0]) await loadProjectData(remaining[0])
                    }}
                  >
                    Delete Current Project
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Edit Menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs font-medium">
                Edit
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={() => editorRef.current?.undo()}>Undo (Ctrl+Z)</DropdownMenuItem>
              <DropdownMenuItem onClick={() => editorRef.current?.redo()}>Redo (Ctrl+Y)</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => editorRef.current?.openSearch()}>Find & Replace (Ctrl+F)</DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  setRailTab('search')
                  setSidebarOpen(true)
                }}
              >
                Search Across Project
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Insert Menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs font-medium">
                Insert
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={() => editorRef.current?.insertText('\n\\section{New Section}\n')}>
                Section Heading
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => editorRef.current?.insertText('\n\\begin{equation}\n  E = mc^2\n\\end{equation}\n')}
              >
                Numbered Equation
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setSymbolsOpen(true)}>Math Symbol (Ω)…</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTableOpen(true)}>Table Builder…</DropdownMenuItem>
              <DropdownMenuItem
                onClick={() =>
                  editorRef.current?.insertText(
                    '\n\\begin{figure}[h]\n\\centering\n\\includegraphics[width=0.8\\linewidth]{image.png}\n\\caption{Caption}\n\\label{fig:sample}\n\\end{figure}\n',
                  )
                }
              >
                Figure Environment
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* View Menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost" className="hidden h-7 px-2 text-xs font-medium sm:inline-flex">
                View
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={() => setLayoutMode('split')}>Editor & PDF (Split)</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setLayoutMode('editor')}>Editor Only</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setLayoutMode('pdf')}>PDF Only</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setSidebarOpen((v) => !v)}>Toggle Sidebar</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setFullscreen((v) => !v)}>Toggle Fullscreen</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Format Menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost" className="hidden h-7 px-2 text-xs font-medium md:inline-flex">
                Format
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={() => editorRef.current?.wrapSelection('\\textbf{', '}', 'bold')}>
                Bold (\textbf)
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => editorRef.current?.wrapSelection('\\textit{', '}', 'italic')}>
                Italic (\textit)
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => editorRef.current?.wrapSelection('\\texttt{', '}', 'code')}>
                Monospace (\texttt)
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => editorRef.current?.wrapSelection('$', '$', 'x^2')}>
                Inline Math ($...$)
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Center: Project Switcher */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex max-w-[240px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold text-foreground hover:bg-sidebar-accent"
            >
              <span className="truncate">{project.name}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="center" className="w-64">
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Your LaTeX Projects ({projects.length})
            </div>
            {projects.map((p) => (
              <DropdownMenuItem key={p.id} onClick={() => void loadProjectData(p)}>
                <span className={cn('truncate', p.id === project.id && 'font-semibold text-primary')}>{p.name}</span>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                const nextName = window.prompt('Rename project:', project.name)
                if (nextName?.trim()) void handleUpdateProject({ name: nextName.trim() })
              }}
            >
              Rename Project…
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setTemplatesOpen(true)}>
              <Plus className="mr-1.5 h-3.5 w-3.5" /> New Project from Template…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Right: History, Layout, Share, Fullscreen */}
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" className="h-7 gap-1.5 px-2 text-xs" onClick={() => setHistoryOpen(true)}>
            <History className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">History</span>
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost" className="h-7 gap-1.5 px-2 text-xs">
                <LayoutPanelLeft className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Layout</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setLayoutMode('split')}>Split (Editor + PDF)</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setLayoutMode('editor')}>Editor Only</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setLayoutMode('pdf')}>PDF Only</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            size="sm"
            onClick={() => setShareOpen(true)}
            className="h-7 gap-1.5 bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            {collabRoomId ? <Radio className="h-3.5 w-3.5 animate-pulse" /> : <Users className="h-3.5 w-3.5" />}
            <span>Share</span>
          </Button>

          <Button
            size="sm"
            variant="ghost"
            className="h-7 w-7 p-0"
            title={fullscreen ? 'Exit Fullscreen' : 'Fullscreen IDE'}
            onClick={() => setFullscreen((v) => !v)}
          >
            {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </header>

      {/* ═══════════════════════ 2. MAIN IDE BODY ═══════════════════════ */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Vertical Icon Rail */}
        <aside className="flex w-11 shrink-0 flex-col items-center justify-between border-r border-border bg-sidebar py-2">
          <div className="flex flex-col items-center gap-1.5">
            {(
              [
                { id: 'files', icon: FolderTree, label: 'File tree & outline' },
                { id: 'search', icon: Search, label: 'Project search' },
                { id: 'review', icon: MessageSquare, label: 'Review & track changes', badge: pendingReviewCount },
                { id: 'bib', icon: BookOpen, label: 'Bibliography, DOI & Zotero' },
                { id: 'sync', icon: GitBranch, label: 'GitHub, Git & Dropbox sync' },
                { id: 'ai', icon: Sparkles, label: 'Overleaf AI Copilot' },
              ] as const
            ).map((item) => {
              const Icon = item.icon
              const active = sidebarOpen && railTab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  onClick={() => {
                    if (railTab === item.id && sidebarOpen) setSidebarOpen(false)
                    else {
                      setRailTab(item.id)
                      setSidebarOpen(true)
                    }
                  }}
                  className={cn(
                    'relative flex h-8 w-8 items-center justify-center rounded-md transition-colors',
                    active
                      ? 'bg-emerald-600/20 text-emerald-500 ring-1 ring-emerald-500/40'
                      : 'text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-foreground',
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {'badge' in item && item.badge > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold text-primary-foreground">
                      {item.badge}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          <button
            type="button"
            title="Project & Enterprise Settings"
            onClick={() => {
              if (railTab === 'settings' && sidebarOpen) setSidebarOpen(false)
              else {
                setRailTab('settings')
                setSidebarOpen(true)
              }
            }}
            className={cn(
              'flex h-8 w-8 items-center justify-center rounded-md transition-colors',
              sidebarOpen && railTab === 'settings'
                ? 'bg-emerald-600/20 text-emerald-500 ring-1 ring-emerald-500/40'
                : 'text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-foreground',
            )}
          >
            <Settings className="h-4 w-4" />
          </button>
        </aside>

        {/* Collapsible Left Sidebar Panel */}
        {sidebarOpen && (
          <div className="w-60 shrink-0 border-r border-border bg-sidebar/70 lg:w-64">
            <LatexSidebarPanels
              activeTab={railTab}
              project={project}
              files={files}
              activeFilePath={activeFilePath}
              outline={outline}
              bibEntries={bibEntries}
              comments={comments}
              trackedChanges={trackedChanges}
              auditEvents={auditEvents}
              aiInitialErrorPrompt={aiErrorPrompt}
              onSelectFile={handleSelectFile}
              onCreateFile={handleCreateFile}
              onCreateFolder={handleCreateFolder}
              onDeleteFile={handleDeleteFile}
              onUploadFiles={handleUploadFiles}
              onJumpToLine={handleJumpToLine}
              onInsertAtCursor={(txt) => editorRef.current?.insertText(txt)}
              onAppendBibtex={handleAppendBibtex}
              onAddComment={async (body) => {
                const sel = editorRef.current?.getSelection() ?? { text: '', line: cursorLine }
                const thread: LatexCommentThread = {
                  id: uid('cmt'),
                  projectId: project.id,
                  filePath: activeFilePath,
                  line: sel.line,
                  quote: sel.text.slice(0, 80),
                  author: 'You',
                  color: '#5e6ad2',
                  body,
                  createdAt: Date.now(),
                  resolved: false,
                  replies: [],
                }
                await saveProjectComment(thread)
                setComments((prev) => [thread, ...prev])
              }}
              onReplyComment={async (threadId, body) => {
                const target = comments.find((c) => c.id === threadId)
                if (!target) return
                const updated: LatexCommentThread = {
                  ...target,
                  replies: [
                    ...target.replies,
                    { id: uid('rep'), author: 'You', color: '#5e6ad2', body, createdAt: Date.now() },
                  ],
                }
                await saveProjectComment(updated)
                setComments((prev) => prev.map((c) => (c.id === threadId ? updated : c)))
              }}
              onToggleResolveComment={async (thread) => {
                const updated = { ...thread, resolved: !thread.resolved }
                await saveProjectComment(updated)
                setComments((prev) => prev.map((c) => (c.id === thread.id ? updated : c)))
              }}
              onDeleteComment={async (id) => {
                await deleteProjectComment(id)
                setComments((prev) => prev.filter((c) => c.id !== id))
              }}
              onResolveTrackedChange={async (change, decision) => {
                const updated: LatexTrackedChange = { ...change, status: decision }
                await saveTrackedChange(updated)
                setTrackedChanges((prev) => prev.map((c) => (c.id === change.id ? updated : c)))
                toast.success(decision === 'accepted' ? 'Change accepted' : 'Change rejected')
              }}
              onUpdateProject={handleUpdateProject}
              onGitHubPulled={async (pulled) => {
                for (const item of pulled) {
                  const existing = files.find((f) => f.path === item.path)
                  if (existing) {
                    await saveProjectFile({ ...existing, content: item.content, size: item.content.length })
                  } else {
                    await createTextFile(project.id, item.path, item.content)
                  }
                }
                const refreshed = await listProjectFiles(project.id)
                setFiles(refreshed)
                void runCompile(project, refreshed)
              }}
              onGetSelectionText={() => editorRef.current?.getSelection().text || ''}
            />
          </div>
        )}

        {/* Split Editor + SyncTeX + PDF Preview Container */}
        <div ref={splitContainerRef} className="flex min-w-0 flex-1 overflow-hidden">
          {/* ─── CENTER EDITOR PANE ─── */}
          {layoutMode !== 'pdf' && (
            <section
              style={{ width: layoutMode === 'split' ? `${splitRatio}%` : '100%' }}
              className="flex min-w-0 flex-col overflow-hidden bg-background"
            >
              {/* Open File Tabs */}
              <div className="flex h-8 shrink-0 items-center gap-0.5 overflow-x-auto border-b border-border bg-sidebar/50 px-1.5">
                {openTabs.map((tabPath) => {
                  const active = tabPath === activeFilePath
                  return (
                    <div
                      key={tabPath}
                      className={cn(
                        'flex h-7 items-center gap-1.5 rounded-t-md px-2.5 text-xs transition-colors',
                        active
                          ? 'bg-background font-medium text-foreground shadow-xs ring-1 ring-border/70'
                          : 'text-muted-foreground hover:bg-muted/60',
                      )}
                    >
                      <button type="button" onClick={() => setActiveFilePath(tabPath)} className="truncate">
                        {tabPath.split('/').pop()}
                      </button>
                      {openTabs.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextTabs = openTabs.filter((t) => t !== tabPath)
                            setOpenTabs(nextTabs)
                            if (active && nextTabs[0]) setActiveFilePath(nextTabs[0])
                          }}
                          className="rounded p-0.5 hover:bg-muted"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>

              {/* Overleaf Formatting & Mode Toolbar */}
              <div className="flex h-10 shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-border bg-card px-2">
                <div className="flex items-center gap-0.5">
                  <Button size="sm" variant="ghost" className="h-7 w-7 p-0" title="Undo" onClick={() => editorRef.current?.undo()}>
                    <Undo2 className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="sm" variant="ghost" className="h-7 w-7 p-0" title="Redo" onClick={() => editorRef.current?.redo()}>
                    <Redo2 className="h-3.5 w-3.5" />
                  </Button>
                  <span className="mx-1 h-4 w-px bg-border" />
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 p-0"
                    title="Bold (\textbf)"
                    onClick={() => editorRef.current?.wrapSelection('\\textbf{', '}', 'bold')}
                  >
                    <Bold className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 p-0"
                    title="Italic (\textit)"
                    onClick={() => editorRef.current?.wrapSelection('\\textit{', '}', 'italic')}
                  >
                    <Italic className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 p-0"
                    title="Inline Math ($...$)"
                    onClick={() => editorRef.current?.wrapSelection('$', '$', 'x')}
                  >
                    <Code className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="sm" variant="ghost" className="h-7 w-7 p-0" title="Insert Table" onClick={() => setTableOpen(true)}>
                    <Table2 className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="sm" variant="ghost" className="h-7 w-7 p-0" title="Math Symbols (Ω)" onClick={() => setSymbolsOpen(true)}>
                    <Omega className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 p-0"
                    title="Insert Hyperlink"
                    onClick={() => editorRef.current?.wrapSelection('\\href{https://example.com}{', '}', 'link')}
                  >
                    <Link2 className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 p-0"
                    title="Insert Figure"
                    onClick={() =>
                      editorRef.current?.insertText(
                        '\n\\begin{figure}[h]\n\\centering\n\\includegraphics[width=0.75\\linewidth]{figure.png}\n\\caption{Figure caption}\n\\end{figure}\n',
                      )
                    }
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 p-0"
                    title="Insert Cross-Reference (\ref)"
                    onClick={() => editorRef.current?.insertText(`\\ref{${allLabels[0]?.label || 'sec:intro'}}`)}
                  >
                    <Hash className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 p-0"
                    title="Insert Citation (\cite)"
                    onClick={() => editorRef.current?.insertText(`\\cite{${bibEntries[0]?.key || 'ref2026'}}`)}
                  >
                    <Quote className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 p-0"
                    title="Bullet List"
                    onClick={() =>
                      editorRef.current?.insertText('\n\\begin{itemize}\n  \\item First item\n  \\item Second item\n\\end{itemize}\n')
                    }
                  >
                    <List className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 p-0"
                    title="Numbered List"
                    onClick={() =>
                      editorRef.current?.insertText('\n\\begin{enumerate}\n  \\item First item\n  \\item Second item\n\\end{enumerate}\n')
                    }
                  >
                    <ListOrdered className="h-3.5 w-3.5" />
                  </Button>
                </div>

                {/* Right side: Code | Visual toggle + Editing | Reviewing toggle + Search */}
                <div className="flex shrink-0 items-center gap-1.5">
                  <div className="inline-flex rounded-md border border-border bg-muted/50 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setEditorMode('code')}
                      className={cn(
                        'rounded px-2 py-0.5 font-medium transition-colors',
                        editorMode === 'code' ? 'bg-emerald-600 text-white' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      Code
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditorMode('visual')}
                      className={cn(
                        'rounded px-2 py-0.5 font-medium transition-colors',
                        editorMode === 'visual' ? 'bg-emerald-600 text-white' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      Visual
                    </button>
                  </div>

                  <Button
                    size="sm"
                    variant={reviewingMode ? 'secondary' : 'outline'}
                    className={cn('h-7 gap-1 px-2 text-[11px]', reviewingMode && 'border-amber-500/50 text-amber-600 dark:text-amber-400')}
                    title="Toggle Track Changes (Reviewing Mode)"
                    onClick={() => {
                      setReviewingMode((v) => !v)
                      toast.info(!reviewingMode ? 'Reviewing Mode ON: edits are tracked' : 'Editing Mode ON')
                    }}
                  >
                    {reviewingMode ? <Eye className="h-3 w-3" /> : <PenLine className="h-3 w-3" />}
                    <span>{reviewingMode ? 'Reviewing' : 'Editing'}</span>
                  </Button>

                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 p-0"
                    title="Find in file (Ctrl+F)"
                    onClick={() => editorRef.current?.openSearch()}
                  >
                    <Search className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              {/* Editor Surface (CodeMirror 6 OR Visual Mode OR Image Preview) */}
              <div className="min-h-0 flex-1 overflow-hidden">
                {activeFile?.kind === 'image' && activeFile.blob ? (
                  <div className="flex h-full flex-col items-center justify-center gap-3 bg-muted/20 p-6">
                    <img
                      src={URL.createObjectURL(activeFile.blob)}
                      alt={activeFile.path}
                      className="max-h-[70%] max-w-full rounded-lg border border-border object-contain shadow-sm"
                    />
                    <div className="font-mono text-xs text-muted-foreground">{activeFile.path}</div>
                  </div>
                ) : editorMode === 'visual' && activeFile?.kind === 'tex' ? (
                  <LatexVisualEditor
                    value={activeContent}
                    onChange={(next) => handleContentChange(next)}
                    onSelectLine={(line) => setCursorLine(line)}
                  />
                ) : (
                  <LatexCodeEditor
                    ref={editorRef}
                    value={activeContent}
                    filePath={activeFilePath}
                    dark={isDark}
                    fontSize={project.settings.fontSize}
                    wordWrap={project.settings.wordWrap}
                    tabSize={project.settings.tabSize}
                    labels={allLabels.map((l) => l.label)}
                    bibEntries={bibEntries}
                    imagePaths={imagePaths}
                    diagnostics={liveDiagnostics}
                    collabRoomId={collabRoomId}
                    onChange={handleContentChange}
                    onCursorLineChange={setCursorLine}
                    onSaveShortcut={() => void runCompile()}
                  />
                )}
              </div>

              {/* Editor Status Bar */}
              <div className="flex h-6 shrink-0 items-center justify-between border-t border-border bg-card px-3 text-[11px] text-muted-foreground">
                <div className="flex items-center gap-3 font-mono">
                  <span>Ln {cursorLine}</span>
                  <span>{stats.words} words</span>
                  <span className="hidden sm:inline">{stats.equations} eqs</span>
                  <span className="hidden sm:inline">{stats.citations} cites</span>
                </div>
                <div className="flex items-center gap-2">
                  {collabRoomId && <span className="font-medium text-emerald-500">● CRDT Live</span>}
                  <span>UTF-8</span>
                  <span className="uppercase">{project.settings.compiler}</span>
                </div>
              </div>
            </section>
          )}

          {/* ─── CENTER RESIZABLE DIVIDER + SYNCTEX BRIDGE (→ / ←) ─── */}
          {layoutMode === 'split' && (
            <div
              onMouseDown={startSplitResize}
              className="relative z-10 flex w-2 shrink-0 cursor-col-resize flex-col items-center justify-center bg-border/60 transition-colors hover:bg-primary/40"
            >
              <div className="flex flex-col gap-1 rounded-full border border-border bg-card p-0.5 shadow-sm">
                <button
                  type="button"
                  title="Go to PDF location (Forward SyncTeX)"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={handleForwardSync}
                  className="flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:bg-emerald-600 hover:text-white"
                >
                  <ArrowRight className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="Go to code location (Inverse SyncTeX)"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => handleInverseSync(1, 0.25)}
                  className="flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:bg-emerald-600 hover:text-white"
                >
                  <ArrowLeft className="h-3 w-3" />
                </button>
              </div>
            </div>
          )}

          {/* ─── RIGHT PDF PREVIEW & LOGS PANE ─── */}
          {layoutMode !== 'editor' && (
            <section
              style={{ width: layoutMode === 'split' ? `${100 - splitRatio}%` : '100%' }}
              className="min-w-0 flex-1 overflow-hidden"
            >
              <LatexPdfPreview
                result={compileResult}
                compiling={compiling}
                autoCompile={project.settings.autoCompile}
                draftMode={project.settings.draftMode}
                highlightSync={highlightSync}
                onRecompile={(opts) => void runCompile(project, files, opts)}
                onToggleAutoCompile={() =>
                  void handleUpdateProject({
                    settings: { ...project.settings, autoCompile: !project.settings.autoCompile },
                  })
                }
                onToggleDraftMode={() =>
                  void handleUpdateProject({
                    settings: { ...project.settings, draftMode: !project.settings.draftMode },
                  })
                }
                onJumpToDiagnostic={(d) => handleJumpToLine(d.filePath, d.line)}
                onAskAiFix={(d) => void handleAskAiFix(d)}
                onInverseSync={handleInverseSync}
                onOpenInWorkspace={() => void handleOpenInWorkspace()}
              />
            </section>
          )}
        </div>
      </div>

      {/* ═══════════════════════ 3. ENTERPRISE MODALS ═══════════════════════ */}
      <TemplateGalleryModal
        open={templatesOpen}
        onOpenChange={setTemplatesOpen}
        onCreateFromTemplate={(tpl, name) => void handleCreateFromTemplate(tpl, name)}
      />

      <SymbolPickerModal
        open={symbolsOpen}
        onOpenChange={setSymbolsOpen}
        onInsert={(tex) => editorRef.current?.insertText(tex)}
      />

      <TableBuilderModal
        open={tableOpen}
        onOpenChange={setTableOpen}
        onInsert={(tex) => editorRef.current?.insertText(`\n${tex}\n`)}
      />

      <VersionHistoryModal
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        snapshots={snapshots}
        activeFilePath={activeFilePath}
        currentContent={activeContent}
        onCreateSnapshot={async (label) => {
          const snap = await createProjectSnapshot(project.id, files, label, label)
          setSnapshots((prev) => [snap, ...prev])
          const ev = await logAuditEvent(project.id, 'You', 'history.label', `Labeled snapshot "${label}"`)
          setAuditEvents((prev) => [ev, ...prev])
          toast.success(`Saved version "${label}"`)
        }}
        onLabelSnapshot={async (snap, label) => {
          await labelProjectSnapshot(snap, label)
          setSnapshots((prev) => prev.map((s) => (s.id === snap.id ? { ...s, label: label || undefined } : s)))
        }}
        onRestoreSnapshot={async (snap) => {
          for (const [path, content] of Object.entries(snap.files)) {
            const existing = files.find((f) => f.path === path)
            if (existing) {
              await saveProjectFile({ ...existing, content, size: content.length })
            }
          }
          const refreshed = await listProjectFiles(project.id)
          setFiles(refreshed)
          const ev = await logAuditEvent(project.id, 'You', 'history.restore', `Restored "${snap.label || snap.summary}"`)
          setAuditEvents((prev) => [ev, ...prev])
          toast.success('Snapshot restored')
          void runCompile(project, refreshed)
        }}
      />

      <ShareCollabModal
        open={shareOpen}
        onOpenChange={setShareOpen}
        projectId={project.id}
        collabRoomId={collabRoomId}
        collaborators={collaborators}
        onToggleCollab={() => {
          if (collabRoomId) {
            setCollabRoomId(null)
            toast.info('Disconnected from live Yjs CRDT room')
          } else {
            const roomId = project.id
            setCollabRoomId(roomId)
            toast.success('Live Yjs CRDT room started! Open the copied link in another tab to see real-time sync.')
          }
        }}
        onAddCollaborator={(email: string, role: LatexRole) => {
          const colors = ['#10b981', '#f59e0b', '#ec4899', '#0ea5e9', '#8b5cf6']
          const next: LatexCollaborator = {
            id: uid('col'),
            name: email.split('@')[0],
            email,
            role,
            color: colors[collaborators.length % colors.length],
            online: false,
          }
          setCollaborators((prev) => [...prev, next])
          void logAuditEvent(project.id, 'You', 'collab.invite', `Invited ${email} as ${role}`).then((ev) =>
            setAuditEvents((prev) => [ev, ...prev]),
          )
          toast.success(`Invited ${email} (${role})`)
        }}
        onUpdateRole={(id, role) => {
          setCollaborators((prev) => prev.map((c) => (c.id === id ? { ...c, role } : c)))
        }}
        onRemoveCollaborator={(id) => {
          setCollaborators((prev) => prev.filter((c) => c.id !== id))
        }}
      />
    </div>
  )
}
