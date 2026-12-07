import * as React from 'react'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  RotateCcw,
  RotateCw,
  Trash2,
  Copy,
  FilePlus2,
  Undo2,
  Redo2,
  Download,
  Plus,
  ArrowDownUp,
  CheckSquare,
  Square,
  LayoutGrid,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Slider } from '@/components/ui/slider'
import { Badge, Kbd } from '@/components/ui/misc'
import { Tip } from '@/components/ui/tooltip'
import { FileDropzone } from '@/components/upload/FileDropzone'
import { PageThumbnail } from '@/components/pdf-viewer/PageThumbnail'
import { assemblePages, getPageCount } from '@/lib/pdf/ops'
import { ensurePdfFile, ACCEPTED_UNIVERSAL_FILES } from '@/lib/pdf/convert'
import { registerSource, releaseDocument } from '@/lib/pdf/render'
import { downloadBlob, pdfBlob } from '@/lib/utils/download'
import { baseName, formatBytes } from '@/lib/utils/format'
import { addHistory } from '@/lib/storage/repo'
import { cn } from '@/lib/utils/cn'

interface SourceFile {
  sid: string
  file: File
  pageCount: number
  /** Stable color so users can tell which file a page came from. */
  hue: number
}

interface PageItem {
  id: string
  source: number | null
  page: number
  rotation: number
}

let idSeq = 0
const nid = () => `pg-${(idSeq++).toString(36)}`
const HUES = [243, 160, 28, 330, 195, 95, 280, 0]

function SortablePage({
  item,
  index,
  source,
  selected,
  multiSource,
  onToggle,
  onRotate,
  onDelete,
  onDuplicate,
}: {
  item: PageItem
  index: number
  source: SourceFile | null
  selected: boolean
  multiSource: boolean
  onToggle: (e: React.MouseEvent) => void
  onRotate: (deg: number) => void
  onDelete: () => void
  onDuplicate: () => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id })
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn('group relative select-none', isDragging && 'z-20 opacity-70')}
    >
      <div
        {...attributes}
        {...listeners}
        onClick={onToggle}
        aria-label={`Page ${index + 1}${selected ? ', selected' : ''}`}
        aria-pressed={selected}
        className={cn(
          'cursor-grab rounded-lg border-2 bg-card p-1.5 shadow-xs transition-[border-color,box-shadow] active:cursor-grabbing',
          selected ? 'border-primary shadow-md ring-2 ring-primary/20' : 'border-transparent hover:border-border',
        )}
      >
        <div className="relative">
          <PageThumbnail
            sourceId={source ? source.sid : null}
            sourcePageIndex={item.page}
            rotation={item.rotation}
          />
          {multiSource && source && (
            <span
              className="absolute top-1 left-1 size-2.5 rounded-full ring-2 ring-white"
              style={{ backgroundColor: `hsl(${source.hue} 70% 50%)` }}
              title={source.file.name}
            />
          )}
          <span
            className={cn(
              'absolute top-1 right-1 flex size-5 items-center justify-center rounded-md border bg-white/90 text-primary shadow-xs transition-opacity',
              selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
            )}
          >
            {selected ? <CheckSquare className="size-3.5" /> : <Square className="size-3.5 text-muted-foreground" />}
          </span>
        </div>
        <div className="mt-1 text-center text-[11px] font-medium text-muted-foreground tabular-nums">
          {index + 1}
          {item.rotation ? ` · ${item.rotation}°` : ''}
        </div>
      </div>
      {/* Hover actions */}
      <div className="pointer-events-none absolute inset-x-0 bottom-7 flex justify-center gap-1 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100">
        {[
          { label: 'Rotate left', icon: RotateCcw, fn: () => onRotate(-90) },
          { label: 'Rotate right', icon: RotateCw, fn: () => onRotate(90) },
          { label: 'Duplicate', icon: Copy, fn: onDuplicate },
          { label: 'Delete', icon: Trash2, fn: onDelete, danger: true },
        ].map((a) => (
          <Tip key={a.label} label={a.label}>
            <button
              type="button"
              aria-label={`${a.label} page ${index + 1}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                a.fn()
              }}
              className={cn(
                'flex size-7 items-center justify-center rounded-md border bg-card/95 shadow-sm backdrop-blur hover:bg-secondary',
                a.danger && 'hover:bg-destructive/10 hover:text-destructive',
              )}
            >
              <a.icon className="size-3.5" />
            </button>
          </Tip>
        ))}
      </div>
    </div>
  )
}

export default function OrganizeRoute() {
  const [sources, setSources] = React.useState<SourceFile[]>([])
  const [pages, setPages] = React.useState<PageItem[]>([])
  const [selected, setSelected] = React.useState<Set<string>>(new Set())
  const [anchor, setAnchor] = React.useState<string | null>(null)
  const [past, setPast] = React.useState<PageItem[][]>([])
  const [future, setFuture] = React.useState<PageItem[][]>([])
  const [thumbSize, setThumbSize] = React.useState(150)
  const [outputName, setOutputName] = React.useState('organized')
  const [progress, setProgress] = React.useState<number | null>(null)
  const addInputRef = React.useRef<HTMLInputElement>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  // Release PDF.js documents when leaving the page.
  const sourcesRef = React.useRef(sources)
  sourcesRef.current = sources
  React.useEffect(() => () => sourcesRef.current.forEach((s) => releaseDocument(s.sid).catch(() => {})), [])

  /** Every change goes through here so it can be undone. */
  const commit = React.useCallback((updater: (prev: PageItem[]) => PageItem[]) => {
    setPages((prev) => {
      const next = updater(prev)
      if (next === prev) return prev
      setPast((p) => [...p.slice(-49), prev])
      setFuture([])
      return next
    })
  }, [])

  const undo = React.useCallback(() => {
    setPast((p) => {
      if (!p.length) return p
      const prev = p[p.length - 1]
      setPages((cur) => {
        setFuture((f) => [cur, ...f])
        return prev
      })
      return p.slice(0, -1)
    })
  }, [])

  const redo = React.useCallback(() => {
    setFuture((f) => {
      if (!f.length) return f
      const next = f[0]
      setPages((cur) => {
        setPast((p) => [...p, cur])
        return next
      })
      return f.slice(1)
    })
  }, [])

  const addFiles = async (files: File[]) => {
    const added: SourceFile[] = []
    const newPages: PageItem[] = []
    for (const raw of files) {
      try {
        const { file } = await ensurePdfFile(raw)
        const count = await getPageCount(file)
        const sid = `organize-${nid()}`
        registerSource(sid, async () => ({ data: file }))
        const index = sources.length + added.length
        added.push({ sid, file, pageCount: count, hue: HUES[index % HUES.length] })
        for (let i = 0; i < count; i++) newPages.push({ id: nid(), source: index, page: i, rotation: 0 })
      } catch (e) {
        toast.error(`${raw.name}: ${e instanceof Error ? e.message : 'could not read file'}`)
      }
    }
    if (!added.length) return
    if (sources.length === 0) setOutputName(`${baseName(added[0].file.name)}-organized`)
    setSources((s) => [...s, ...added])
    commit((prev) => [...prev, ...newPages])
    if (sources.length > 0) toast.success(`Added ${newPages.length} page(s)`)
  }

  const reset = () => {
    sources.forEach((s) => releaseDocument(s.sid).catch(() => {}))
    setSources([])
    setPages([])
    setSelected(new Set())
    setPast([])
    setFuture([])
  }

  /* ── Selection ── */
  const toggle = (id: string, e: React.MouseEvent) => {
    setSelected((prev) => {
      const next = new Set(e.metaKey || e.ctrlKey || e.shiftKey ? prev : [])
      if (e.shiftKey && anchor) {
        const a = pages.findIndex((p) => p.id === anchor)
        const b = pages.findIndex((p) => p.id === id)
        const [lo, hi] = a < b ? [a, b] : [b, a]
        for (let i = lo; i <= hi; i++) next.add(pages[i].id)
      } else if (prev.has(id) && (e.metaKey || e.ctrlKey || prev.size === 1)) {
        next.delete(id)
      } else next.add(id)
      return next
    })
    if (!e.shiftKey) setAnchor(id)
  }
  const allSelected = pages.length > 0 && selected.size === pages.length
  const selectAll = () => setSelected(allSelected ? new Set() : new Set(pages.map((p) => p.id)))
  /** Targets for toolbar actions: the selection, or every page if nothing is selected. */
  const targets = (prev: PageItem[]) => (selected.size ? prev.filter((p) => selected.has(p.id)) : prev)

  /* ── Actions ── */
  const rotate = (deg: number, ids?: string[]) =>
    commit((prev) => {
      const set = new Set(ids ?? targets(prev).map((p) => p.id))
      return prev.map((p) => (set.has(p.id) ? { ...p, rotation: (((p.rotation + deg) % 360) + 360) % 360 } : p))
    })

  const remove = (ids?: string[]) => {
    const set = new Set(ids ?? [...selected])
    if (!set.size) return
    if (set.size >= pages.length) {
      toast.error('A PDF must keep at least one page.')
      return
    }
    commit((prev) => prev.filter((p) => !set.has(p.id)))
    setSelected((s) => new Set([...s].filter((id) => !set.has(id))))
    toast.success(`Deleted ${set.size} page(s)`, { action: { label: 'Undo', onClick: undo } })
  }

  const duplicate = (ids?: string[]) => {
    const set = new Set(ids ?? [...selected])
    if (!set.size) return
    commit((prev) => prev.flatMap((p) => (set.has(p.id) ? [p, { ...p, id: nid() }] : [p])))
  }

  const insertBlank = () => {
    commit((prev) => {
      // After the last selected page, else at the end.
      let at = prev.length
      if (selected.size) {
        for (let i = prev.length - 1; i >= 0; i--)
          if (selected.has(prev[i].id)) {
            at = i + 1
            break
          }
      }
      const blank: PageItem = { id: nid(), source: null, page: 0, rotation: 0 }
      return [...prev.slice(0, at), blank, ...prev.slice(at)]
    })
  }

  const reverse = () =>
    commit((prev) => {
      if (selected.size < 2) return [...prev].reverse()
      // Reverse only the selected pages, keeping them in their slots.
      const slots = prev.map((p, i) => (selected.has(p.id) ? i : -1)).filter((i) => i >= 0)
      const picked = slots.map((i) => prev[i]).reverse()
      const next = [...prev]
      slots.forEach((slot, k) => (next[slot] = picked[k]))
      return next
    })

  const handleDragEnd = (e: DragEndEvent) => {
    const { active, over } = e
    if (!over || active.id === over.id) return
    commit((prev) => {
      const from = prev.findIndex((p) => p.id === active.id)
      const to = prev.findIndex((p) => p.id === over.id)
      // Drag a page that's part of a multi-selection: move the whole selection.
      if (selected.has(String(active.id)) && selected.size > 1) {
        const moving = prev.filter((p) => selected.has(p.id))
        const rest = prev.filter((p) => !selected.has(p.id))
        const overIdx = rest.findIndex((p) => p.id === over.id)
        const insertAt = overIdx < 0 ? rest.length : to > from ? overIdx + 1 : overIdx
        return [...rest.slice(0, insertAt), ...moving, ...rest.slice(insertAt)]
      }
      return arrayMove(prev, from, to)
    })
  }

  const handleExport = async () => {
    if (!pages.length) return
    setProgress(0.02)
    try {
      const bytes = await assemblePages(
        sources.map((s) => s.file),
        pages.map(({ source, page, rotation }) => ({ source, page, rotation })),
        { onProgress: setProgress },
      )
      const name = `${outputName.trim().replace(/\.pdf$/i, '') || 'organized'}.pdf`
      downloadBlob(pdfBlob(bytes), name)
      await addHistory({
        tool: 'organize',
        title: `Organized ${pages.length} page(s)`,
        inputNames: sources.map((s) => s.file.name),
        outputNames: [name],
        outputSize: bytes.byteLength,
      })
      toast.success(`Saved ${name} (${formatBytes(bytes.byteLength)})`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed')
    } finally {
      setProgress(null)
    }
  }

  // Keyboard shortcuts
  React.useEffect(() => {
    if (!pages.length) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, [contenteditable="true"]')) return
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        redo()
      } else if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault()
        setSelected(new Set(pages.map((p) => p.id)))
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected.size) {
        e.preventDefault()
        remove()
      } else if (e.key === 'Escape') setSelected(new Set())
      else if (e.key === 'r' && !mod) rotate(e.shiftKey ? -90 : 90)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const multiSource = sources.length > 1
  const scope = selected.size ? `${selected.size} selected` : 'all pages'

  return (
    <div className="w-full space-y-5 px-4 py-6 md:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Organize Pages</h1>
          <p className="text-sm text-muted-foreground">
            Drag to reorder, rotate, delete, duplicate or insert blank pages, and combine pages from several files.
          </p>
        </div>
        {pages.length > 0 && (
          <Button variant="ghost" size="sm" onClick={reset}>
            <X className="size-4" /> Start over
          </Button>
        )}
      </div>

      {pages.length === 0 ? (
        <FileDropzone
          multiple
          accept={ACCEPTED_UNIVERSAL_FILES}
          onFiles={addFiles}
          title="Drop PDFs (or images / Word files) to organize"
          description="Pages from every file appear in one grid you can rearrange"
        />
      ) : (
        <>
          {/* Toolbar */}
          <div className="sticky top-0 z-10 -mx-1 flex flex-wrap items-center gap-1.5 rounded-xl border bg-background/90 p-2 shadow-xs backdrop-blur">
            <Button variant="ghost" size="sm" onClick={selectAll}>
              {allSelected ? <CheckSquare className="size-4" /> : <Square className="size-4" />}
              <span className="hidden sm:inline">{allSelected ? 'Clear' : 'Select all'}</span>
            </Button>
            <span className="mx-1 h-5 w-px bg-border" />
            <Tip label={`Rotate ${scope} left (Shift+R)`}>
              <Button variant="ghost" size="icon-sm" onClick={() => rotate(-90)} aria-label="Rotate left">
                <RotateCcw className="size-4" />
              </Button>
            </Tip>
            <Tip label={`Rotate ${scope} right (R)`}>
              <Button variant="ghost" size="icon-sm" onClick={() => rotate(90)} aria-label="Rotate right">
                <RotateCw className="size-4" />
              </Button>
            </Tip>
            <Tip label="Duplicate selected">
              <Button variant="ghost" size="icon-sm" disabled={!selected.size} onClick={() => duplicate()} aria-label="Duplicate">
                <Copy className="size-4" />
              </Button>
            </Tip>
            <Tip label="Delete selected (Del)">
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={!selected.size}
                onClick={() => remove()}
                aria-label="Delete"
                className="hover:text-destructive"
              >
                <Trash2 className="size-4" />
              </Button>
            </Tip>
            <Tip label={selected.size ? 'Insert blank page after selection' : 'Add blank page at the end'}>
              <Button variant="ghost" size="icon-sm" onClick={insertBlank} aria-label="Insert blank page">
                <FilePlus2 className="size-4" />
              </Button>
            </Tip>
            <Tip label={selected.size > 1 ? 'Reverse selected pages' : 'Reverse page order'}>
              <Button variant="ghost" size="icon-sm" onClick={reverse} aria-label="Reverse order">
                <ArrowDownUp className="size-4" />
              </Button>
            </Tip>
            <span className="mx-1 h-5 w-px bg-border" />
            <Tip label="Undo (Ctrl+Z)">
              <Button variant="ghost" size="icon-sm" disabled={!past.length} onClick={undo} aria-label="Undo">
                <Undo2 className="size-4" />
              </Button>
            </Tip>
            <Tip label="Redo (Ctrl+Y)">
              <Button variant="ghost" size="icon-sm" disabled={!future.length} onClick={redo} aria-label="Redo">
                <Redo2 className="size-4" />
              </Button>
            </Tip>
            <span className="mx-1 h-5 w-px bg-border" />
            <Button variant="outline" size="sm" onClick={() => addInputRef.current?.click()}>
              <Plus className="size-4" /> <span className="hidden sm:inline">Add file</span>
            </Button>
            <input
              ref={addInputRef}
              type="file"
              multiple
              accept={ACCEPTED_UNIVERSAL_FILES}
              className="sr-only"
              onChange={(e) => {
                if (e.target.files) addFiles(Array.from(e.target.files))
                e.target.value = ''
              }}
            />
            <div className="ml-auto hidden items-center gap-2 lg:flex">
              <LayoutGrid className="size-4 text-muted-foreground" />
              <Slider
                aria-label="Thumbnail size"
                className="w-28"
                min={100}
                max={260}
                step={10}
                value={[thumbSize]}
                onValueChange={([v]) => setThumbSize(v)}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="secondary">{pages.length} pages</Badge>
            {selected.size > 0 && <Badge variant="primary">{selected.size} selected</Badge>}
            {multiSource &&
              sources.map((s) => (
                <span key={s.sid} className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full" style={{ backgroundColor: `hsl(${s.hue} 70% 50%)` }} />
                  <span className="max-w-40 truncate">{s.file.name}</span>
                </span>
              ))}
            <span className="ml-auto hidden md:inline">
              Tip: <Kbd>Ctrl</Kbd>/<Kbd>Shift</Kbd>+click to multi-select, drag a selection to move it together.
            </span>
          </div>

          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={pages.map((p) => p.id)} strategy={rectSortingStrategy}>
              <div
                className="grid gap-3"
                style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${thumbSize}px, 1fr))` }}
                onClick={(e) => e.target === e.currentTarget && setSelected(new Set())}
              >
                {pages.map((p, i) => (
                  <SortablePage
                    key={p.id}
                    item={p}
                    index={i}
                    source={p.source === null ? null : sources[p.source]}
                    selected={selected.has(p.id)}
                    multiSource={multiSource}
                    onToggle={(e) => toggle(p.id, e)}
                    onRotate={(deg) => rotate(deg, [p.id])}
                    onDelete={() => remove([p.id])}
                    onDuplicate={() => duplicate([p.id])}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>

          {/* Export bar */}
          <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-3 rounded-xl border bg-background/95 p-3 shadow-lg backdrop-blur">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Input
                aria-label="Output file name"
                value={outputName}
                onChange={(e) => setOutputName(e.target.value)}
                className="max-w-xs"
              />
              <span className="text-sm text-muted-foreground">.pdf</span>
            </div>
            {progress !== null && <Progress value={progress * 100} className="w-40" />}
            <Button onClick={handleExport} disabled={progress !== null}>
              <Download className="size-4" />
              {progress !== null ? 'Building…' : `Download PDF (${pages.length} pages)`}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
