import * as React from 'react'
import { Link } from 'react-router'
import { ArrowRight, ArrowUpRight, Check, ChevronDown, Code2, Gift, LockKeyhole, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TOOLS, type ToolCategory } from '@/app/config/tools'
import { Container, GitHubMark, REPO_URL } from '@/app/layout/SiteLayout'
import { cn } from '@/lib/utils/cn'
import { SEO } from '@/app/seo/useRouteSeo'

type Filter = 'all' | 'edit' | 'organize' | 'convert' | 'ai' | 'security'

const FILTERS: { id: Filter; label: string; match: ToolCategory[] }[] = [
  { id: 'all', label: 'All', match: [] },
  { id: 'edit', label: 'Edit & Sign', match: ['edit'] },
  { id: 'organize', label: 'Organize', match: ['organize', 'optimize'] },
  { id: 'convert', label: 'Convert & Scan', match: ['convert', 'scan'] },
  { id: 'ai', label: 'Local AI', match: ['ai'] },
  { id: 'security', label: 'Security', match: ['security'] },
]

// Batch is a mode of the Tools page rather than a standalone tool.
const GRID_TOOLS = TOOLS.filter((t) => t.id !== 'batch')

const STATS = [
  { value: String(GRID_TOOLS.length), label: 'PDF tools' },
  { value: '0', label: 'Files uploaded' },
  { value: '0', label: 'Accounts needed' },
  { value: 'MIT', label: 'Open-source license' },
]

const PILLARS = [
  {
    icon: LockKeyhole,
    title: 'Private by architecture',
    text: 'Every tool runs in your browser using Web Workers and WebAssembly. Nothing is sent to a server, so there is nothing to leak.',
  },
  {
    icon: Gift,
    title: 'Free, with no catch',
    text: 'No sign-up, no watermarks, no daily limits and no premium tier. Every feature is available to everyone.',
  },
  {
    icon: Code2,
    title: 'Open source',
    text: 'The full source is on GitHub under the MIT license. Audit it, self-host it, or contribute a tool of your own.',
  },
]

export default function LandingRoute() {
  const [filter, setFilter] = React.useState<Filter>('all')
  const tools = React.useMemo(() => {
    const f = FILTERS.find((x) => x.id === filter)!
    return f.match.length ? GRID_TOOLS.filter((t) => f.match.includes(t.category)) : GRID_TOOLS
  }, [filter])

  return (
    <>
      {/* ── Hero ── */}
      <section className="relative -mt-16 overflow-hidden pt-16">
        {/* Faint grid + accent glow, masked so it fades out behind the text */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_70%_60%_at_50%_0%,black,transparent)]"
        >
          <div className="absolute inset-0 bg-[linear-gradient(to_right,var(--border)_1px,transparent_1px),linear-gradient(to_bottom,var(--border)_1px,transparent_1px)] bg-[size:56px_56px] opacity-60" />
          <div className="absolute top-[-20%] left-1/2 h-[480px] w-[880px] -translate-x-1/2 rounded-full bg-primary/15 blur-[120px]" />
        </div>

        <Container className="relative flex flex-col items-center pt-20 pb-16 text-center md:pt-28 md:pb-20">
          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="group inline-flex items-center gap-2 rounded-full border border-border/70 bg-card/80 py-1 pr-3 pl-1 text-[13px] font-medium text-muted-foreground shadow-xs backdrop-blur transition-[border-color,box-shadow] hover:border-border hover:shadow-sm"
          >
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[12px] font-semibold text-primary">
              Open source
            </span>
            Star PaperFlow on GitHub
            <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
          </a>

          <h1 className="mt-8 max-w-4xl text-[40px] leading-[1.05] font-semibold tracking-[-0.035em] text-foreground sm:text-[56px] md:text-[68px]">
            Every PDF tool you need.
            <br />
            <span className="text-muted-foreground">Free, private, open source.</span>
          </h1>

          <p className="mt-6 max-w-2xl text-[17px] leading-relaxed text-muted-foreground md:text-lg">
            Merge, split, compress, sign, OCR and translate PDFs right in your browser. No uploads, no accounts and no
            watermarks. Your files never leave your device.
          </p>

          <div className="mt-10 flex w-full flex-col items-center justify-center gap-3 sm:w-auto sm:flex-row">
            <Button size="lg" className="w-full px-7 sm:w-auto" asChild>
              <Link to="/dashboard">
                Start for free
                <ArrowRight className="size-4" />
              </Link>
            </Button>
            <Button size="lg" variant="outline" className="w-full px-6 sm:w-auto" asChild>
              <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
                <GitHubMark className="size-4" />
                View source
              </a>
            </Button>
          </div>

          <ul className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
            {['100% free, no limits', 'Processed on your device', 'MIT licensed'].map((t) => (
              <li key={t} className="flex items-center gap-2">
                <span className="flex size-4 items-center justify-center rounded-full bg-primary/12 text-primary">
                  <Check className="size-2.5" strokeWidth={3} />
                </span>
                {t}
              </li>
            ))}
          </ul>
        </Container>

        {/* Stats strip */}
        <Container className="relative pb-8">
          <dl className="grid grid-cols-2 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm md:grid-cols-4">
            {STATS.map((s, i) => (
              <div
                key={s.label}
                className={cn(
                  'flex flex-col gap-1 px-6 py-6 md:px-8',
                  i % 2 === 1 && 'border-l border-border/60',
                  i >= 2 && 'border-t border-border/60 md:border-t-0',
                  i === 2 && 'md:border-l',
                )}
              >
                <dt className="order-2 text-[13px] text-muted-foreground">{s.label}</dt>
                <dd className="order-1 text-[28px] leading-none font-semibold tracking-[-0.03em] tabular-nums">
                  {s.value}
                </dd>
              </div>
            ))}
          </dl>
        </Container>
      </section>

      {/* ── Tool grid ── */}
      <section id="tools" className="scroll-mt-16 py-20 md:py-28" aria-labelledby="tools-title">
        <Container>
          <div className="flex flex-col gap-8 md:flex-row md:items-end md:justify-between">
            <div className="max-w-xl space-y-3">
              <p className="text-[13px] font-semibold text-primary">The toolkit</p>
              <h2 id="tools-title" className="text-3xl font-semibold tracking-[-0.03em] md:text-[40px] md:leading-tight">
                One place for every document task
              </h2>
              <p className="text-base leading-relaxed text-muted-foreground">
                Pick a tool to get started. There's nothing to install and nothing to sign up for.
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Filter tools"
              className="flex max-w-full items-center gap-0.5 self-start overflow-x-auto rounded-xl bg-secondary p-1 scrollbar-thin md:self-auto"
            >
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={filter === f.id}
                  onClick={() => setFilter(f.id)}
                  className={cn(
                    'h-8 rounded-[9px] px-3 text-[13px] font-medium whitespace-nowrap transition-[color,background-color,box-shadow] duration-150',
                    filter === f.id
                      ? 'bg-card text-foreground shadow-sm ring-1 ring-border/50'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <ul className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tools.map((tool) => {
              const Icon = tool.icon
              return (
                <li key={tool.id} className="flex">
                  <Link
                    to={tool.route}
                    className="group relative flex w-full flex-col rounded-2xl border border-border/70 bg-card p-6 shadow-xs transition-[transform,box-shadow,border-color] duration-300 ease-out-soft hover:-translate-y-1 hover:border-border hover:shadow-lg focus-visible:-translate-y-1 focus-visible:shadow-lg"
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex size-11 items-center justify-center rounded-xl bg-secondary text-foreground/70 ring-1 ring-border/60 transition-colors duration-300 group-hover:bg-primary group-hover:text-primary-foreground group-hover:ring-primary">
                        <Icon className="size-5" />
                      </div>
                      {tool.ai ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary/8 px-2 py-0.5 text-[11.5px] font-medium text-primary">
                          <Sparkles className="size-3" /> Local AI
                        </span>
                      ) : (
                        <ArrowUpRight className="size-4 text-muted-foreground/40 transition-[transform,color] duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary" />
                      )}
                    </div>
                    <h3 className="mt-6 text-base font-semibold tracking-[-0.015em] text-foreground">{tool.shortName}</h3>
                    <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-muted-foreground">{tool.description}</p>
                  </Link>
                </li>
              )
            })}
          </ul>
        </Container>
      </section>

      {/* ── Why ── */}
      <section id="why" className="scroll-mt-16 border-y border-border/60 bg-sidebar py-20 md:py-28" aria-labelledby="why-title">
        <Container>
          <div className="mx-auto max-w-2xl space-y-3 text-center">
            <p className="text-[13px] font-semibold text-primary">Why PaperFlow</p>
            <h2 id="why-title" className="text-3xl font-semibold tracking-[-0.03em] md:text-[40px] md:leading-tight">
              Built for people who'd rather not upload their documents
            </h2>
          </div>
          <div className="mt-14 grid gap-4 md:grid-cols-3">
            {PILLARS.map((p) => {
              const Icon = p.icon
              return (
                <div key={p.title} className="rounded-2xl border border-border/70 bg-card p-7 shadow-sm">
                  <div className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/15">
                    <Icon className="size-5" />
                  </div>
                  <h3 className="mt-6 text-[17px] font-semibold tracking-[-0.015em]">{p.title}</h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{p.text}</p>
                </div>
              )
            })}
          </div>
        </Container>
      </section>

      {/* ── FAQ (same content as the FAQPage structured data) ── */}
      <section id="faq" className="scroll-mt-16 py-20 md:py-28" aria-labelledby="faq-title">
        <Container className="grid gap-12 lg:grid-cols-[1fr_1.6fr]">
          <div className="space-y-3">
            <p className="text-[13px] font-semibold text-primary">FAQ</p>
            <h2 id="faq-title" className="text-3xl font-semibold tracking-[-0.03em] md:text-[40px] md:leading-tight">
              Frequently asked questions
            </h2>
            <p className="text-base leading-relaxed text-muted-foreground">
              Can't find an answer?{' '}
              <a
                href={`${REPO_URL}/issues`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-primary"
              >
                Ask on GitHub
              </a>
              .
            </p>
          </div>
          <div className="divide-y divide-border/70 rounded-2xl border border-border/70 bg-card px-6 shadow-sm">
            {SEO.faq.map((f) => (
              <details key={f.q} className="group py-5 [&_summary::-webkit-details-marker]:hidden">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-medium text-foreground">
                  <h3>{f.q}</h3>
                  <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
                </summary>
                <p className="mt-3 pr-8 text-[15px] leading-relaxed text-muted-foreground">{f.a}</p>
              </details>
            ))}
          </div>
        </Container>
      </section>

      {/* ── Closing CTA ── */}
      <section className="py-20 md:py-28">
        <Container>
          <div className="relative overflow-hidden rounded-3xl bg-[oklch(0.2_0.02_272)] px-8 py-14 text-center text-white shadow-xl dark:bg-[oklch(0.17_0.02_272)] dark:ring-1 dark:ring-white/10 md:px-16 md:py-20">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-32 left-1/2 h-72 w-[640px] -translate-x-1/2 rounded-full bg-primary/40 blur-[100px]"
            />
            <div className="relative mx-auto max-w-2xl">
              <h2 className="text-3xl font-semibold tracking-[-0.03em] md:text-[40px] md:leading-tight">
                Your next PDF is a drag and drop away
              </h2>
              <p className="mt-4 text-base leading-relaxed opacity-70 md:text-lg">
                Open the app and drop in a file. It works instantly, with no account and no upload.
              </p>
              <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Button size="lg" className="w-full px-7 sm:w-auto" asChild>
                  <Link to="/dashboard">
                    Open PaperFlow
                    <ArrowRight className="size-4" />
                  </Link>
                </Button>
                <Button
                  size="lg"
                  variant="ghost"
                  className="w-full px-6 text-white/80 hover:bg-white/10 hover:text-white sm:w-auto"
                  asChild
                >
                  <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
                    <GitHubMark className="size-4" />
                    Contribute on GitHub
                  </a>
                </Button>
              </div>
            </div>
          </div>
        </Container>
      </section>
    </>
  )
}
