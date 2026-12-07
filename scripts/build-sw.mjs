// Post-build: write dist/sw.js with a precache list of the app shell, so the
// installed app opens and works offline. Very large files (the 26 MB ONNX
// wasm, OCR data) are not precached; they are cached on first use instead.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const dist = join(root, 'dist')
const MAX_BYTES = 2.5 * 1024 * 1024
const ASSET_EXT = /\.(js|mjs|css|woff2?|svg|png|webp|ico)$/

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}

const assets = walk(join(dist, 'assets'))
  .filter((p) => ASSET_EXT.test(p) && statSync(p).size <= MAX_BYTES)
  .map((p) => '/' + relative(dist, p).replaceAll('\\', '/'))

// Every prerendered page, addressed by its clean URL (Vercel cleanUrls).
const pages = readdirSync(dist)
  .filter((f) => f.endsWith('.html'))
  .map((f) => (f === 'index.html' ? '/' : '/' + f.replace(/\.html$/, '')))

const statics = ['/manifest.webmanifest', '/favicon.svg', '/icon-192.png', '/icon-512.png']
const precache = [...new Set([...pages, ...statics, ...assets])].sort()

const hash = createHash('sha256')
for (const url of precache) hash.update(url)
const version = hash.digest('hex').slice(0, 12)

const template = readFileSync(join(root, 'scripts/sw-template.js'), 'utf8')
const out = template.replace('__VERSION__', version).replace('__PRECACHE__', JSON.stringify(precache, null, 0))
writeFileSync(join(dist, 'sw.js'), out)

const total = [...assets].reduce((n, u) => n + statSync(join(dist, u)).size, 0)
console.log(`[build-sw] ${precache.length} URLs precached (${(total / 1048576).toFixed(1)} MB of assets), version ${version}`)
