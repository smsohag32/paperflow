export type LatexCompilerEngine = 'pdflatex' | 'xelatex' | 'lualatex' | 'latex'
export type LatexCompileBackend = 'builtin' | 'wasm' | 'server'
export type LatexEditorMode = 'code' | 'visual'
export type LatexLayoutMode = 'split' | 'editor' | 'pdf'
export type LatexKeybinding = 'default' | 'vim' | 'emacs'
export type LatexRole = 'owner' | 'editor' | 'reviewer' | 'viewer'
export type LatexAiPolicy = 'local' | 'endpoint' | 'disabled'

export interface LatexProjectSettings {
  compiler: LatexCompilerEngine
  backend: LatexCompileBackend
  mainFile: string
  texLiveVersion: '2025' | '2024' | '2023'
  autoCompile: boolean
  draftMode: boolean
  spellCheck: boolean
  fontSize: number
  tabSize: number
  wordWrap: boolean
  keybinding: LatexKeybinding
  compileTimeoutSec: number
  serverUrl: string
  serverToken: string
  aiPolicy: LatexAiPolicy
  aiEndpointUrl: string
  aiEndpointModel: string
  aiEndpointKey: string
}

export interface LatexProject {
  id: string
  name: string
  description?: string
  workspace: string
  tags: string[]
  starred?: boolean
  archived?: boolean
  createdAt: number
  updatedAt: number
  settings: LatexProjectSettings
  github?: {
    repo: string
    branch: string
    token?: string
    lastSyncAt?: number
  }
  zotero?: {
    userId: string
    apiKey?: string
    collectionKey?: string
    lastSyncAt?: number
  }
  dropbox?: {
    folderPath: string
    accessToken?: string
    lastSyncAt?: number
  }
}

export type LatexFileKind = 'tex' | 'bib' | 'cls' | 'sty' | 'image' | 'pdf' | 'font' | 'other'

export interface LatexFileNode {
  id: string
  projectId: string
  /** Forward-slash relative path, e.g. "main.tex" or "sections/intro.tex" */
  path: string
  isFolder: boolean
  kind: LatexFileKind
  mimeType: string
  /** UTF-8 text content for text files */
  content?: string
  /** Binary payload for images/PDFs/fonts */
  blob?: Blob
  size: number
  updatedAt: number
}

export interface LatexOutlineItem {
  id: string
  title: string
  command: 'part' | 'chapter' | 'section' | 'subsection' | 'subsubsection' | 'paragraph'
  level: number
  filePath: string
  line: number
  starred: boolean
}

export interface LatexDiagnostic {
  id: string
  severity: 'error' | 'warning' | 'info'
  filePath: string
  line: number
  column?: number
  message: string
  raw?: string
  rule?: string
}

export interface LatexSyncBlock {
  id: string
  filePath: string
  startLine: number
  endLine: number
  page: number
  /** Normalized 0..1 vertical position on the page */
  yRatio: number
  textPreview: string
}

export interface LatexCompileResult {
  success: boolean
  engine: LatexCompilerEngine
  backend: LatexCompileBackend
  durationMs: number
  pdfBlob?: Blob
  pdfUrl?: string
  pageCount: number
  diagnostics: LatexDiagnostic[]
  rawLog: string
  auxFiles: { name: string; content: string }[]
  syncMap: LatexSyncBlock[]
  compiledAt: number
}

export interface LatexSnapshot {
  id: string
  projectId: string
  label?: string
  author: string
  createdAt: number
  summary: string
  /** Map of filePath -> text content */
  files: Record<string, string>
}

export interface LatexTrackedChange {
  id: string
  projectId: string
  filePath: string
  type: 'insert' | 'delete'
  line: number
  from: number
  to: number
  text: string
  author: string
  color: string
  createdAt: number
  status: 'pending' | 'accepted' | 'rejected'
}

export interface LatexCommentReply {
  id: string
  author: string
  color: string
  body: string
  createdAt: number
}

export interface LatexCommentThread {
  id: string
  projectId: string
  filePath: string
  line: number
  quote: string
  author: string
  color: string
  body: string
  createdAt: number
  resolved: boolean
  replies: LatexCommentReply[]
}

export interface LatexCollaborator {
  id: string
  name: string
  email: string
  role: LatexRole
  color: string
  online?: boolean
  cursorFile?: string
  cursorLine?: number
}

export interface LatexAuditEvent {
  id: string
  projectId: string
  actor: string
  action: string
  detail: string
  at: number
}

export interface BibEntry {
  key: string
  type: string
  title: string
  author: string
  year: string
  venue: string
  doi?: string
  url?: string
  raw: string
  filePath: string
  line: number
}

export const DEFAULT_LATEX_SETTINGS: LatexProjectSettings = {
  compiler: 'pdflatex',
  backend: 'builtin',
  mainFile: 'main.tex',
  texLiveVersion: '2025',
  autoCompile: true,
  draftMode: false,
  spellCheck: true,
  fontSize: 13.5,
  tabSize: 2,
  wordWrap: true,
  keybinding: 'default',
  compileTimeoutSec: 240,
  serverUrl: '',
  serverToken: '',
  aiPolicy: 'local',
  aiEndpointUrl: 'http://localhost:11434/v1',
  aiEndpointModel: 'qwen2.5:3b',
  aiEndpointKey: '',
}
