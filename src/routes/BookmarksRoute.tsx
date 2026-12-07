import * as React from 'react'
import {
  BookMarked,
  Download,
  FileText,
  Plus,
  Trash2,
  ChevronUp,
  ChevronDown,
  IndentIncrease,
  IndentDecrease,
  Wand2,
  ListOrdered,
  Eraser,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Badge } from '@/components/ui/misc'
import { Tip } from '@/components/ui/tooltip'
import { FileDropzone } from '@/components/upload/FileDropzone'
import { PageThumbnail } from '@/components/pdf-viewer/PageThumbnail'
import { getPageCount } from '@/lib/pdf/ops'
import {
  detectHeadings,
  newOutlineId,
  pageOutline,
  readOutline,
  writeOutline,
  type OutlineItem,
} from '@/lib/pdf/outline'
import { registerSource, releaseDocument } from '@/lib/pdf/render'
import { downloadBlob, pdfBlob } from '@/lib/utils/download'
import { baseName, formatBytes } from '@/lib/utils/format'
import { addHistory } from '@/lib/storage/repo'
import { cn } from '@/lib/utils/cn'

/** Flat rows are much easier to edit (indent/outdent/move) than a nested tree. */
interface Row {
  id: string
  title: string
  pageIndex: number
  level: number
}

const MAX_LEVEL = 5

function flatten(items: OutlineItem[], level = 0, out: Row[] = []): Row[] {
  for (const it of items) {
    out.push({ id: it.id, title: it.title, pageIndex: it.pageIndex, level: Math.min(level, MAX_LEVEL) })
    flatten(it.children, level + 1, out)
  }
  return out
}

function toTree(rows: Row[]): OutlineItem[] {
  const roots: OutlineItem[] = []
  const stack: { level: number; item: OutlineItem }[] = []
  for (const r of normalize(rows)) {
    const item: OutlineItem = { id: r.id, title: r.title.trim() || 'Untitled', pageIndex: r.pageIndex, children: [] }
    while (stack.length && stack[stack.length - 1].level >= r.level) stack.pop()
    if (stack.length) stack[stack.length - 1].item.children.push(item)
    else roots.push(item)
    stack.push({ level: r.level, item })
  }
  return roots
}

/** A row can be at most one level deeper than the row above it. */
function normalize(rows: Row[]): Row[] {
  let prev = -1
  return rows.map((r) => {
    const level = Math.max(0, Math.min(r.level, prev + 1))
    prev = level
    return level === r.level ? r : { ...r, level }
  })
}

export default function BookmarksRoute() {
  const [file, setFile] = React.useState<File | null>(null)
  const [sid, setSid] = React.useState<string | null>(null)
  const [pageCount, setPageCount] = React.useState(0)
  const [rows, setRows] = React.useState<Row[]>([])
  const [activeId, setActiveId] = React.useState<string | null>(null)
  const [progress, setProgress] = React.useState<number | null>(null)
  const [hadOutline, setHadOutline] = React.useState(false)

  React.useEffect(
    () => () => {
      if (sid) releaseDocument(sid).catch(() => {})
    },
    [sid],
  )

  const handleFile = async (files: File[]) => {
    const f = files[0]
    if (!f) return
    try {
      const [count, existing] = await Promise.all([getPageCount(f), readOutline(f).catch(() => [])])
      const id = `bookmarks-${Date.now().toString(36)}`
      registerSource(id, async () => ({ data: f }))
      setFile(f)
      setSid(id)
      setPageCount(count)
      const flat = flatten(existing)
      setRows(flat)
      setHadOutline(flat.length > 0)
      setActiveId(flat[0]?.id ?? null)
      if (flat.length) toast.success(`Loaded ${flat.length} existing bookmark(s)`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read PDF')
    }
  }

  const reset = () => {
    setFile(null)
    setSid(null)
    setRows([])
  }

  const update = (id: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)))

  const addRow = (after?: string, child = false) => {
    setRows((rs) => {
      const idx = after ? rs.findIndex((r) => r.id === after) : rs.length - 1
      const ref = rs[idx]
      const row: Row = {
        id: newOutlineId(),
        title: '',
        pageIndex: ref ? ref.pageIndex : 0,
        level: ref ? ref.level + (child ? 1 : 0) : 0,
      }
      // Insert after the reference row and its whole subtree.
      let at = idx + 1
      if (ref && !child) while (at < rs.length && rs[at].level > ref.level) at++
      setActiveId(row.id)
      requestAnimationFrame(() => document.getElementById(`bm-${row.id}`)?.focus())
      return normalize([...rs.slice(0, at), row, ...rs.slice(at)])
    })
  }

  const removeRow = (id: string) => {
    setRows((rs) => {
      const idx = rs.findIndex((r) => r.id === id)
      if (idx < 0) return rs
      // Promote children one level so they aren't lost.
      const lvl = rs[idx].level
      const next = [...rs]
      for (let i = idx + 1; i < next.length && next[i].level > lvl; i++) next[i] = { ...next[i], level: next[i].level - 1 }
      next.splice(idx, 1)
      return normalize(next)
    })
  }

  const move = (id: string, dir: -1 | 1) =>
    setRows((rs) => {
      const i = rs.findIndex((r) => r.id === id)
      const j = i + dir
      if (i < 0 || j < 0 || j >= rs.length) return rs
      const next = [...rs]
      ;[next[i], next[j]] = [next[j], next[i]]
      return normalize(next)
    })

  const indent = (id: string, delta: number) =>
    setRows((rs) => normalize(rs.map((r) => (r.id === id ? { ...r, level: Math.max(0, Math.min(MAX_LEVEL, r.level + delta)) } : r))))

  const runDetect = async () => {
    if (!file) return
    setProgress(0)
    try {
      const found = await detectHeadings(file, { onProgress: setProgress })
      if (!found.length) {
        toast.info('No headings found. The PDF may be scanned. Try “One per page” or run OCR first.')
        return
      }
      const flat = flatten(found)
      setRows(flat)
      setActiveId(flat[0].id)
      toast.success(`Found ${flat.length} heading(s). Review them, then download.`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Detection failed')
    } finally {
      setProgress(null)
    }
  }

  const handleDownload = async () => {
    if (!file) return
    setProgress(0.3)
    try {
      const tree = toTree(rows)
      const bytes = await writeOutline(file, tree)
      const name = `${baseName(file.name)}-bookmarked.pdf`
      downloadBlob(pdfBlob(bytes), name)
      await addHistory({
        tool: 'bookmarks',
        title: rows.length ? `Saved ${rows.length} bookmark(s)` : 'Removed bookmarks',
        inputNames: [file.name],
        outputNames: [name],
        outputSize: bytes.byteLength,
      })
      toast.success(`Saved ${name} (${formatBytes(bytes.byteLength)})`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save bookmarks')
    } finally {
      setProgress(null)
    }
  }

  const active = rows.find((r) => r.id === activeId) ?? null

  return (
    <div className="w-full space-y-6 px-4 py-6 md:px-6 lg:px-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Bookmarks &amp; Table of Contents</h1>
        <p className="text-sm text-muted-foreground">
          Add, edit or auto-generate clickable bookmarks so readers can jump around long PDFs: theses, reports, e-books.
        </p>
      </div>

      {!file ? (
        <FileDropzone onFiles={handleFile} title="Drop a PDF to edit its bookmarks" />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <Card>
            <CardHeader className="space-y-3">
              <div className="flex items-start gap-3">
                <FileText className="mt-0.5 size-5 shrink-0 text-primary" />
                <div className="min-w-0 flex-1">
                  <CardTitle className="truncate text-base">{file.name}</CardTitle>
                  <CardDescription>
                    {pageCount} page(s) · {rows.length} bookmark(s)
                    {hadOutline && ' · loaded from file'}
                  </CardDescription>
                </div>
                <Button variant="ghost" size="xs" onClick={reset}>
                  Change file
                </Button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button variant="outline" size="sm" onClick={runDetect} disabled={progress !== null}>
                  <Wand2 className="size-4" /> Auto-detect headings
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const flat = flatten(pageOutline(pageCount))
                    setRows(flat)
                    setActiveId(flat[0]?.id ?? null)
                  }}
                >
                  <ListOrdered className="size-4" /> One per page
                </Button>
                <Button variant="outline" size="sm" onClick={() => addRow(rows[rows.length - 1]?.id)}>
                  <Plus className="size-4" /> Add bookmark
                </Button>
                {rows.length > 0 && (
                  <Button variant="ghost" size="sm" onClick={() => setRows([])}>
                    <Eraser className="size-4" /> Clear all
                  </Button>
                )}
              </div>
              {progress !== null && <Progress value={progress * 100} />}
            </CardHeader>
            <CardContent>
              {rows.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed py-12 text-center">
                  <BookMarked className="size-8 text-muted-foreground" />
                  <p className="max-w-sm text-sm text-muted-foreground">
                    No bookmarks yet. Auto-detect headings from the text, or add them by hand.
                    {hadOutline && ' Downloading now will remove all bookmarks.'}
                  </p>
                </div>
              ) : (
                <ol className="space-y-1" aria-label="Bookmarks">
                  {rows.map((r, i) => (
                    <li
                      key={r.id}
                      onClick={() => setActiveId(r.id)}
                      className={cn(
                        'group flex items-center gap-1.5 rounded-lg border py-1 pr-1 transition-colors',
                        activeId === r.id ? 'border-primary/40 bg-primary/5' : 'border-transparent hover:bg-secondary/50',
                      )}
                      style={{ paddingLeft: 6 + r.level * 22 }}
                    >
                      <span className="w-4 shrink-0 text-center text-[11px] text-muted-foreground">
                        {r.level === 0 ? '•' : '◦'}
                      </span>
                      <Input
                        id={`bm-${r.id}`}
                        aria-label={`Bookmark ${i + 1} title`}
                        value={r.title}
                        placeholder="Bookmark title"
                        onFocus={() => setActiveId(r.id)}
                        onChange={(e) => update(r.id, { title: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            addRow(r.id)
                          } else if (e.key === 'Tab') {
                            e.preventDefault()
                            indent(r.id, e.shiftKey ? -1 : 1)
                          }
                        }}
                        className="h-8 min-w-0 flex-1"
                      />
                      <div className="flex shrink-0 items-center gap-1">
                        <span className="text-xs text-muted-foreground">p.</span>
                        <Input
                          aria-label={`Bookmark ${i + 1} page`}
                          type="number"
                          min={1}
                          max={pageCount}
                          value={r.pageIndex + 1}
                          onFocus={() => setActiveId(r.id)}
                          onChange={(e) =>
                            update(r.id, {
                              pageIndex: Math.max(0, Math.min(pageCount - 1, (Number(e.target.value) || 1) - 1)),
                            })
                          }
                          className="h-8 w-16"
                        />
                      </div>
                      <div className="flex shrink-0 opacity-60 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                        {[
                          { l: 'Outdent (Shift+Tab)', i: IndentDecrease, f: () => indent(r.id, -1), d: r.level === 0 },
                          { l: 'Indent (Tab)', i: IndentIncrease, f: () => indent(r.id, 1), d: i === 0 },
                          { l: 'Move up', i: ChevronUp, f: () => move(r.id, -1), d: i === 0 },
                          { l: 'Move down', i: ChevronDown, f: () => move(r.id, 1), d: i === rows.length - 1 },
                          { l: 'Add sub-bookmark', i: Plus, f: () => addRow(r.id, true), d: false },
                          { l: 'Delete', i: Trash2, f: () => removeRow(r.id), d: false },
                        ].map((a) => (
                          <Tip key={a.l} label={a.l}>
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              aria-label={`${a.l}: bookmark ${i + 1}`}
                              disabled={a.d}
                              onClick={(e) => {
                                e.stopPropagation()
                                a.f()
                              }}
                            >
                              <a.i className="size-3.5" />
                            </Button>
                          </Tip>
                        ))}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
              <p className="mt-3 text-xs text-muted-foreground">
                Tip: press <b>Enter</b> for a new bookmark, <b>Tab</b> / <b>Shift+Tab</b> to nest or un-nest.
              </p>
            </CardContent>
          </Card>

          <div className="space-y-4 lg:sticky lg:top-4 lg:self-start">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Preview</CardTitle>
                <CardDescription className="truncate">
                  {active ? `“${active.title || 'Untitled'}” → page ${active.pageIndex + 1}` : 'Select a bookmark'}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <PageThumbnail sourceId={sid} sourcePageIndex={active?.pageIndex ?? 0} priority={1} />
              </CardContent>
            </Card>
            <Button className="w-full" onClick={handleDownload} disabled={progress !== null}>
              <Download className="size-4" />
              {rows.length ? 'Download with bookmarks' : 'Download without bookmarks'}
            </Button>
            {rows.length > 0 && (
              <p className="text-center text-xs text-muted-foreground">
                <Badge variant="secondary">{rows.length}</Badge> bookmarks · the sidebar opens automatically in most readers
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
