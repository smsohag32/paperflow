// Post-build SEO step. For every route in src/app/config/seo.json it writes a
// static HTML file (dist/merge.html, ...) whose <head> carries that page's
// title, description, canonical, Open Graph/Twitter tags and JSON-LD, and whose
// #root holds a crawlable H1, summary and tool links that React replaces on
// mount. Vercel's `cleanUrls` serves dist/merge.html at /merge.
// Also emits sitemap.xml and robots.txt.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')
const seo = JSON.parse(readFileSync(join(root, 'src/app/config/seo.json'), 'utf8'))
const template = readFileSync(join(dist, 'index.html'), 'utf8')

const SITE = (process.env.SITE_URL || seo.siteUrl).replace(/\/+$/, '')
const IMAGE = SITE + seo.ogImage
const today = new Date().toISOString().slice(0, 10)

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const urlOf = (path) => SITE + (path === '/' ? '/' : path)
const jsonLd = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`

const routes = Object.entries(seo.routes)
const toolRoutes = routes.filter(([, r]) => r.tool && !r.noindex)

const author = { '@type': 'Person', name: seo.author, url: seo.authorUrl }
const freeOffer = { '@type': 'Offer', price: '0', priceCurrency: 'USD' }

function breadcrumbs(path, r) {
  const items = [{ name: 'Home', url: urlOf('/') }]
  if (r.tool) items.push({ name: 'All PDF Tools', url: urlOf('/tools') })
  if (path !== '/') items.push({ name: r.h1 || r.title, url: urlOf(path) })
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: it.url })),
  }
}

function structuredData(path, r) {
  const graph = []
  if (path === '/') {
    graph.push(
      {
        '@type': 'WebSite',
        '@id': `${SITE}/#website`,
        name: seo.siteName,
        alternateName: 'PaperFlow AI',
        url: urlOf('/'),
        inLanguage: 'en',
        publisher: author,
      },
      {
        '@type': 'WebApplication',
        '@id': `${SITE}/#app`,
        name: seo.siteName,
        url: urlOf('/'),
        description: r.description,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Any (runs in a web browser)',
        browserRequirements: 'Requires JavaScript and a modern browser',
        isAccessibleForFree: true,
        offers: freeOffer,
        license: `${seo.repoUrl}/blob/main/LICENSE`,
        codeRepository: seo.repoUrl,
        image: IMAGE,
        author,
        featureList: toolRoutes.map(([, t]) => t.h1),
      },
      {
        '@type': 'FAQPage',
        mainEntity: seo.faq.map((f) => ({
          '@type': 'Question',
          name: f.q,
          acceptedAnswer: { '@type': 'Answer', text: f.a },
        })),
      },
    )
  } else if (path === '/tools') {
    graph.push(
      {
        '@type': 'CollectionPage',
        name: r.title,
        url: urlOf(path),
        description: r.description,
        isPartOf: { '@id': `${SITE}/#website` },
        mainEntity: {
          '@type': 'ItemList',
          numberOfItems: toolRoutes.length,
          itemListElement: toolRoutes.map(([p, t], i) => ({
            '@type': 'ListItem',
            position: i + 1,
            name: t.h1,
            url: urlOf(p),
          })),
        },
      },
      breadcrumbs(path, r),
    )
  } else if (r.tool) {
    graph.push(
      {
        '@type': 'WebApplication',
        name: `${r.h1} — ${seo.siteName}`,
        url: urlOf(path),
        description: r.description,
        applicationCategory: 'UtilitiesApplication',
        operatingSystem: 'Any (runs in a web browser)',
        isAccessibleForFree: true,
        offers: freeOffer,
        image: IMAGE,
        author,
        isPartOf: { '@id': `${SITE}/#app` },
      },
      breadcrumbs(path, r),
    )
  } else {
    graph.push({ '@type': 'WebPage', name: r.title, url: urlOf(path), description: r.description }, breadcrumbs(path, r))
  }
  return { '@context': 'https://schema.org', '@graph': graph }
}

function head(path, r) {
  const url = urlOf(path)
  const robots = r.noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1'
  return [
    `<title>${esc(r.title)}</title>`,
    `<meta name="description" content="${esc(r.description)}" />`,
    r.keywords && `<meta name="keywords" content="${esc(r.keywords)}" />`,
    `<meta name="robots" content="${robots}" />`,
    `<meta name="author" content="${esc(seo.author)}" />`,
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${esc(seo.siteName)}" />`,
    `<meta property="og:locale" content="${seo.locale}" />`,
    `<meta property="og:title" content="${esc(r.title)}" />`,
    `<meta property="og:description" content="${esc(r.description)}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${IMAGE}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${esc(seo.siteName)}: free, private, open-source PDF tools" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(r.title)}" />`,
    `<meta name="twitter:description" content="${esc(r.description)}" />`,
    `<meta name="twitter:image" content="${IMAGE}" />`,
    jsonLd(structuredData(path, r)),
  ]
    .filter(Boolean)
    .join('\n    ')
}

// Crawlable fallback, styled as a branded loading screen by the critical CSS in
// index.html (.pf-boot). It fades in only if the app takes >300ms to mount, and
// React replaces it entirely on mount.
function body(path, r) {
  const links = toolRoutes
    .filter(([p]) => p !== path)
    .map(([p, t]) => `<li><a href="${p}">${esc(t.h1)}</a></li>`)
    .join('')
  const faq =
    path === '/'
      ? `<section class="pf-boot-faq"><h2>Frequently asked questions</h2>${seo.faq
          .map((f) => `<details><summary><h3>${esc(f.q)}</h3></summary><p>${esc(f.a)}</p></details>`)
          .join('')}</section>`
      : ''
  return `<div class="pf-boot">
      <div class="pf-boot-progress" aria-hidden="true"></div>
      <header class="pf-boot-header"><a class="pf-boot-brand" href="/"><img src="/favicon.svg" alt="" width="32" height="32" />${esc(seo.siteName)}</a></header>
      <main class="pf-boot-main">
        <p class="pf-boot-eyebrow">Free · Private · Open source</p>
        <h1>${esc(r.h1 || r.title)}</h1>
        <p class="pf-boot-lead">${esc(r.description)}</p>
        <p class="pf-boot-status" role="status"><span class="pf-boot-spinner" aria-hidden="true"></span>Loading ${esc(seo.siteName)}…</p>
        <nav aria-label="PDF tools"><h2>Free PDF tools</h2><ul>${
          path === '/tools' ? '' : '<li><a href="/tools">All PDF tools</a></li>'
        }${links}</ul></nav>${faq}
      </main>
    </div>`
}

// Vite's manifest tells us which chunk (and its imports/CSS) each route needs.
// Preloading them alongside the entry removes the loading step on reload.
const manifestPath = join(dist, '.vite', 'manifest.json')
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {}
const entryKey = Object.keys(manifest).find((k) => manifest[k].isEntry)
const entryChunks = new Set()
;(function collect(key) {
  const c = manifest[key]
  if (!c || entryChunks.has(c.file)) return
  entryChunks.add(c.file)
  ;(c.imports || []).forEach(collect)
})(entryKey)

function routeModuleKey(path) {
  if (path === '/') return null // bundled eagerly with the entry
  const name = path.slice(1).replace(/(^|-)(\w)/g, (_, __, ch) => ch.toUpperCase())
  const key = `src/routes/${name}Route.tsx`
  return manifest[key] ? key : null
}

function preloads(path) {
  const key = routeModuleKey(path)
  if (!key) return ''
  const js = new Set()
  const css = new Set()
  ;(function walk(k) {
    const c = manifest[k]
    if (!c || js.has(c.file) || entryChunks.has(c.file)) return
    js.add(c.file)
    ;(c.css || []).forEach((f) => css.add(f))
    ;(c.imports || []).forEach(walk)
  })(key)
  return [
    ...[...js].map((f) => `<link rel="modulepreload" crossorigin href="/${f}" />`),
    ...[...css].map((f) => `<link rel="stylesheet" crossorigin href="/${f}" />`),
  ].join('\n    ')
}

function render(path, r) {
  const extra = preloads(path)
  let html = template.replace(/<!--seo:start-->[\s\S]*?<!--seo:end-->/, head(path, r) + (extra ? `
    ${extra}` : ''))
  html = html.replace(/<!--prerender:start-->[\s\S]*?<!--prerender:end-->/, body(path, r))
  if (html === template) throw new Error('[prerender-seo] markers missing from dist/index.html')
  return html
}

for (const [path, r] of routes) {
  const file = path === '/' ? 'index.html' : `${path.slice(1)}.html`
  writeFileSync(join(dist, file), render(path, r))
}

const indexable = routes.filter(([, r]) => !r.noindex)
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${indexable
  .map(
    ([p, r]) =>
      `  <url>\n    <loc>${urlOf(p)}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${r.changefreq || 'monthly'}</changefreq>\n    <priority>${(r.priority ?? 0.5).toFixed(1)}</priority>\n  </url>`,
  )
  .join('\n')}
</urlset>
`
writeFileSync(join(dist, 'sitemap.xml'), sitemap)
writeFileSync(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`)

// The manifest is a build artifact only; don't deploy it.
rmSync(join(dist, '.vite'), { recursive: true, force: true })

console.log(`[prerender-seo] ${routes.length} pages, ${indexable.length} in sitemap → ${SITE}`)
