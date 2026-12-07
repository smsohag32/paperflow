/* PaperFlow service worker. Generated into dist/sw.js by scripts/build-sw.mjs. */
/* global self, caches, fetch, URL, Response */
const VERSION = '__VERSION__'
const PRECACHE = __PRECACHE__
const SHELL = `pf-shell-${VERSION}`
const RUNTIME = 'pf-runtime-v1'
const FALLBACK = '/dashboard'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL).then(async (cache) => {
      // Cache one by one so a single failure doesn't abort the whole install.
      await Promise.all(
        PRECACHE.map((url) =>
          fetch(url, { cache: 'reload' })
            .then((res) => (res.ok ? cache.put(url, res) : undefined))
            .catch(() => undefined),
        ),
      )
    }),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(keys.filter((k) => k.startsWith('pf-shell-') && k !== SHELL).map((k) => caches.delete(k)))
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting()
})

async function trimRuntime(max = 120) {
  const cache = await caches.open(RUNTIME)
  const keys = await cache.keys()
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i])
}

const SHARE_CACHE = 'pf-share'

/** Web Share Target: stash shared files, then open the app to pick a tool. */
async function handleShare(request) {
  try {
    const form = await request.formData()
    const files = form.getAll('files').filter((f) => f && typeof f === 'object' && 'name' in f)
    await caches.delete(SHARE_CACHE)
    const cache = await caches.open(SHARE_CACHE)
    await Promise.all(
      files.map((file, i) =>
        cache.put(
          `/__shared/${i}`,
          new Response(file, {
            headers: {
              'Content-Type': file.type || 'application/octet-stream',
              'X-File-Name': encodeURIComponent(file.name || `shared-${i}`),
            },
          }),
        ),
      ),
    )
    return Response.redirect(`/dashboard?shared=${files.length}`, 303)
  } catch {
    return Response.redirect('/dashboard?shared=0', 303)
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)
  if (req.method === 'POST' && url.origin === self.location.origin && url.pathname === '/share-target') {
    event.respondWith(handleShare(req))
    return
  }
  if (req.method !== 'GET') return
  if (url.origin !== self.location.origin) return // models/CDNs manage their own caching

  // Pages: network first so deploys show up immediately; cache when offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const res = await fetch(req)
          if (res.ok) {
            const copy = res.clone()
            caches.open(SHELL).then((c) => c.put(url.pathname, copy))
          }
          return res
        } catch {
          const cache = await caches.open(SHELL)
          return (
            (await cache.match(url.pathname)) ||
            (await cache.match(FALLBACK)) ||
            (await cache.match('/')) ||
            new Response('You are offline.', { status: 503, headers: { 'Content-Type': 'text/plain' } })
          )
        }
      })(),
    )
    return
  }

  // Hashed build assets and vendor files (OCR/AI runtimes) never change: cache first.
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/vendor/')) {
    event.respondWith(
      (async () => {
        const hit = (await caches.match(req)) || (await caches.match(url.pathname))
        if (hit) return hit
        const res = await fetch(req)
        if (res.ok && res.type === 'basic') {
          const copy = res.clone()
          caches.open(RUNTIME).then((c) => c.put(req, copy).then(() => trimRuntime()))
        }
        return res
      })(),
    )
    return
  }

  // Icons, manifest etc.: stale-while-revalidate.
  event.respondWith(
    (async () => {
      const cache = await caches.open(RUNTIME)
      const hit = await cache.match(req)
      const network = fetch(req)
        .then((res) => {
          if (res.ok) cache.put(req, res.clone())
          return res
        })
        .catch(() => hit)
      return hit || network
    })(),
  )
})
