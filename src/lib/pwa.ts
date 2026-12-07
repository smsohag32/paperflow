import * as React from 'react'
import { toast } from 'sonner'

/**
 * Progressive Web App glue: service-worker registration with an update
 * prompt, the browser's install prompt, and OS "Open with PaperFlow" files.
 */

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferredPrompt: BeforeInstallPromptEvent | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

export function isStandalone() {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

export function initPwa() {
  if (typeof window === 'undefined') return

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferredPrompt = e as BeforeInstallPromptEvent
    notify()
  })
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    notify()
    toast.success('PaperFlow installed. It now works offline, too.')
  })

  // Only in production builds: in dev the SW would cache Vite's modules.
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        const promptUpdate = (worker: ServiceWorker) => {
          toast('A new version of PaperFlow is ready', {
            duration: Infinity,
            action: {
              label: 'Reload',
              onClick: () => worker.postMessage('SKIP_WAITING'),
            },
          })
        }
        if (reg.waiting && navigator.serviceWorker.controller) promptUpdate(reg.waiting)
        reg.addEventListener('updatefound', () => {
          const sw = reg.installing
          if (!sw) return
          sw.addEventListener('statechange', () => {
            if (sw.state !== 'installed') return
            if (navigator.serviceWorker.controller) promptUpdate(sw)
            else toast.success('PaperFlow is ready to work offline')
          })
        })
        // Check for a new deploy every hour on long-lived tabs.
        setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000)
      })
      .catch(() => {
        /* SW is an enhancement; ignore failures (e.g. private mode) */
      })

    let reloading = false
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return
      reloading = true
      window.location.reload()
    })
  })
}

/** React hook: whether the browser offered installation, plus a trigger. */
export function useInstallPrompt() {
  const [, force] = React.useReducer((x: number) => x + 1, 0)
  React.useEffect(() => {
    listeners.add(force)
    return () => {
      listeners.delete(force)
    }
  }, [])
  const install = React.useCallback(async () => {
    if (!deferredPrompt) return false
    await deferredPrompt.prompt()
    const { outcome } = await deferredPrompt.userChoice
    deferredPrompt = null
    notify()
    return outcome === 'accepted'
  }, [])
  return { canInstall: !!deferredPrompt && !isStandalone(), install }
}

/**
 * Files shared into the installed app (Android "Share → PaperFlow"). The
 * service worker stores them and redirects to /dashboard?shared=N.
 */
export async function takeSharedFiles(): Promise<File[]> {
  const params = new URLSearchParams(window.location.search)
  if (!params.has('shared') || !('caches' in window)) return []
  // Drop the marker so a reload doesn't re-open the picker.
  params.delete('shared')
  const qs = params.toString()
  window.history.replaceState(window.history.state, '', window.location.pathname + (qs ? `?${qs}` : ''))
  try {
    const cache = await caches.open('pf-share')
    const keys = await cache.keys()
    const files: File[] = []
    for (const req of keys) {
      const res = await cache.match(req)
      if (!res) continue
      const blob = await res.blob()
      const name = decodeURIComponent(res.headers.get('X-File-Name') || 'shared-file')
      files.push(new File([blob], name, { type: blob.type || res.headers.get('Content-Type') || '' }))
    }
    await caches.delete('pf-share')
    return files
  } catch {
    return []
  }
}

interface LaunchParams {
  files: { getFile: () => Promise<File> }[]
}

/**
 * Files opened from the OS ("Open with → PaperFlow", declared via
 * file_handlers in the manifest). Chromium desktop only.
 */
export function useLaunchFiles(onFiles: (files: File[]) => void) {
  const cb = React.useRef(onFiles)
  cb.current = onFiles
  React.useEffect(() => {
    const lq = (window as Window & { launchQueue?: { setConsumer: (fn: (p: LaunchParams) => void) => void } }).launchQueue
    if (!lq) return
    lq.setConsumer(async (params) => {
      if (!params.files?.length) return
      const files = await Promise.all(params.files.map((h) => h.getFile()))
      cb.current(files)
    })
  }, [])
}
