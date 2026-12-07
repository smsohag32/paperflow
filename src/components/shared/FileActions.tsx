import * as React from 'react'
import { useLocation, useNavigate } from 'react-router'
import { ArrowRight, FileText, Upload, X, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { TOOL_BY_ID } from '@/app/config/tools'
import { clearLastOutput, handoff, nextStepsAfter, suggestTools, useLastOutput } from '@/lib/handoff'
import { ensurePdfFile } from '@/lib/pdf/convert'
import { useWorkspace } from '@/stores/workspace'
import { formatBytes } from '@/lib/utils/format'
import { cn } from '@/lib/utils/cn'

/** Open files in a tool: Workspace/Sign load into the workspace store, others get a handoff. */
export function useSendToTool() {
  const navigate = useNavigate()
  const openFile = useWorkspace((s) => s.openFile)
  const appendFile = useWorkspace((s) => s.appendFile)
  return React.useCallback(
    async (toolId: string, files: File[]) => {
      const tool = TOOL_BY_ID[toolId]
      if (!tool || !files.length) return
      if (toolId === 'workspace' || toolId === 'sign') {
        try {
          const prepared = await Promise.all(files.map((f) => ensurePdfFile(f)))
          await openFile(prepared[0].file)
          for (let i = 1; i < prepared.length; i++) await appendFile(prepared[i].file)
        } catch (e) {
          toast.error(e instanceof Error ? e.message : 'Could not open file')
          return
        }
      } else {
        handoff(files, tool.route)
      }
      navigate(tool.route)
    },
    [navigate, openFile, appendFile],
  )
}

function ToolButton({ id, onClick, featured }: { id: string; onClick: () => void; featured?: boolean }) {
  const tool = TOOL_BY_ID[id]
  if (!tool) return null
  const Icon = tool.icon
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'group flex items-center gap-3 rounded-xl border bg-card p-3 text-left transition-[border-color,background-color] hover:border-primary/50 hover:bg-primary/5 focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none',
        featured && 'border-primary/30 bg-primary/[0.03]',
      )}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="size-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{tool.shortName}</span>
        <span className="line-clamp-1 text-xs text-muted-foreground">{tool.description}</span>
      </span>
      <ArrowRight className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
    </button>
  )
}

/** "What do you want to do with these files?" */
export function ToolPickerDialog({
  files,
  onClose,
}: {
  files: File[] | null
  onClose: () => void
}) {
  const send = useSendToTool()
  const open = !!files?.length
  const ids = files ? suggestTools(files).filter((id) => TOOL_BY_ID[id]) : []
  const total = files?.reduce((n, f) => n + f.size, 0) ?? 0
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>What would you like to do?</DialogTitle>
          <DialogDescription className="flex items-center gap-1.5">
            <FileText className="size-3.5 shrink-0" />
            <span className="truncate">
              {files?.length === 1 ? files[0].name : `${files?.length ?? 0} files`} · {formatBytes(total)}
            </span>
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 sm:grid-cols-2">
          {ids.map((id, i) => (
            <ToolButton
              key={id}
              id={id}
              featured={i < 2}
              onClick={() => {
                const f = files!
                onClose()
                send(id, f)
              }}
            />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Floating card after a tool saves a PDF: send it straight to another tool. */
export function ContinueCard() {
  const last = useLastOutput()
  const location = useLocation()
  const send = useSendToTool()
  const [expanded, setExpanded] = React.useState(false)
  const [visibleFor, setVisibleFor] = React.useState<number | null>(null)

  // Show for each new output; hide when the user navigates elsewhere manually.
  React.useEffect(() => {
    if (last) {
      setVisibleFor(last.at)
      setExpanded(false)
    }
  }, [last])
  React.useEffect(() => {
    if (last && location.pathname !== last.from) setVisibleFor(null)
  }, [location.pathname, last])

  if (!last || visibleFor !== last.at) return null
  const steps = nextStepsAfter(last.from).filter((id) => TOOL_BY_ID[id])
  const shown = expanded ? steps : steps.slice(0, 4)

  return (
    <div
      role="region"
      aria-label="Continue with another tool"
      className="fixed right-4 bottom-20 z-40 w-[min(360px,calc(100vw-2rem))] rounded-2xl border bg-popover p-3 shadow-xl animate-in fade-in-0 slide-in-from-bottom-2 md:bottom-4"
    >
      <div className="mb-2 flex items-start gap-2">
        <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">Continue with this file</div>
          <div className="truncate text-xs text-muted-foreground">
            {last.file.name} · {formatBytes(last.file.size)}
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Dismiss"
          onClick={() => {
            setVisibleFor(null)
            clearLastOutput()
          }}
        >
          <X className="size-3.5" />
        </Button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {shown.map((id) => {
          const t = TOOL_BY_ID[id]
          const Icon = t.icon
          return (
            <Button
              key={id}
              variant="outline"
              size="xs"
              onClick={() => {
                setVisibleFor(null)
                send(id, [last.file])
              }}
            >
              <Icon className="size-3" /> {t.shortName}
            </Button>
          )
        })}
        {!expanded && steps.length > shown.length && (
          <Button variant="ghost" size="xs" onClick={() => setExpanded(true)}>
            More…
          </Button>
        )}
      </div>
    </div>
  )
}

/**
 * Drop files anywhere in the app. Pages that have their own dropzone keep
 * handling drops themselves; elsewhere a full-screen target appears and a
 * tool picker opens on drop.
 */
export function GlobalDrop({ onFiles }: { onFiles: (files: File[]) => void }) {
  const [active, setActive] = React.useState(false)
  const depth = React.useRef(0)

  React.useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')
    const pageHasDropzone = () => !!document.querySelector('[data-pf-dropzone]')
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e) || pageHasDropzone()) return
      depth.current++
      setActive(true)
    }
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth.current = Math.max(0, depth.current - 1)
      if (depth.current === 0) setActive(false)
    }
    const onOver = (e: DragEvent) => {
      if (hasFiles(e) && !pageHasDropzone()) e.preventDefault()
    }
    const onDrop = (e: DragEvent) => {
      depth.current = 0
      setActive(false)
      if (e.defaultPrevented || !hasFiles(e) || pageHasDropzone()) return
      e.preventDefault()
      const files = Array.from(e.dataTransfer?.files ?? [])
      if (files.length) onFiles(files)
    }
    window.addEventListener('dragenter', onEnter)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('dragover', onOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragenter', onEnter)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [onFiles])

  if (!active) return null
  return (
    <div className="pointer-events-none fixed inset-0 z-[60] flex items-center justify-center bg-background/70 p-6 backdrop-blur-sm animate-in fade-in-0">
      <div className="flex h-full max-h-[420px] w-full max-w-2xl flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-primary bg-primary/5 text-center">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
          <Upload className="size-6" />
        </span>
        <div className="text-lg font-semibold">Drop to choose a tool</div>
        <div className="text-sm text-muted-foreground">PDFs, images, Word, Markdown, LaTeX</div>
      </div>
    </div>
  )
}
