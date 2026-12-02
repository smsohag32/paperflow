import type { LatexFileNode } from '@/types/latex'

/** 1-Click DOI / arXiv / ISBN -> BibTeX fetcher (CrossRef + arXiv public APIs) */
export async function fetchBibtexByIdentifier(rawInput: string): Promise<string> {
  const input = rawInput.trim()
  if (!input) throw new Error('Enter a DOI (e.g. 10.1145/3290605.3300233) or arXiv ID (e.g. 1706.03762).')

  // arXiv ID pattern: 1706.03762 or arXiv:1706.03762
  const arxivMatch = input.match(/^(?:arxiv:)?(\d{4}\.\d{4,5}(?:v\d+)?)$/i)
  if (arxivMatch) {
    const id = arxivMatch[1]
    const resp = await fetch(`https://export.arxiv.org/api/query?id_list=${encodeURIComponent(id)}`)
    if (!resp.ok) throw new Error(`arXiv lookup failed (HTTP ${resp.status})`)
    const xml = await resp.text()
    const title = xml.match(/<entry>[\s\S]*?<title>([\s\S]*?)<\/title>/)?.[1]?.replace(/\s+/g, ' ').trim() || id
    const authors = Array.from(xml.matchAll(/<author>\s*<name>([^<]+)<\/name>/g))
      .map((m) => m[1].trim())
      .join(' and ')
    const published = xml.match(/<published>(\d{4})/)?.[1] || String(new Date().getFullYear())
    const key = `${(authors.split(' ')[0] || 'arxiv').toLowerCase().replace(/[^a-z]/g, '')}${published}_${id.replace('.', '_')}`
    return `@misc{${key},
  title         = {${title}},
  author        = {${authors || 'Unknown'}},
  year          = {${published}},
  eprint        = {${id}},
  archivePrefix = {arXiv},
  url           = {https://arxiv.org/abs/${id}}
}`
  }

  // DOI lookup via CrossRef content negotiation
  const cleanDoi = input.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
  const resp = await fetch(`https://api.crossref.org/works/${encodeURIComponent(cleanDoi)}/transform/application/x-bibtex`)
  if (!resp.ok) {
    throw new Error(`Could not resolve DOI "${cleanDoi}" (HTTP ${resp.status}). Check the DOI or your network.`)
  }
  return (await resp.text()).trim()
}

/** Pull BibTeX items directly from a Zotero user library */
export async function syncZoteroLibrary(userId: string, apiKey?: string, collectionKey?: string): Promise<string> {
  const uid = userId.trim()
  if (!uid) throw new Error('Enter your Zotero User ID.')
  const base = collectionKey?.trim()
    ? `https://api.zotero.org/users/${encodeURIComponent(uid)}/collections/${encodeURIComponent(collectionKey.trim())}/items`
    : `https://api.zotero.org/users/${encodeURIComponent(uid)}/items`
  const headers: Record<string, string> = {}
  if (apiKey?.trim()) headers['Zotero-API-Key'] = apiKey.trim()

  const resp = await fetch(`${base}?format=bibtex&limit=100`, { headers })
  if (!resp.ok) throw new Error(`Zotero sync failed (HTTP ${resp.status}). Verify User ID / API Key.`)
  const bib = await resp.text()
  if (!bib.trim()) throw new Error('No BibTeX entries found in this Zotero library.')
  return bib.trim()
}

/** Pull text files from a GitHub repository branch via GitHub REST API */
export async function pullFromGitHub(
  repo: string,
  branch = 'main',
  token?: string,
): Promise<{ path: string; content: string }[]> {
  const cleanRepo = repo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '')
  if (!cleanRepo.includes('/')) throw new Error('Enter repository as owner/repo (e.g. sohag/my-paper).')

  const headers: Record<string, string> = { Accept: 'application/vnd.github+json' }
  if (token?.trim()) headers.Authorization = `Bearer ${token.trim()}`

  const treeResp = await fetch(
    `https://api.github.com/repos/${cleanRepo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    { headers },
  )
  if (!treeResp.ok) throw new Error(`GitHub pull failed (HTTP ${treeResp.status}). Check repo/branch/token.`)
  const treeData = (await treeResp.json()) as { tree?: { path: string; type: string; url: string }[] }
  const textExt = /\.(tex|bib|cls|sty|txt|md)$/i
  const targets = (treeData.tree || []).filter((item) => item.type === 'blob' && textExt.test(item.path)).slice(0, 40)

  const pulled: { path: string; content: string }[] = []
  for (const item of targets) {
    const blobResp = await fetch(item.url, { headers })
    if (!blobResp.ok) continue
    const blobJson = (await blobResp.json()) as { content?: string; encoding?: string }
    if (blobJson.content && blobJson.encoding === 'base64') {
      const decoded = decodeURIComponent(escape(atob(blobJson.content.replace(/\n/g, ''))))
      pulled.push({ path: item.path, content: decoded })
    }
  }
  return pulled
}

/** Push project text files to GitHub repository via Contents API */
export async function pushToGitHub(
  repo: string,
  branch: string,
  token: string,
  commitMessage: string,
  files: LatexFileNode[],
): Promise<number> {
  const cleanRepo = repo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '')
  if (!cleanRepo.includes('/')) throw new Error('Enter repository as owner/repo.')
  if (!token.trim()) throw new Error('A GitHub Personal Access Token (repo scope) is required to push.')

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token.trim()}`,
    'Content-Type': 'application/json',
  }

  let pushedCount = 0
  for (const f of files) {
    if (f.isFolder || f.content === undefined) continue
    const url = `https://api.github.com/repos/${cleanRepo}/contents/${encodeURIComponent(f.path).replace(/%2F/g, '/')}`
    let sha: string | undefined
    const existing = await fetch(`${url}?ref=${encodeURIComponent(branch)}`, { headers })
    if (existing.ok) {
      const json = (await existing.json()) as { sha?: string }
      sha = json.sha
    }
    const contentBase64 = btoa(unescape(encodeURIComponent(f.content)))
    const putResp = await fetch(url, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: commitMessage || `Update ${f.path} from PaperFlow LaTeX Studio`,
        content: contentBase64,
        branch,
        ...(sha ? { sha } : {}),
      }),
    })
    if (!putResp.ok) {
      throw new Error(`Failed pushing ${f.path} (HTTP ${putResp.status})`)
    }
    pushedCount++
  }
  return pushedCount
}
