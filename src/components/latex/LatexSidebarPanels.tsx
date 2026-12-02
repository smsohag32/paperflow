import * as React from 'react'
import {
  FileText,
  Folder,
  FilePlus2,
  FolderPlus,
  Upload,
  Trash2,
  Image as ImageIcon,
  FileCode2,
  BookOpen,
  Search,
  MessageSquare,
  Check,
  X,
  Send,
  Sparkles,
  GitBranch,
  CloudDownload,
  CloudUpload,
  Settings,
  Shield,
  Plus,
  Loader2,
  ListTree,
  RefreshCw,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/misc'
import { ConfirmActionDialog, TextPromptDialog } from './LatexModals'
import { cn } from '@/lib/utils/cn'
import { searchLatexProject } from '@/lib/latex/ast'
import { fetchBibtexByIdentifier, pullFromGitHub, pushToGitHub, syncZoteroLibrary } from '@/lib/latex/integrations'
import { runLatexCopilot, imageToLatexOcr } from '@/lib/latex/ai'
import type {
  BibEntry,
  LatexAuditEvent,
  LatexCommentThread,
  LatexCompilerEngine,
  LatexCompileBackend,
  LatexFileNode,
  LatexOutlineItem,
  LatexProject,
  LatexTrackedChange,
} from '@/types/latex'

export type RailTab = 'files' | 'search' | 'review' | 'bib' | 'sync' | 'ai' | 'settings'

interface LatexSidebarPanelsProps {
  activeTab: RailTab
  project: LatexProject
  files: LatexFileNode[]
  activeFilePath: string
  outline: LatexOutlineItem[]
  bibEntries: BibEntry[]
  comments: LatexCommentThread[]
  trackedChanges: LatexTrackedChange[]
  auditEvents: LatexAuditEvent[]
  aiInitialErrorPrompt?: string | null
  onSelectFile: (path: string) => void
  onCreateFile: (path: string) => void
  onCreateFolder: (path: string) => void
  onDeleteFile: (file: LatexFileNode) => void
  onUploadFiles: (files: File[]) => void
  onJumpToLine: (filePath: string, line: number) => void
  onInsertAtCursor: (text: string) => void
  onAppendBibtex: (bibText: string) => void
  onAddComment: (body: string) => void
  onReplyComment: (threadId: string, body: string) => void
  onToggleResolveComment: (thread: LatexCommentThread) => void
  onDeleteComment: (id: string) => void
  onResolveTrackedChange: (change: LatexTrackedChange, decision: 'accepted' | 'rejected') => void
  onUpdateProject: (patch: Partial<LatexProject>) => void
  onGitHubPulled: (pulled: { path: string; content: string }[]) => void
  onGetSelectionText: () => string
  activeContent?: string
}

export function LatexSidebarPanels({
  activeTab,
  project,
  files,
  activeFilePath,
  outline,
  bibEntries,
  comments,
  trackedChanges,
  auditEvents,
  aiInitialErrorPrompt,
  onSelectFile,
  onCreateFile,
  onCreateFolder,
  onDeleteFile,
  onUploadFiles,
  onJumpToLine,
  onInsertAtCursor,
  onAppendBibtex,
  onAddComment,
  onReplyComment,
  onToggleResolveComment,
  onDeleteComment,
  onResolveTrackedChange,
  onUpdateProject,
  onGitHubPulled,
  onGetSelectionText,
  activeContent = '',
}: LatexSidebarPanelsProps) {
  const uploadInputRef = React.useRef<HTMLInputElement | null>(null)
  const ocrInputRef = React.useRef<HTMLInputElement | null>(null)
  const [newFileDialogOpen, setNewFileDialogOpen] = React.useState(false)
  const [newFolderDialogOpen, setNewFolderDialogOpen] = React.useState(false)
  const [pendingDeleteFile, setPendingDeleteFile] = React.useState<LatexFileNode | null>(null)

  /* Search state */
  const [searchQuery, setSearchQuery] = React.useState('')
  const [caseSensitive, setCaseSensitive] = React.useState(false)
  const [useRegex, setUseRegex] = React.useState(false)
  const searchMatches = React.useMemo(
    () => searchLatexProject(files, searchQuery, { caseSensitive, regex: useRegex }),
    [files, searchQuery, caseSensitive, useRegex],
  )

  /* Review / Comments state */
  const [newComment, setNewComment] = React.useState('')
  const [replyDrafts, setReplyDrafts] = React.useState<Record<string, string>>({})
  const [showResolved, setShowResolved] = React.useState(false)

  /* Bib / DOI / Zotero state */
  const [doiInput, setDoiInput] = React.useState('')
  const [doiLoading, setDoiLoading] = React.useState(false)
  const [zoteroUserId, setZoteroUserId] = React.useState(project.zotero?.userId || '')
  const [zoteroKey, setZoteroKey] = React.useState(project.zotero?.apiKey || '')
  const [zoteroLoading, setZoteroLoading] = React.useState(false)

  /* GitHub / Sync state */
  const [ghRepo, setGhRepo] = React.useState(project.github?.repo || '')
  const [ghBranch, setGhBranch] = React.useState(project.github?.branch || 'main')
  const [ghToken, setGhToken] = React.useState(project.github?.token || '')
  const [ghCommitMsg, setGhCommitMsg] = React.useState('Update LaTeX sources from PaperFlow')
  const [ghBusy, setGhBusy] = React.useState(false)

  /* AI Copilot state */
  const [aiPrompt, setAiPrompt] = React.useState('')
  const [aiBusy, setAiBusy] = React.useState(false)
  const [aiMessages, setAiMessages] = React.useState<{ role: 'user' | 'assistant'; text: string }[]>([
    {
      role: 'assistant',
      text: 'Hi! I am PaperFlow Overleaf AI. Ask me to generate LaTeX tables, equations, TikZ diagrams, fix compiler errors, or polish academic text.',
    },
  ])

  React.useEffect(() => {
    if (aiInitialErrorPrompt) {
      setAiMessages((prev) => [...prev, { role: 'assistant', text: aiInitialErrorPrompt }])
    }
  }, [aiInitialErrorPrompt])

  const handleFetchDoi = async () => {
    if (!doiInput.trim()) return
    setDoiLoading(true)
    try {
      const bib = await fetchBibtexByIdentifier(doiInput)
      onAppendBibtex(bib)
      setDoiInput('')
      toast.success('BibTeX fetched & added to references.bib')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to fetch BibTeX')
    } finally {
      setDoiLoading(false)
    }
  }

  const handleZoteroSync = async () => {
    setZoteroLoading(true)
    try {
      const bib = await syncZoteroLibrary(zoteroUserId, zoteroKey)
      onAppendBibtex(bib)
      onUpdateProject({ zotero: { userId: zoteroUserId, apiKey: zoteroKey, lastSyncAt: Date.now() } })
      toast.success('Zotero library synced to references.bib')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Zotero sync failed')
    } finally {
      setZoteroLoading(false)
    }
  }

  const handleGitHubPull = async () => {
    setGhBusy(true)
    try {
      const pulled = await pullFromGitHub(ghRepo, ghBranch, ghToken)
      onGitHubPulled(pulled)
      onUpdateProject({ github: { repo: ghRepo, branch: ghBranch, token: ghToken, lastSyncAt: Date.now() } })
      toast.success(`Pulled ${pulled.length} file(s) from ${ghRepo}@${ghBranch}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'GitHub pull failed')
    } finally {
      setGhBusy(false)
    }
  }

  const handleGitHubPush = async () => {
    setGhBusy(true)
    try {
      const count = await pushToGitHub(ghRepo, ghBranch, ghToken, ghCommitMsg, files)
      onUpdateProject({ github: { repo: ghRepo, branch: ghBranch, token: ghToken, lastSyncAt: Date.now() } })
      toast.success(`Pushed ${count} file(s) to ${ghRepo}@${ghBranch}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'GitHub push failed')
    } finally {
      setGhBusy(false)
    }
  }

  const handleAskAi = async (customPrompt?: string) => {
    const q = (customPrompt ?? aiPrompt).trim()
    if (!q) return
    setAiMessages((prev) => [...prev, { role: 'user', text: q }])
    if (!customPrompt) setAiPrompt('')
    setAiBusy(true)
    try {
      const reply = await runLatexCopilot(q, onGetSelectionText(), project.settings, activeContent)
      setAiMessages((prev) => [...prev, { role: 'assistant', text: reply }])
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI request failed'
      setAiMessages((prev) => [...prev, { role: 'assistant', text: `⚠️ ${msg}` }])
    } finally {
      setAiBusy(false)
    }
  }

  const handleImageOcr = async (file: File) => {
    setAiMessages((prev) => [...prev, { role: 'user', text: `📷 Scan image to LaTeX: ${file.name}` }])
    setAiBusy(true)
    try {
      const latexOut = await imageToLatexOcr(file)
      setAiMessages((prev) => [...prev, { role: 'assistant', text: latexOut }])
      toast.success('Image scanned to LaTeX!')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'OCR scan failed'
      setAiMessages((prev) => [...prev, { role: 'assistant', text: `⚠️ ${msg}` }])
    } finally {
      setAiBusy(false)
    }
  }

  /* ───────────────────────── TAB 1: FILE TREE + OUTLINE ───────────────────────── */
  if (activeTab === 'files') {
    return (
      <div className="flex h-full flex-col overflow-hidden">
        {/* File Tree Header */}
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <span className="text-xs font-semibold tracking-wide text-foreground">File tree</span>
          <div className="flex items-center gap-0.5">
            <Button
              size="sm"
              variant="ghost"
              className="h-6 w-6 p-0"
              title="New file"
              onClick={() => setNewFileDialogOpen(true)}
            >
              <FilePlus2 className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 w-6 p-0"
              title="New folder"
              onClick={() => setNewFolderDialogOpen(true)}
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 w-6 p-0"
              title="Upload files or .zip"
              onClick={() => uploadInputRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" />
            </Button>
            <input
              ref={uploadInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                const list = Array.from(e.target.files || [])
                if (list.length > 0) onUploadFiles(list)
                e.target.value = ''
              }}
            />
          </div>
        </div>

        {/* File List */}
        <div className="min-h-0 flex-1 overflow-y-auto px-1.5 py-1.5">
          {files.map((f) => {
            const depth = f.path.split('/').length - 1
            const base = f.path.split('/').pop() || f.path
            const isActive = !f.isFolder && f.path === activeFilePath
            const isMain = f.path === project.settings.mainFile
            return (
              <div
                key={f.id}
                style={{ paddingLeft: `${depth * 14 + 8}px` }}
                className={cn(
                  'group flex items-center justify-between rounded-md pr-1.5 py-1 text-xs transition-colors',
                  isActive
                    ? 'bg-emerald-600/90 font-medium text-white'
                    : 'text-sidebar-foreground hover:bg-sidebar-accent',
                )}
              >
                <button
                  type="button"
                  onClick={() => !f.isFolder && onSelectFile(f.path)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  {f.isFolder ? (
                    <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                  ) : f.kind === 'image' ? (
                    <ImageIcon className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                  ) : f.kind === 'bib' ? (
                    <BookOpen className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                  ) : f.kind === 'cls' || f.kind === 'sty' ? (
                    <FileCode2 className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                  ) : (
                    <FileText className="h-3.5 w-3.5 shrink-0 opacity-80" />
                  )}
                  <span className="truncate">{base}</span>
                  {isMain && (
                    <span
                      className={cn(
                        'rounded px-1 text-[9px] font-semibold uppercase',
                        isActive ? 'bg-white/20 text-white' : 'bg-primary/15 text-primary',
                      )}
                    >
                      main
                    </span>
                  )}
                </button>
                {!isMain && (
                  <button
                    type="button"
                    title="Delete"
                    onClick={() => setPendingDeleteFile(f)}
                    className={cn(
                      'rounded p-0.5 opacity-0 transition-opacity group-hover:opacity-100',
                      isActive ? 'hover:bg-white/20 text-white' : 'hover:bg-destructive/15 hover:text-destructive',
                    )}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            )
          })}
        </div>

        {/* File Outline (Bottom Half — exactly like Overleaf screenshot!) */}
        <div className="flex h-[42%] flex-col border-t border-border">
          <div className="flex items-center gap-1.5 border-b border-border/70 px-3 py-1.5 text-xs font-semibold text-foreground">
            <ListTree className="h-3.5 w-3.5 text-primary" />
            <span>File outline</span>
            <span className="ml-auto text-[10px] font-normal text-muted-foreground">{outline.length}</span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1.5">
            {outline.length === 0 ? (
              <div className="px-2 py-3 text-[11px] text-muted-foreground">
                Add <code>\section&#123;...&#125;</code> headings to populate the live outline.
              </div>
            ) : (
              outline.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onJumpToLine(item.filePath, item.line)}
                  style={{ paddingLeft: `${Math.max(0, item.level - 2) * 12 + 8}px` }}
                  className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs text-sidebar-foreground hover:bg-sidebar-accent"
                >
                  <span className="truncate">{item.title}</span>
                  <span className="ml-2 shrink-0 font-mono text-[10px] text-muted-foreground">:{item.line}</span>
                </button>
              ))
            )}
          </div>
        </div>

        <TextPromptDialog
          open={newFileDialogOpen}
          onOpenChange={setNewFileDialogOpen}
          title="New Project File"
          description="Create a new .tex, .bib, .cls, or .sty file in this project."
          placeholder="sections/intro.tex"
          initialValue="section1.tex"
          confirmLabel="Create File"
          onConfirm={(name) => onCreateFile(name)}
        />

        <TextPromptDialog
          open={newFolderDialogOpen}
          onOpenChange={setNewFolderDialogOpen}
          title="New Folder"
          description="Organize chapters, figures, or styles into a folder."
          placeholder="figures"
          initialValue="figures"
          confirmLabel="Create Folder"
          onConfirm={(name) => onCreateFolder(name)}
        />

        <ConfirmActionDialog
          open={Boolean(pendingDeleteFile)}
          onOpenChange={(v) => !v && setPendingDeleteFile(null)}
          title={`Delete "${pendingDeleteFile?.path ?? ''}"?`}
          description="This file will be permanently removed from this LaTeX project."
          confirmLabel="Delete File"
          onConfirm={() => {
            if (pendingDeleteFile) onDeleteFile(pendingDeleteFile)
            setPendingDeleteFile(null)
          }}
        />
      </div>
    )
  }

  /* ───────────────────────── TAB 2: GLOBAL PROJECT SEARCH ───────────────────────── */
  if (activeTab === 'search') {
    return (
      <div className="flex h-full flex-col overflow-hidden p-2.5">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold">
          <Search className="h-3.5 w-3.5 text-primary" /> Search across project
        </div>
        <Input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search in all .tex, .bib, .cls files…"
          className="h-8 text-xs"
        />
        <div className="mt-2 flex items-center gap-3 text-[11px] text-muted-foreground">
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={caseSensitive} onChange={(e) => setCaseSensitive(e.target.checked)} />
            Match case
          </label>
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={useRegex} onChange={(e) => setUseRegex(e.target.checked)} />
            Regex
          </label>
          <span className="ml-auto">{searchMatches.length} hits</span>
        </div>
        <div className="mt-2 min-h-0 flex-1 space-y-1 overflow-y-auto">
          {searchMatches.map((m, idx) => (
            <button
              key={`${m.filePath}-${m.line}-${idx}`}
              type="button"
              onClick={() => onJumpToLine(m.filePath, m.line)}
              className="w-full rounded-md border border-border/60 bg-card p-2 text-left text-[11px] hover:border-primary/50"
            >
              <div className="font-mono text-[10px] font-semibold text-primary">
                {m.filePath}:{m.line}
              </div>
              <div className="mt-0.5 truncate font-mono text-muted-foreground">{m.preview}</div>
            </button>
          ))}
        </div>
      </div>
    )
  }

  /* ───────────────────────── TAB 3: REVIEW (TRACK CHANGES + COMMENTS) ───────────────────────── */
  if (activeTab === 'review') {
    const pendingChanges = trackedChanges.filter((c) => c.status === 'pending')
    const visibleComments = comments.filter((c) => (showResolved ? true : !c.resolved))

    return (
      <div className="flex h-full flex-col overflow-hidden p-2.5">
        <div className="mb-2 flex items-center justify-between text-xs font-semibold">
          <span className="flex items-center gap-1.5">
            <MessageSquare className="h-3.5 w-3.5 text-primary" /> Review & Track Changes
          </span>
          <Badge variant="outline" className="text-[10px]">
            {pendingChanges.length} changes
          </Badge>
        </div>

        {/* Add comment */}
        <div className="mb-3 flex gap-1.5">
          <Input
            value={newComment}
            onChange={(e) => setNewComment(e.target.value)}
            placeholder="Add comment at cursor…"
            className="h-8 text-xs"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newComment.trim()) {
                onAddComment(newComment.trim())
                setNewComment('')
              }
            }}
          />
          <Button
            size="sm"
            className="h-8 px-2.5"
            onClick={() => {
              if (!newComment.trim()) return
              onAddComment(newComment.trim())
              setNewComment('')
            }}
          >
            <Plus className="h-3.5 w-3.5" />
          </Button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
          {/* Pending Track Changes */}
          {pendingChanges.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Tracked Changes ({pendingChanges.length})
              </div>
              {pendingChanges.map((ch) => (
                <div key={ch.id} className="rounded-lg border border-border bg-card p-2 text-xs">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => onJumpToLine(ch.filePath, ch.line)}
                      className="font-mono text-[10px] text-primary hover:underline"
                    >
                      {ch.filePath}:{ch.line}
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        title="Accept change"
                        onClick={() => onResolveTrackedChange(ch, 'accepted')}
                        className="rounded bg-emerald-500/15 p-1 text-emerald-600 hover:bg-emerald-500/25"
                      >
                        <Check className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Reject change"
                        onClick={() => onResolveTrackedChange(ch, 'rejected')}
                        className="rounded bg-destructive/15 p-1 text-destructive hover:bg-destructive/25"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <div
                    className={cn(
                      'mt-1 truncate rounded px-1.5 py-0.5 font-mono text-[11px]',
                      ch.type === 'insert'
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'bg-destructive/10 text-destructive line-through',
                    )}
                  >
                    {ch.type === 'insert' ? '+' : '-'} {ch.text}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Threaded Comments */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              <span>Comments ({visibleComments.length})</span>
              <button type="button" onClick={() => setShowResolved((v) => !v)} className="text-primary hover:underline">
                {showResolved ? 'Hide resolved' : 'Show resolved'}
              </button>
            </div>
            {visibleComments.length === 0 && (
              <div className="rounded-lg border border-dashed border-border p-3 text-center text-[11px] text-muted-foreground">
                No open comments. Select text and add a review note above.
              </div>
            )}
            {visibleComments.map((thread) => (
              <div
                key={thread.id}
                className={cn('rounded-lg border border-border bg-card p-2.5 text-xs', thread.resolved && 'opacity-65')}
              >
                <div className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => onJumpToLine(thread.filePath, thread.line)}
                    className="font-mono text-[10px] font-semibold text-primary hover:underline"
                  >
                    {thread.filePath}:{thread.line}
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onToggleResolveComment(thread)}
                      className="rounded px-1.5 py-0.5 text-[10px] hover:bg-muted"
                    >
                      {thread.resolved ? 'Reopen' : 'Resolve'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteComment(thread.id)}
                      className="rounded p-0.5 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                {thread.quote && (
                  <div className="mt-1 truncate border-l-2 border-primary/50 pl-2 font-mono text-[10px] text-muted-foreground">
                    “{thread.quote}”
                  </div>
                )}
                <p className="mt-1.5 text-foreground">{thread.body}</p>
                {thread.replies.map((rep, idx) => (
                  <div key={idx} className="mt-1.5 rounded bg-muted/50 px-2 py-1 text-[11px]">
                    <span className="font-semibold">{rep.author}: </span>
                    {rep.body}
                  </div>
                ))}
                <div className="mt-2 flex gap-1">
                  <Input
                    value={replyDrafts[thread.id] || ''}
                    onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [thread.id]: e.target.value }))}
                    placeholder="Reply…"
                    className="h-7 text-[11px]"
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2"
                    onClick={() => {
                      const val = (replyDrafts[thread.id] || '').trim()
                      if (!val) return
                      onReplyComment(thread.id, val)
                      setReplyDrafts((prev) => ({ ...prev, [thread.id]: '' }))
                    }}
                  >
                    <Send className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  /* ───────────────────────── TAB 4: BIBLIOGRAPHY, DOI & ZOTERO ───────────────────────── */
  if (activeTab === 'bib') {
    return (
      <div className="flex h-full flex-col overflow-hidden p-2.5 text-xs">
        <div className="mb-2 flex items-center gap-1.5 font-semibold">
          <BookOpen className="h-3.5 w-3.5 text-primary" /> Bibliography & Citations
        </div>

        {/* 1-Click DOI / arXiv Fetcher */}
        <div className="mb-3 rounded-lg border border-border bg-card p-2.5">
          <div className="mb-1.5 text-[11px] font-semibold">1-Click DOI / arXiv → BibTeX</div>
          <div className="flex gap-1.5">
            <Input
              value={doiInput}
              onChange={(e) => setDoiInput(e.target.value)}
              placeholder="10.1145/... or 1706.03762"
              className="h-7 text-[11px]"
            />
            <Button size="sm" className="h-7 px-2 text-[11px]" disabled={doiLoading} onClick={handleFetchDoi}>
              {doiLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Fetch'}
            </Button>
          </div>
        </div>

        {/* Zotero Connector */}
        <div className="mb-3 rounded-lg border border-border bg-card p-2.5 space-y-1.5">
          <div className="text-[11px] font-semibold">Zotero Sync</div>
          <Input
            value={zoteroUserId}
            onChange={(e) => setZoteroUserId(e.target.value)}
            placeholder="Zotero User ID"
            className="h-7 text-[11px]"
          />
          <Input
            type="password"
            value={zoteroKey}
            onChange={(e) => setZoteroKey(e.target.value)}
            placeholder="API Key (optional for public)"
            className="h-7 text-[11px]"
          />
          <Button size="sm" variant="outline" className="h-7 w-full text-[11px]" disabled={zoteroLoading} onClick={handleZoteroSync}>
            {zoteroLoading ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <RefreshCw className="mr-1 h-3 w-3" />}
            Sync Zotero → references.bib
          </Button>
        </div>

        {/* Parsed Entries */}
        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Project Entries ({bibEntries.length})
        </div>
        <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto">
          {bibEntries.map((b) => (
            <div key={b.key} className="rounded-lg border border-border bg-card p-2">
              <div className="flex items-center justify-between gap-1">
                <span className="truncate font-mono text-[11px] font-semibold text-primary">{b.key}</span>
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-6 px-2 text-[10px]"
                  onClick={() => onInsertAtCursor(`\\cite{${b.key}}`)}
                >
                  Insert \cite
                </Button>
              </div>
              <div className="mt-1 line-clamp-2 text-[11px] font-medium text-foreground">{b.title}</div>
              <div className="mt-0.5 truncate text-[10px] text-muted-foreground">
                {b.author} ({b.year || 'n.d.'})
              </div>
            </div>
          ))}
        </div>
      </div>
    )
  }

  /* ───────────────────────── TAB 5: GITHUB / GIT / DROPBOX SYNC ───────────────────────── */
  if (activeTab === 'sync') {
    return (
      <div className="flex h-full flex-col gap-3 overflow-y-auto p-2.5 text-xs">
        <div className="flex items-center gap-1.5 font-semibold">
          <GitBranch className="h-3.5 w-3.5 text-primary" /> GitHub, Git & Cloud Sync
        </div>

        <div className="space-y-2 rounded-lg border border-border bg-card p-2.5">
          <div className="font-semibold">GitHub Repository Sync</div>
          <Input value={ghRepo} onChange={(e) => setGhRepo(e.target.value)} placeholder="owner/repository" className="h-7 text-[11px]" />
          <Input value={ghBranch} onChange={(e) => setGhBranch(e.target.value)} placeholder="Branch (e.g. main)" className="h-7 text-[11px]" />
          <Input
            type="password"
            value={ghToken}
            onChange={(e) => setGhToken(e.target.value)}
            placeholder="Personal Access Token (for push/private)"
            className="h-7 text-[11px]"
          />
          <Input
            value={ghCommitMsg}
            onChange={(e) => setGhCommitMsg(e.target.value)}
            placeholder="Commit message"
            className="h-7 text-[11px]"
          />
          <div className="grid grid-cols-2 gap-1.5 pt-1">
            <Button size="sm" variant="outline" className="h-7 text-[11px]" disabled={ghBusy} onClick={handleGitHubPull}>
              <CloudDownload className="mr-1 h-3 w-3" /> Pull
            </Button>
            <Button size="sm" className="h-7 text-[11px]" disabled={ghBusy} onClick={handleGitHubPush}>
              <CloudUpload className="mr-1 h-3 w-3" /> Push
            </Button>
          </div>
          {project.github?.lastSyncAt && (
            <div className="text-[10px] text-muted-foreground">
              Last synced: {new Date(project.github.lastSyncAt).toLocaleString()}
            </div>
          )}
        </div>

        <div className="space-y-1.5 rounded-lg border border-border bg-card p-2.5">
          <div className="font-semibold">Dropbox Folder Sync</div>
          <Input
            value={project.dropbox?.folderPath || ''}
            onChange={(e) => onUpdateProject({ dropbox: { ...project.dropbox, folderPath: e.target.value } })}
            placeholder="/Apps/PaperFlow/my-paper"
            className="h-7 text-[11px]"
          />
          <p className="text-[10px] text-muted-foreground">
            Export ZIP directly or configure your Dropbox OAuth PKCE app folder for cloud backup.
          </p>
        </div>
      </div>
    )
  }

  /* ───────────────────────── TAB 6: OVERLEAF AI COPILOT ───────────────────────── */
  if (activeTab === 'ai') {
    return (
      <div className="flex h-full flex-col overflow-hidden p-2.5 text-xs">
        <div className="mb-2 flex items-center justify-between font-semibold">
          <span className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-primary" /> Overleaf AI Copilot
          </span>
          <Badge variant="outline" className="text-[9px] uppercase">
            {project.settings.aiPolicy}
          </Badge>
        </div>

        <div className="mb-2 flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => ocrInputRef.current?.click()}
            className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary hover:bg-primary/20"
            title="Scan screenshot or photo of text/notes to LaTeX using local OCR"
          >
            <ImageIcon className="h-3 w-3" /> Img → LaTeX
          </button>
          <input
            ref={ocrInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void handleImageOcr(f)
              e.target.value = ''
            }}
          />
          {[
            { label: 'Auto-Abstract', prompt: 'Auto-generate a concise LaTeX abstract for my document' },
            { label: 'Academic Polish', prompt: 'Improve the academic tone of my selected LaTeX text' },
            { label: 'Fix Grammar', prompt: 'Fix grammar and unescaped LaTeX characters in my selection' },
            { label: 'Explain', prompt: 'Explain the selected LaTeX formula or section' },
            { label: 'Table', prompt: 'Generate a booktabs LaTeX comparison table' },
            { label: 'Equation', prompt: 'Generate a numbered LaTeX equation' },
          ].map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => void handleAskAi(chip.prompt)}
              className="rounded-full border border-border bg-card px-2 py-0.5 text-[10px] font-medium hover:border-primary hover:text-primary"
            >
              + {chip.label}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
          {aiMessages.map((m, idx) => (
            <div
              key={idx}
              className={cn(
                'rounded-lg p-2.5 text-[11px] leading-relaxed',
                m.role === 'user' ? 'ml-4 bg-primary text-primary-foreground' : 'mr-2 border border-border bg-card',
              )}
            >
              <pre className="whitespace-pre-wrap font-sans">{m.text}</pre>
              {m.role === 'assistant' && idx > 0 && (
                <div className="mt-2 flex justify-end">
                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-6 px-2 text-[10px]"
                    onClick={() => onInsertAtCursor(m.text)}
                  >
                    Insert at Cursor
                  </Button>
                </div>
              )}
            </div>
          ))}
          {aiBusy && (
            <div className="flex items-center gap-2 p-2 text-[11px] text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" /> Thinking…
            </div>
          )}
        </div>

        <div className="mt-2 flex gap-1.5 border-t border-border pt-2">
          <Input
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder="Ask AI to write LaTeX or fix errors…"
            className="h-8 text-xs"
            onKeyDown={(e) => e.key === 'Enter' && void handleAskAi()}
          />
          <Button size="sm" className="h-8 px-2.5" disabled={aiBusy} onClick={() => void handleAskAi()}>
            <Send className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    )
  }

  /* ───────────────────────── TAB 7: PROJECT & ENTERPRISE SETTINGS + AUDIT LOG ───────────────────────── */
  const s = project.settings
  const updateSettings = (patch: Partial<LatexProject['settings']>) =>
    onUpdateProject({ settings: { ...s, ...patch } })

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-2.5 text-xs">
      <div className="flex items-center gap-1.5 font-semibold">
        <Settings className="h-3.5 w-3.5 text-primary" /> Compiler & Enterprise Settings
      </div>

      <div className="space-y-2 rounded-lg border border-border bg-card p-2.5">
        <div>
          <label className="mb-1 block text-[11px] font-medium">Compiler Engine</label>
          <select
            value={s.compiler}
            onChange={(e) => updateSettings({ compiler: e.target.value as LatexCompilerEngine })}
            className="h-7 w-full rounded border border-input bg-background px-2 text-[11px]"
          >
            <option value="pdflatex">pdfLaTeX</option>
            <option value="xelatex">XeLaTeX (Unicode / Bangla / fontspec)</option>
            <option value="lualatex">LuaLaTeX</option>
            <option value="latex">LaTeX (DVI)</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-medium">Compilation Backend</label>
          <select
            value={s.backend}
            onChange={(e) => updateSettings({ backend: e.target.value as LatexCompileBackend })}
            className="h-7 w-full rounded border border-input bg-background px-2 text-[11px]"
          >
            <option value="builtin">Built-in Local Vector Engine (Instant, Offline)</option>
            <option value="wasm">Browser WASM TeX Live (Local Fallback)</option>
            <option value="server">Enterprise Server Pro (Self-Hosted Docker)</option>
          </select>
        </div>

        {s.backend === 'server' && (
          <div className="space-y-1.5 rounded bg-muted/40 p-2">
            <Input
              value={s.serverUrl}
              onChange={(e) => updateSettings({ serverUrl: e.target.value })}
              placeholder="http://localhost:8090"
              className="h-7 text-[11px]"
            />
            <Input
              type="password"
              value={s.serverToken}
              onChange={(e) => updateSettings({ serverToken: e.target.value })}
              placeholder="Server Bearer Token (optional)"
              className="h-7 text-[11px]"
            />
          </div>
        )}

        <div>
          <label className="mb-1 block text-[11px] font-medium">Main Document</label>
          <select
            value={s.mainFile}
            onChange={(e) => updateSettings({ mainFile: e.target.value })}
            className="h-7 w-full rounded border border-input bg-background px-2 text-[11px]"
          >
            {files
              .filter((f) => !f.isFolder && f.kind === 'tex')
              .map((f) => (
                <option key={f.id} value={f.path}>
                  {f.path}
                </option>
              ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-[11px] font-medium">Font Size</label>
            <Input
              type="number"
              min={10}
              max={22}
              value={s.fontSize}
              onChange={(e) => updateSettings({ fontSize: Number(e.target.value) || 13 })}
              className="h-7 text-[11px]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium">Timeout (s)</label>
            <Input
              type="number"
              min={10}
              max={600}
              value={s.compileTimeoutSec}
              onChange={(e) => updateSettings({ compileTimeoutSec: Number(e.target.value) || 240 })}
              className="h-7 text-[11px]"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 pt-1">
          <input type="checkbox" checked={s.wordWrap} onChange={(e) => updateSettings({ wordWrap: e.target.checked })} />
          <span>Word wrap in editor</span>
        </label>
      </div>

      {/* Enterprise AI Governance */}
      <div className="space-y-2 rounded-lg border border-border bg-card p-2.5">
        <div className="flex items-center gap-1.5 font-semibold">
          <Shield className="h-3.5 w-3.5 text-primary" /> Enterprise AI Policy
        </div>
        <select
          value={s.aiPolicy}
          onChange={(e) => updateSettings({ aiPolicy: e.target.value as LatexProject['settings']['aiPolicy'] })}
          className="h-7 w-full rounded border border-input bg-background px-2 text-[11px]"
        >
          <option value="local">Local-Only Air-Gapped AI (WebGPU / Heuristics)</option>
          <option value="endpoint">Enterprise Ollama / OpenAI-Compatible Endpoint</option>
          <option value="disabled">Disabled (Strict Compliance)</option>
        </select>
        {s.aiPolicy === 'endpoint' && (
          <div className="space-y-1.5">
            <Input
              value={s.aiEndpointUrl}
              onChange={(e) => updateSettings({ aiEndpointUrl: e.target.value })}
              placeholder="http://localhost:11434/v1"
              className="h-7 text-[11px]"
            />
            <Input
              value={s.aiEndpointModel}
              onChange={(e) => updateSettings({ aiEndpointModel: e.target.value })}
              placeholder="Model (e.g. qwen2.5:3b)"
              className="h-7 text-[11px]"
            />
          </div>
        )}
      </div>

      {/* Enterprise Audit Log */}
      <div className="space-y-1.5 rounded-lg border border-border bg-card p-2.5">
        <div className="font-semibold">Audit Log ({auditEvents.length})</div>
        <div className="max-h-36 space-y-1 overflow-y-auto">
          {auditEvents.slice(0, 20).map((ev) => (
            <div key={ev.id} className="border-b border-border/50 pb-1 text-[10px]">
              <span className="font-mono font-semibold text-primary">{ev.action}</span> · {ev.detail}
              <div className="text-muted-foreground">
                {ev.actor} · {new Date(ev.at).toLocaleTimeString()}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
