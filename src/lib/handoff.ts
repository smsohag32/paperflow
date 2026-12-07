import * as React from 'react'

/**
 * Passing files between tools without a download/re-upload round trip.
 *
 * - `handoff(files, route)` parks files for the tool at `route`; that tool's
 *   FileDropzone picks them up on mount (see takeHandoff).
 * - `recordOutput(blob, name)` is called by downloadBlob for every PDF a tool
 *   produces, which powers the global "Continue with…" card.
 */

interface Pending {
  files: File[]
  route: string
  at: number
}

let pending: Pending | null = null
const PENDING_TTL = 2 * 60 * 1000

export function handoff(files: File[], route: string) {
  pending = { files, route: route.split('?')[0], at: Date.now() }
}

export function hasHandoff(route: string) {
  return !!pending && pending.route === route && Date.now() - pending.at < PENDING_TTL
}

/** Does `file` satisfy an <input accept> string? */
export function matchesAccept(file: File, accept: string | undefined): boolean {
  if (!accept) return true
  const name = file.name.toLowerCase()
  const type = (file.type || '').toLowerCase()
  return accept
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
    .some((tok) => {
      if (tok.startsWith('.')) return name.endsWith(tok)
      if (tok.endsWith('/*')) return type.startsWith(tok.slice(0, -1))
      return type === tok
    })
}

/**
 * Called by FileDropzone when it mounts. Returns the parked files if they are
 * meant for this route and fit this dropzone, consuming them.
 */
export function takeHandoff(route: string, accept?: string, multiple = false): File[] | null {
  if (!hasHandoff(route) || !pending) return null
  const fit = pending.files.filter((f) => matchesAccept(f, accept))
  if (!fit.length) return null
  pending = null
  return multiple ? fit : [fit[0]]
}

/* ───────────────────────── Last output ───────────────────────── */

export interface LastOutput {
  file: File
  /** Route of the tool that produced it. */
  from: string
  at: number
}

let last: LastOutput | null = null
const listeners = new Set<() => void>()

export function recordOutput(blob: Blob, name: string) {
  const isPdf = blob.type === 'application/pdf' || name.toLowerCase().endsWith('.pdf')
  if (!isPdf) return
  last = {
    file: new File([blob], name, { type: 'application/pdf', lastModified: Date.now() }),
    from: typeof window !== 'undefined' ? window.location.pathname : '',
    at: Date.now(),
  }
  listeners.forEach((l) => l())
}

export function clearLastOutput() {
  last = null
  listeners.forEach((l) => l())
}

export function useLastOutput(): LastOutput | null {
  return React.useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => last,
    () => null,
  )
}

/* ───────────────────────── Tool suggestions ───────────────────────── */

export type FileKind = 'pdf' | 'image' | 'docx' | 'markdown' | 'latex' | 'other'

export function fileKind(file: File): FileKind {
  const n = file.name.toLowerCase()
  if (file.type === 'application/pdf' || n.endsWith('.pdf')) return 'pdf'
  if (file.type.startsWith('image/')) return 'image'
  if (n.endsWith('.docx')) return 'docx'
  if (n.endsWith('.md') || n.endsWith('.markdown')) return 'markdown'
  if (n.endsWith('.tex')) return 'latex'
  return 'other'
}

/** Tool ids (from TOOLS) that make sense for a set of files, best first. */
export function suggestTools(files: File[]): string[] {
  const kinds = new Set(files.map(fileKind))
  const many = files.length > 1
  if (kinds.size === 1 && kinds.has('image')) return ['scan', 'convert', 'enhance', 'ocr', 'workflows']
  if (kinds.size === 1 && kinds.has('markdown')) return ['markdown', 'convert', 'workspace']
  if (kinds.size === 1 && kinds.has('docx')) return ['convert', 'workspace', 'translate']
  if (kinds.size === 1 && kinds.has('latex')) return ['latex']
  if (kinds.has('pdf') && many) return ['merge', 'workflows', 'organize', 'compress', 'compare', 'workspace']
  return [
    'workspace',
    'compress',
    'organize',
    'sign',
    'forms',
    'protect',
    'split',
    'ocr',
    'convert',
    'translate',
    'ai',
    'workflows',
    'bookmarks',
    'merge',
  ]
}

/** What to offer right after a tool produced a PDF. */
export function nextStepsAfter(fromRoute: string): string[] {
  const base = ['compress', 'protect', 'sign', 'organize', 'merge', 'workspace', 'ocr', 'bookmarks', 'forms', 'split', 'convert']
  return base.filter((id) => `/${id}` !== fromRoute)
}

/** Keeps hooks deterministic for code that only wants a stable callback. */
export function useHandoffNavigate(navigate: (to: string) => void) {
  return React.useCallback(
    (files: File[], route: string) => {
      handoff(files, route)
      navigate(route)
    },
    [navigate],
  )
}
