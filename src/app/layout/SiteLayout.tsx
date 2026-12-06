import * as React from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { ArrowRight, Menu, Monitor, Moon, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Tip } from '@/components/ui/tooltip'
import { usePreferences } from '@/stores/preferences'
import { useThemeSync } from '@/app/layout/useThemeSync'
import { useRouteSeo } from '@/app/seo/useRouteSeo'
import { cn } from '@/lib/utils/cn'

export const REPO_URL = 'https://github.com/smsohag32/paperflow'

/** The one page wrapper every marketing section uses, so edges line up everywhere. */
export function Container({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('mx-auto w-full max-w-[1200px] px-5 sm:px-8', className)} {...props} />
}

export function GitHubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" fill="currentColor" className={className}>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  )
}

const NAV_LINKS = [
  { href: '/#tools', label: 'Tools' },
  { href: '/#why', label: 'Why PaperFlow' },
  { href: '/privacy', label: 'Privacy' },
]

const THEME_ORDER = ['light', 'dark', 'system'] as const
const THEME_ICON = { light: Sun, dark: Moon, system: Monitor }

function Brand() {
  return (
    <Link to="/" className="flex items-center gap-2.5 rounded-lg font-semibold tracking-[-0.02em]">
      <img src="/favicon.svg" alt="" className="size-8 rounded-[10px] shadow-sm" />
      <span className="text-[15px]">
        PaperFlow <span className="text-primary">AI</span>
      </span>
    </Link>
  )
}

export function SiteLayout() {
  useThemeSync()
  useRouteSeo()
  const theme = usePreferences((s) => s.theme)
  const setPref = usePreferences((s) => s.set)
  const location = useLocation()
  const [scrolled, setScrolled] = React.useState(false)
  const [menuOpen, setMenuOpen] = React.useState(false)

  React.useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  // Hash links (/#tools) need a manual scroll after client-side navigation.
  React.useEffect(() => {
    if (!location.hash) return
    document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'smooth' })
  }, [location])

  const ThemeIcon = THEME_ICON[theme]
  const nextTheme = THEME_ORDER[(THEME_ORDER.indexOf(theme) + 1) % THEME_ORDER.length]

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-card px-3 py-2 shadow-md focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      <header
        className={cn(
          'sticky top-0 z-40 border-b transition-[background-color,border-color,box-shadow] duration-300',
          scrolled
            ? 'border-border/60 bg-background/80 shadow-[0_1px_0_oklch(0_0_0/2%)] backdrop-blur-md'
            : 'border-transparent bg-transparent',
        )}
      >
        <Container className="flex h-16 items-center gap-8">
          <Brand />

          <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
            {NAV_LINKS.map((l) =>
              l.href.startsWith('/#') ? (
                <Link
                  key={l.href}
                  to={l.href}
                  className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.04] hover:text-foreground"
                >
                  {l.label}
                </Link>
              ) : (
                <NavLink
                  key={l.href}
                  to={l.href}
                  className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.04] hover:text-foreground"
                >
                  {l.label}
                </NavLink>
              ),
            )}
          </nav>

          <div className="ml-auto flex items-center gap-1.5">
            <Tip label={`Theme: ${theme} (switch to ${nextTheme})`}>
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-9"
                aria-label={`Switch to ${nextTheme} theme`}
                onClick={() => setPref({ theme: nextTheme })}
              >
                <ThemeIcon className="size-4" />
              </Button>
            </Tip>
            <Button variant="ghost" size="sm" className="hidden h-9 sm:inline-flex" asChild>
              <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
                <GitHubMark className="size-4" />
                GitHub
              </a>
            </Button>
            <Button size="sm" className="hidden h-9 px-4 sm:inline-flex" asChild>
              <Link to="/dashboard">
                Open app
                <ArrowRight className="size-3.5" />
              </Link>
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-9 md:hidden"
              aria-label="Open menu"
              onClick={() => setMenuOpen(true)}
            >
              <Menu className="size-4" />
            </Button>
          </div>
        </Container>
      </header>

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="right" className="gap-0 p-0">
          <SheetHeader className="h-16 justify-center border-b border-border/60 px-5 pt-0">
            <SheetTitle className="sr-only">Menu</SheetTitle>
            <Brand />
          </SheetHeader>
          <nav aria-label="Mobile" className="flex flex-col gap-1 p-3">
            {NAV_LINKS.map((l) => (
              <Link
                key={l.href}
                to={l.href}
                onClick={() => setMenuOpen(false)}
                className="rounded-[10px] px-3 py-2.5 text-[15px] font-medium text-foreground/80 hover:bg-secondary hover:text-foreground"
              >
                {l.label}
              </Link>
            ))}
            <a
              href={REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 rounded-[10px] px-3 py-2.5 text-[15px] font-medium text-foreground/80 hover:bg-secondary hover:text-foreground"
            >
              <GitHubMark className="size-4" /> GitHub
            </a>
          </nav>
          <div className="mt-auto border-t border-border/60 p-4">
            <Button className="w-full" size="lg" asChild>
              <Link to="/dashboard" onClick={() => setMenuOpen(false)}>
                Open app <ArrowRight className="size-4" />
              </Link>
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <main id="main" className="flex-1">
        <Outlet />
      </main>

      <SiteFooter />
    </div>
  )
}

const FOOTER_COLUMNS = [
  {
    title: 'Product',
    links: [
      { label: 'Dashboard', to: '/dashboard' },
      { label: 'All tools', to: '/tools' },
      { label: 'PDF Workspace', to: '/workspace' },
      { label: 'LaTeX Studio', to: '/latex' },
    ],
  },
  {
    title: 'Popular',
    links: [
      { label: 'Merge PDF', to: '/merge' },
      { label: 'Compress PDF', to: '/compress' },
      { label: 'Sign PDF', to: '/sign' },
      { label: 'OCR', to: '/ocr' },
    ],
  },
  {
    title: 'Project',
    links: [
      { label: 'Privacy', to: '/privacy' },
      { label: 'Settings', to: '/settings' },
      { label: 'Source code', href: REPO_URL },
      { label: 'MIT License', href: `${REPO_URL}/blob/main/LICENSE` },
    ],
  },
]

function SiteFooter() {
  return (
    <footer className="border-t border-border/60 bg-sidebar">
      <Container className="grid gap-12 py-14 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div className="max-w-xs space-y-4">
          <Brand />
          <p className="text-sm leading-relaxed text-muted-foreground">
            A free, open-source PDF toolkit that runs entirely in your browser. Your files never leave your device.
          </p>
        </div>
        {FOOTER_COLUMNS.map((col) => (
          <div key={col.title} className="space-y-4">
            <p className="text-[13px] font-semibold text-foreground">{col.title}</p>
            <ul className="space-y-2.5">
              {col.links.map((l) => (
                <li key={l.label}>
                  {'href' in l ? (
                    <a
                      href={l.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {l.label}
                    </a>
                  ) : (
                    <Link to={l.to} className="text-sm text-muted-foreground transition-colors hover:text-foreground">
                      {l.label}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Container>
      <Container className="flex flex-col gap-2 border-t border-border/60 py-6 text-[13px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <p>© {new Date().getFullYear()} PaperFlow AI · Released under the MIT License</p>
        <p>
          Developed by{' '}
          <a
            href="https://www.sohagsheik.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-foreground/80 transition-colors hover:text-primary"
          >
            Sohag Sheik
          </a>
        </p>
      </Container>
    </footer>
  )
}
