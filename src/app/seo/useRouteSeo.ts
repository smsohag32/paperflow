import * as React from 'react'
import { useLocation } from 'react-router'
import seo from '@/app/config/seo.json'

export interface RouteSeo {
  title: string
  description: string
  keywords?: string
  h1?: string
  tool?: string
  noindex?: boolean
  priority?: number
  changefreq?: string
}

export const SEO = seo as typeof seo & { routes: Record<string, RouteSeo> }

export function getRouteSeo(pathname: string): RouteSeo & { url: string } {
  const path = pathname !== '/' ? pathname.replace(/\/+$/, '') : '/'
  const route = SEO.routes[path] ?? SEO.routes['/']
  return { ...route, url: SEO.siteUrl + (path === '/' ? '/' : path) }
}

function upsert(selector: string, create: () => HTMLElement, attr: string, value: string) {
  let el = document.head.querySelector<HTMLElement>(selector)
  if (!el) {
    el = create()
    document.head.appendChild(el)
  }
  el.setAttribute(attr, value)
}

const meta = (key: 'name' | 'property', id: string, content: string) =>
  upsert(
    `meta[${key}="${id}"]`,
    () => {
      const m = document.createElement('meta')
      m.setAttribute(key, id)
      return m
    },
    'content',
    content,
  )

/**
 * Keeps <head> metadata in step with client-side navigation. The build step
 * (scripts/prerender-seo.mjs) writes the same values into each route's static
 * HTML, so crawlers that don't run JavaScript see them too.
 */
export function useRouteSeo() {
  const { pathname } = useLocation()

  React.useEffect(() => {
    const r = getRouteSeo(pathname)
    const image = SEO.siteUrl + SEO.ogImage
    document.title = r.title
    meta('name', 'description', r.description)
    if (r.keywords) meta('name', 'keywords', r.keywords)
    meta('name', 'robots', r.noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large')
    upsert(
      'link[rel="canonical"]',
      () => {
        const l = document.createElement('link')
        l.rel = 'canonical'
        return l
      },
      'href',
      r.url,
    )
    meta('property', 'og:title', r.title)
    meta('property', 'og:description', r.description)
    meta('property', 'og:url', r.url)
    meta('property', 'og:image', image)
    meta('name', 'twitter:title', r.title)
    meta('name', 'twitter:description', r.description)
    meta('name', 'twitter:image', image)
  }, [pathname])
}
