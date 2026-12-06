import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { toast } from 'sonner'
import type { LibraryFile, ProcessingHistoryEntry } from '@/types/common'
import type {
  LatexAuditEvent,
  LatexCommentThread,
  LatexFileNode,
  LatexProject,
  LatexSnapshot,
  LatexTrackedChange,
} from '@/types/latex'

/**
 * Single IndexedDB database for all large/binary local data.
 * Nothing in here ever leaves the device.
 */
export interface PaperflowDB extends DBSchema {
  files: { key: string; value: LibraryFile; indexes: { byOpened: number } }
  blobs: { key: string; value: Blob }
  previews: { key: string; value: Blob }
  projects: { key: string; value: StoredProject; indexes: { byUpdated: number } }
  assets: { key: string; value: Blob }
  signatures: { key: string; value: StoredSignature }
  outputs: { key: string; value: StoredOutput }
  history: { key: number; value: ProcessingHistoryEntry }
  kv: { key: string; value: unknown }
  latexProjects: { key: string; value: LatexProject; indexes: { byUpdated: number } }
  latexFiles: { key: string; value: LatexFileNode; indexes: { byProject: string } }
  latexSnapshots: { key: string; value: LatexSnapshot; indexes: { byProject: string } }
  latexComments: { key: string; value: LatexCommentThread; indexes: { byProject: string } }
  latexChanges: { key: string; value: LatexTrackedChange; indexes: { byProject: string } }
  latexAudit: { key: string; value: LatexAuditEvent; indexes: { byProject: string } }
}

export interface StoredProject {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  /** Serialized workspace document (JSON-safe) */
  doc: unknown
  pageCount: number
}

export interface StoredSignature {
  id: string
  name: string
  kind: 'signature' | 'initials' | 'stamp'
  blob: Blob
  width: number
  height: number
  createdAt: number
}

export interface StoredOutput {
  id: string
  name: string
  blob: Blob
  createdAt: number
  jobId?: string
}

const DB_NAME = 'paperflow'
const DB_VERSION = 2
/** If the browser hasn't opened storage by then, fail with a clear message instead of hanging the UI. */
const OPEN_TIMEOUT_MS = 10_000
let dbPromise: Promise<IDBPDatabase<PaperflowDB>> | null = null

/** Browser storage (IndexedDB) can't be opened: blocked by another tab, disabled, or broken. */
export class StorageUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StorageUnavailableError'
  }
}

export function getDB() {
  if (!dbPromise) {
    let timer: ReturnType<typeof setTimeout> | undefined
    const opening = openDB<PaperflowDB>(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          const files = db.createObjectStore('files', { keyPath: 'id' })
          files.createIndex('byOpened', 'lastOpenedAt')
          db.createObjectStore('blobs')
          db.createObjectStore('previews')
          const projects = db.createObjectStore('projects', { keyPath: 'id' })
          projects.createIndex('byUpdated', 'updatedAt')
          db.createObjectStore('assets')
          db.createObjectStore('signatures', { keyPath: 'id' })
          db.createObjectStore('outputs', { keyPath: 'id' })
          db.createObjectStore('history', { keyPath: 'id', autoIncrement: true })
          db.createObjectStore('kv')
        }
        if (oldVersion < 2) {
          if (!db.objectStoreNames.contains('latexProjects')) {
            const lp = db.createObjectStore('latexProjects', { keyPath: 'id' })
            lp.createIndex('byUpdated', 'updatedAt')
          }
          if (!db.objectStoreNames.contains('latexFiles')) {
            const lf = db.createObjectStore('latexFiles', { keyPath: 'id' })
            lf.createIndex('byProject', 'projectId')
          }
          if (!db.objectStoreNames.contains('latexSnapshots')) {
            const ls = db.createObjectStore('latexSnapshots', { keyPath: 'id' })
            ls.createIndex('byProject', 'projectId')
          }
          if (!db.objectStoreNames.contains('latexComments')) {
            const lc = db.createObjectStore('latexComments', { keyPath: 'id' })
            lc.createIndex('byProject', 'projectId')
          }
          if (!db.objectStoreNames.contains('latexChanges')) {
            const lch = db.createObjectStore('latexChanges', { keyPath: 'id' })
            lch.createIndex('byProject', 'projectId')
          }
          if (!db.objectStoreNames.contains('latexAudit')) {
            const la = db.createObjectStore('latexAudit', { keyPath: 'id' })
            la.createIndex('byProject', 'projectId')
          }
        }
      },
      // A newer storage version is waiting for an older PaperFlow tab to let go.
      blocked() {
        console.warn('[paperflow] database upgrade blocked by another tab')
        toast.warning('PaperFlow is open in another tab', {
          id: 'pf-db-blocked',
          description: 'Close the other PaperFlow tabs (or reload them) to finish updating local storage.',
          duration: Infinity,
        })
      },
      // This tab is the old one: release the connection so the newer tab can upgrade.
      blocking() {
        void opening.then((db) => db.close())
        dbPromise = null
      },
      // The browser closed the connection unexpectedly (e.g. storage cleared): reopen on next use.
      terminated() {
        dbPromise = null
      },
    })
    opening.then(
      () => toast.dismiss('pf-db-blocked'),
      () => {},
    )
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () =>
          reject(
            new StorageUnavailableError(
              'Browser storage is not responding. Close other PaperFlow tabs, then reload. Private windows or strict privacy settings can also block storage.',
            ),
          ),
        OPEN_TIMEOUT_MS,
      )
    })
    dbPromise = Promise.race([opening, timeout])
      .finally(() => clearTimeout(timer))
      .catch((err) => {
        dbPromise = null // let the next call retry
        throw err instanceof StorageUnavailableError
          ? err
          : new StorageUnavailableError(
              `Browser storage is unavailable (${err instanceof Error ? err.message : String(err)}). Private windows or strict privacy settings can block it.`,
            )
      })
  }
  return dbPromise
}

export class StorageQuotaError extends Error {
  constructor() {
    super('Your browser storage is full. Free up space in Settings → Privacy & data.')
    this.name = 'StorageQuotaError'
  }
}

/** Wraps IDB writes and converts quota errors into a friendly error. */
export async function safeWrite<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    if (err instanceof DOMException && (err.name === 'QuotaExceededError' || err.code === 22)) {
      throw new StorageQuotaError()
    }
    throw err
  }
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  const db = await getDB()
  return (await db.get('kv', key)) as T | undefined
}

export async function kvSet(key: string, value: unknown) {
  const db = await getDB()
  await safeWrite(() => db.put('kv', value, key))
}

export async function kvDelete(key: string) {
  const db = await getDB()
  await db.delete('kv', key)
}

export async function estimateStorage(): Promise<{ usage: number; quota: number } | null> {
  if (!navigator.storage?.estimate) return null
  const e = await navigator.storage.estimate()
  return { usage: e.usage ?? 0, quota: e.quota ?? 0 }
}

/** Ask the browser to not evict our data under storage pressure (best effort). */
export async function requestPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist()
    }
  } catch {
    /* ignore */
  }
}
