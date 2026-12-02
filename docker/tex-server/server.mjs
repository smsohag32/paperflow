import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const PORT = Number(process.env.PORT || 8090)
const AUTH_TOKEN = process.env.TEX_SERVER_TOKEN || ''
const ALLOWED_ENGINES = new Set(['pdflatex', 'xelatex', 'lualatex', 'latex'])

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')

  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    res.end()
    return
  }

  if (req.method !== 'POST' || req.url !== '/compile') {
    res.writeHead(404, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'Use POST /compile' }))
    return
  }

  if (AUTH_TOKEN && req.headers.authorization !== `Bearer ${AUTH_TOKEN}`) {
    res.writeHead(401, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'Unauthorized' }))
    return
  }

  let body = ''
  for await (const chunk of req) body += chunk
  let payload
  try {
    payload = JSON.parse(body)
  } catch {
    res.writeHead(400, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'Invalid JSON payload' }))
    return
  }

  const engine = ALLOWED_ENGINES.has(payload.engine) ? payload.engine : 'pdflatex'
  const mainFile = path.basename(String(payload.mainFile || 'main.tex'))
  const timeoutMs = Math.min(240_000, Math.max(5_000, Number(payload.timeoutSec || 60) * 1000))
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'paperflow-tex-'))

  try {
    for (const [relPath, content] of Object.entries(payload.files || {})) {
      const safeRel = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '')
      const fullPath = path.join(tmpDir, safeRel)
      await fs.mkdir(path.dirname(fullPath), { recursive: true })
      await fs.writeFile(fullPath, String(content), 'utf8')
    }

    const args = ['-interaction=nonstopmode', '-synctex=1', '-no-shell-escape', mainFile]
    let log = ''
    try {
      const out = await execFileAsync(engine, args, { cwd: tmpDir, timeout: timeoutMs })
      log = `${out.stdout}\n${out.stderr}`
    } catch (err) {
      log = `${err.stdout || ''}\n${err.stderr || ''}\n${err.message || ''}`
    }

    const pdfPath = path.join(tmpDir, mainFile.replace(/\.tex$/i, '.pdf'))
    let pdfBase64 = ''
    try {
      const pdfBuf = await fs.readFile(pdfPath)
      pdfBase64 = pdfBuf.toString('base64')
    } catch {
      /* PDF not produced */
    }

    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ pdfBase64, log }))
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true })
  }
})

server.listen(PORT, () => {
  console.log(`[paperflow-tex-server] Enterprise TeX Live compiler listening on :${PORT}`)
})
