import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Toaster } from '@/components/ui/sonner'
import { router } from '@/app/router'
import '@/styles/globals.css'
import { initPwa } from '@/lib/pwa'

initPwa()

// After a redeploy, a tab that was already open still references the old
// hashed chunk names, which no longer exist. Vite fires `vite:preloadError`
// when such a lazy import fails: reload once to pick up the new build.
// The timestamp guard prevents a reload loop if the chunk is genuinely missing.
window.addEventListener('vite:preloadError', (event) => {
  const key = 'pf-chunk-reload'
  const last = Number(sessionStorage.getItem(key) || 0)
  if (Date.now() - last < 10_000) return
  event.preventDefault()
  sessionStorage.setItem(key, String(Date.now()))
  window.location.reload()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider delayDuration={300}>
      <RouterProvider router={router} />
      <Toaster />
    </TooltipProvider>
  </StrictMode>,
)
