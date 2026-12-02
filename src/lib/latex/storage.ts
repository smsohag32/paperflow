import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate'
import { getDB, safeWrite } from '@/lib/storage/db'
import { uid } from '@/lib/utils/id'
import { inferLatexFileKind, inferMimeType, isTextLatexFile } from './ast'
import { LATEX_TEMPLATES, type LatexTemplateSpec } from './templates'
import {
  DEFAULT_LATEX_SETTINGS,
  type LatexAuditEvent,
  type LatexCommentThread,
  type LatexFileNode,
  type LatexProject,
  type LatexSnapshot,
  type LatexTrackedChange,
} from '@/types/latex'

export async function listLatexProjects(): Promise<LatexProject[]> {
  const db = await getDB()
  const all = await db.getAll('latexProjects')
  return all.sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function getLatexProject(id: string): Promise<LatexProject | undefined> {
  const db = await getDB()
  return db.get('latexProjects', id)
}

export async function saveLatexProject(project: LatexProject): Promise<void> {
  const db = await getDB()
  await safeWrite(() => db.put('latexProjects', { ...project, updatedAt: Date.now() }))
}

export async function deleteLatexProject(projectId: string): Promise<void> {
  const db = await getDB()
  const tx = db.transaction(
    ['latexProjects', 'latexFiles', 'latexSnapshots', 'latexComments', 'latexChanges', 'latexAudit'],
    'readwrite',
  )
  await tx.objectStore('latexProjects').delete(projectId)
  const stores = ['latexFiles', 'latexSnapshots', 'latexComments', 'latexChanges', 'latexAudit'] as const
  for (const storeName of stores) {
    const keys = await tx.objectStore(storeName).index('byProject').getAllKeys(projectId)
    for (const k of keys) await tx.objectStore(storeName).delete(k)
  }
  await tx.done
}

export async function listProjectFiles(projectId: string): Promise<LatexFileNode[]> {
  const db = await getDB()
  const files = await db.getAllFromIndex('latexFiles', 'byProject', projectId)
  return files.sort((a, b) => {
    if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1
    return a.path.localeCompare(b.path)
  })
}

export async function saveProjectFile(file: LatexFileNode): Promise<void> {
  const db = await getDB()
  await safeWrite(() => db.put('latexFiles', { ...file, updatedAt: Date.now() }))
}

export async function deleteProjectFile(fileId: string): Promise<void> {
  const db = await getDB()
  await db.delete('latexFiles', fileId)
}

export async function createProjectFromTemplate(
  template: LatexTemplateSpec,
  customName?: string,
  workspace = 'Personal Workspace',
): Promise<{ project: LatexProject; files: LatexFileNode[] }> {
  const now = Date.now()
  const project: LatexProject = {
    id: uid('ltx'),
    name: customName?.trim() || template.name,
    description: template.description,
    workspace,
    tags: [...template.tags],
    createdAt: now,
    updatedAt: now,
    settings: {
      ...DEFAULT_LATEX_SETTINGS,
      compiler: template.compiler,
      mainFile: template.mainFile,
    },
  }
  await saveLatexProject(project)

  const createdFolders = new Set<string>()
  const nodes: LatexFileNode[] = []

  for (const f of template.files) {
    const parts = f.path.split('/')
    for (let i = 1; i < parts.length; i++) {
      const folderPath = parts.slice(0, i).join('/')
      if (!createdFolders.has(folderPath)) {
        createdFolders.add(folderPath)
        const folderNode: LatexFileNode = {
          id: uid('lxf'),
          projectId: project.id,
          path: folderPath,
          isFolder: true,
          kind: 'other',
          mimeType: 'inode/directory',
          size: 0,
          updatedAt: now,
        }
        await saveProjectFile(folderNode)
        nodes.push(folderNode)
      }
    }

    const kind = inferLatexFileKind(f.path)
    const node: LatexFileNode = {
      id: uid('lxf'),
      projectId: project.id,
      path: f.path,
      isFolder: false,
      kind,
      mimeType: inferMimeType(f.path),
      content: f.content,
      size: new Blob([f.content]).size,
      updatedAt: now,
    }
    await saveProjectFile(node)
    nodes.push(node)
  }

  await createProjectSnapshot(project.id, nodes, 'Initial template created', 'v1.0 Initial')
  await logAuditEvent(project.id, 'You', 'project.create', `Created from template "${template.name}"`)

  return { project, files: nodes }
}

export async function ensureStarterProject(): Promise<LatexProject[]> {
  const existing = await listLatexProjects()
  if (existing.length > 0) return existing
  const hipster = LATEX_TEMPLATES[0]
  await createProjectFromTemplate(hipster, 'Simple Hipster CV', 'Personal Workspace')
  return listLatexProjects()
}

export async function createTextFile(projectId: string, path: string, content = ''): Promise<LatexFileNode> {
  const cleanPath = path.replace(/^\/+|\/+$/g, '')
  const kind = inferLatexFileKind(cleanPath)
  const node: LatexFileNode = {
    id: uid('lxf'),
    projectId,
    path: cleanPath,
    isFolder: false,
    kind,
    mimeType: inferMimeType(cleanPath),
    content,
    size: new Blob([content]).size,
    updatedAt: Date.now(),
  }
  await saveProjectFile(node)
  return node
}

export async function createFolderNode(projectId: string, path: string): Promise<LatexFileNode> {
  const cleanPath = path.replace(/^\/+|\/+$/g, '')
  const node: LatexFileNode = {
    id: uid('lxf'),
    projectId,
    path: cleanPath,
    isFolder: true,
    kind: 'other',
    mimeType: 'inode/directory',
    size: 0,
    updatedAt: Date.now(),
  }
  await saveProjectFile(node)
  return node
}

export async function importUploadedFiles(projectId: string, fileList: File[], prefix = ''): Promise<LatexFileNode[]> {
  const created: LatexFileNode[] = []
  for (const file of fileList) {
    if (file.name.toLowerCase().endsWith('.zip')) {
      const buf = new Uint8Array(await file.arrayBuffer())
      const unzipped = unzipSync(buf)
      for (const [entryPath, bytes] of Object.entries(unzipped)) {
        if (!entryPath || entryPath.endsWith('/') || entryPath.startsWith('__MACOSX/')) continue
        const clean = (prefix ? `${prefix}/${entryPath}` : entryPath).replace(/^\/+/, '')
        const kind = inferLatexFileKind(clean)
        const text = isTextLatexFile(kind) ? strFromU8(bytes) : undefined
        const node: LatexFileNode = {
          id: uid('lxf'),
          projectId,
          path: clean,
          isFolder: false,
          kind,
          mimeType: inferMimeType(clean),
          content: text,
          blob: text === undefined ? new Blob([bytes.slice()], { type: inferMimeType(clean) }) : undefined,
          size: bytes.byteLength,
          updatedAt: Date.now(),
        }
        await saveProjectFile(node)
        created.push(node)
      }
      continue
    }

    const clean = (prefix ? `${prefix}/${file.name}` : file.name).replace(/^\/+/, '')
    const kind = inferLatexFileKind(clean)
    const text = isTextLatexFile(kind) ? await file.text() : undefined
    const node: LatexFileNode = {
      id: uid('lxf'),
      projectId,
      path: clean,
      isFolder: false,
      kind,
      mimeType: file.type || inferMimeType(clean),
      content: text,
      blob: text === undefined ? file : undefined,
      size: file.size,
      updatedAt: Date.now(),
    }
    await saveProjectFile(node)
    created.push(node)
  }
  return created
}

export async function exportProjectZip(project: LatexProject, files: LatexFileNode[]): Promise<Blob> {
  const archive: Record<string, Uint8Array> = {}
  for (const f of files) {
    if (f.isFolder) continue
    if (f.content !== undefined) {
      archive[f.path] = strToU8(f.content)
    } else if (f.blob) {
      archive[f.path] = new Uint8Array(await f.blob.arrayBuffer())
    }
  }
  archive['.paperflow-latex.json'] = strToU8(JSON.stringify(project, null, 2))
  const zipped = zipSync(archive, { level: 6 })
  return new Blob([zipped.slice()], { type: 'application/zip' })
}

/* ───────────────────────── Version History ───────────────────────── */

export async function listProjectSnapshots(projectId: string): Promise<LatexSnapshot[]> {
  const db = await getDB()
  const snaps = await db.getAllFromIndex('latexSnapshots', 'byProject', projectId)
  return snaps.sort((a, b) => b.createdAt - a.createdAt)
}

export async function createProjectSnapshot(
  projectId: string,
  files: LatexFileNode[],
  summary: string,
  label?: string,
  author = 'You',
): Promise<LatexSnapshot> {
  const fileMap: Record<string, string> = {}
  for (const f of files) {
    if (!f.isFolder && f.content !== undefined) {
      fileMap[f.path] = f.content
    }
  }
  const snap: LatexSnapshot = {
    id: uid('snap'),
    projectId,
    label,
    author,
    createdAt: Date.now(),
    summary,
    files: fileMap,
  }
  const db = await getDB()
  await safeWrite(() => db.put('latexSnapshots', snap))
  return snap
}

export async function labelProjectSnapshot(snapshot: LatexSnapshot, label: string): Promise<void> {
  const db = await getDB()
  await safeWrite(() => db.put('latexSnapshots', { ...snapshot, label: label.trim() || undefined }))
}

/* ───────────────────────── Comments & Track Changes ───────────────────────── */

export async function listProjectComments(projectId: string): Promise<LatexCommentThread[]> {
  const db = await getDB()
  const items = await db.getAllFromIndex('latexComments', 'byProject', projectId)
  return items.sort((a, b) => b.createdAt - a.createdAt)
}

export async function saveProjectComment(thread: LatexCommentThread): Promise<void> {
  const db = await getDB()
  await safeWrite(() => db.put('latexComments', thread))
}

export async function deleteProjectComment(id: string): Promise<void> {
  const db = await getDB()
  await db.delete('latexComments', id)
}

export async function listTrackedChanges(projectId: string): Promise<LatexTrackedChange[]> {
  const db = await getDB()
  const items = await db.getAllFromIndex('latexChanges', 'byProject', projectId)
  return items.sort((a, b) => b.createdAt - a.createdAt)
}

export async function saveTrackedChange(change: LatexTrackedChange): Promise<void> {
  const db = await getDB()
  await safeWrite(() => db.put('latexChanges', change))
}

/* ───────────────────────── Enterprise Audit Log ───────────────────────── */

export async function listAuditEvents(projectId: string): Promise<LatexAuditEvent[]> {
  const db = await getDB()
  const events = await db.getAllFromIndex('latexAudit', 'byProject', projectId)
  return events.sort((a, b) => b.at - a.at)
}

export async function logAuditEvent(
  projectId: string,
  actor: string,
  action: string,
  detail: string,
): Promise<LatexAuditEvent> {
  const ev: LatexAuditEvent = {
    id: uid('aud'),
    projectId,
    actor,
    action,
    detail,
    at: Date.now(),
  }
  const db = await getDB()
  await safeWrite(() => db.put('latexAudit', ev))
  return ev
}
