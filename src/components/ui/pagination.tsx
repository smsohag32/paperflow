import * as React from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { SimpleSelect } from '@/components/ui/select'
import { cn } from '@/lib/utils/cn'

type PageToken = number | 'ellipsis-start' | 'ellipsis-end'

/** 1 … 4 5 6 … 12. Always 7 slots once there are more than 7 pages, so the bar doesn't jump around. */
export function getPageTokens(current: number, total: number): PageToken[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  if (current <= 4) return [1, 2, 3, 4, 5, 'ellipsis-end', total]
  if (current >= total - 3) return [1, 'ellipsis-start', total - 4, total - 3, total - 2, total - 1, total]
  return [1, 'ellipsis-start', current - 1, current, current + 1, 'ellipsis-end', total]
}

export interface PaginationProps {
  page: number
  pageCount: number
  total: number
  pageSize: number
  onPageChange: (page: number) => void
  pageSizeOptions?: number[]
  onPageSizeChange?: (size: number) => void
  /** Plural noun for the summary, e.g. "projects". */
  itemLabel?: string
  className?: string
}

export function Pagination({
  page,
  pageCount,
  total,
  pageSize,
  onPageChange,
  pageSizeOptions,
  onPageSizeChange,
  itemLabel = 'items',
  className,
}: PaginationProps) {
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, total)

  const stepBtn =
    'inline-flex h-9 items-center gap-1 rounded-[10px] px-2.5 text-[13px] font-medium text-foreground/80 transition-[background-color,color,box-shadow] hover:bg-secondary hover:text-foreground disabled:pointer-events-none disabled:opacity-40 focus-visible:ring-[3px] focus-visible:ring-ring outline-none'

  return (
    <div
      className={cn(
        'flex flex-col-reverse items-center justify-between gap-3 border-t border-border/60 pt-4 sm:flex-row',
        className,
      )}
    >
      <div className="flex items-center gap-3 text-[13px] text-muted-foreground">
        <p aria-live="polite" className="tabular-nums">
          Showing <span className="font-medium text-foreground">{from}</span>–
          <span className="font-medium text-foreground">{to}</span> of{' '}
          <span className="font-medium text-foreground">{total}</span> {itemLabel}
        </p>
        {pageSizeOptions && onPageSizeChange && (
          <div className="hidden items-center gap-2 md:flex">
            <span className="text-border">|</span>
            <SimpleSelect
              size="sm"
              ariaLabel="Items per page"
              className="h-8 w-[104px]"
              value={String(pageSize)}
              onValueChange={(v) => onPageSizeChange(Number(v))}
              options={pageSizeOptions.map((n) => ({ value: String(n), label: `${n} / page` }))}
            />
          </div>
        )}
      </div>

      {pageCount > 1 && (
        <nav aria-label="Pagination" className="flex items-center gap-1">
          <button
            type="button"
            className={stepBtn}
            onClick={() => onPageChange(page - 1)}
            disabled={page <= 1}
            aria-label="Previous page"
          >
            <ChevronLeft className="size-4" />
            <span className="hidden sm:inline">Previous</span>
          </button>

          {/* Numbered pages on wider screens */}
          <ul className="hidden items-center gap-1 sm:flex">
            {getPageTokens(page, pageCount).map((t) =>
              typeof t === 'number' ? (
                <li key={t}>
                  <button
                    type="button"
                    onClick={() => onPageChange(t)}
                    aria-label={`Page ${t}`}
                    aria-current={t === page ? 'page' : undefined}
                    className={cn(
                      'inline-flex size-9 items-center justify-center rounded-[10px] text-[13px] font-medium tabular-nums transition-[background-color,color,box-shadow] outline-none focus-visible:ring-[3px] focus-visible:ring-ring',
                      t === page
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : 'text-foreground/75 hover:bg-secondary hover:text-foreground',
                    )}
                  >
                    {t}
                  </button>
                </li>
              ) : (
                <li
                  key={t}
                  aria-hidden="true"
                  className="flex size-9 items-center justify-center text-muted-foreground"
                >
                  …
                </li>
              ),
            )}
          </ul>

          {/* Compact indicator on phones */}
          <span className="px-2 text-[13px] text-muted-foreground tabular-nums sm:hidden">
            Page <span className="font-medium text-foreground">{page}</span> of {pageCount}
          </span>

          <button
            type="button"
            className={stepBtn}
            onClick={() => onPageChange(page + 1)}
            disabled={page >= pageCount}
            aria-label="Next page"
          >
            <span className="hidden sm:inline">Next</span>
            <ChevronRight className="size-4" />
          </button>
        </nav>
      )}
    </div>
  )
}

function readStoredSize(key: string | undefined, fallback: number, options: number[]) {
  if (!key) return fallback
  try {
    const n = Number(localStorage.getItem(`pf-page-size:${key}`))
    return options.includes(n) ? n : fallback
  } catch {
    return fallback
  }
}

export interface PaginatedProps<T> {
  items: T[]
  children: (pageItems: T[]) => React.ReactNode
  pageSize?: number
  pageSizeOptions?: number[]
  /** Any value that, when it changes, sends the list back to page 1 (filters, search text). */
  resetKey?: unknown
  /** Remembers the chosen page size across visits. */
  storageKey?: string
  itemLabel?: string
  className?: string
}

/**
 * Self-contained pagination: wraps any list and renders only the current page.
 * Holds its own state, so it can be dropped into conditional render branches.
 */
export function Paginated<T>({
  items,
  children,
  pageSize: defaultSize = 12,
  pageSizeOptions = [12, 24, 48],
  resetKey,
  storageKey,
  itemLabel,
  className,
}: PaginatedProps<T>) {
  const [pageSize, setPageSize] = React.useState(() =>
    readStoredSize(storageKey, defaultSize, pageSizeOptions),
  )
  const [state, setState] = React.useState({ page: 1, key: resetKey })
  const topRef = React.useRef<HTMLDivElement>(null)

  // Any filter/search change sends the list back to page 1. Storing the new key
  // (React's "adjust state while rendering" pattern) means returning to an
  // earlier filter value doesn't resurrect the page that was open back then.
  let current = state
  if (!Object.is(state.key, resetKey)) {
    current = { page: 1, key: resetKey }
    setState(current)
  }

  const pageCount = Math.max(1, Math.ceil(items.length / pageSize))
  // Stay in range when items are deleted from the last page.
  const page = Math.min(current.page, pageCount)
  const pageItems = items.slice((page - 1) * pageSize, page * pageSize)

  const goTo = (p: number) => {
    setState({ page: Math.min(Math.max(1, p), pageCount), key: resetKey })
    // Bring the top of the list back into view if the user scrolled past it.
    const el = topRef.current
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const changeSize = (size: number) => {
    setPageSize(size)
    setState({ page: 1, key: resetKey })
    if (storageKey) {
      try {
        localStorage.setItem(`pf-page-size:${storageKey}`, String(size))
      } catch {
        /* storage unavailable: keep the in-memory choice */
      }
    }
  }

  const showControls = items.length > Math.min(...pageSizeOptions, pageSize)

  return (
    <div ref={topRef} className={cn('scroll-mt-24 space-y-5', className)}>
      <div key={`${page}-${pageSize}`} className="animate-in fade-in-0 duration-200">
        {children(pageItems)}
      </div>
      {showControls && (
        <Pagination
          page={page}
          pageCount={pageCount}
          total={items.length}
          pageSize={pageSize}
          onPageChange={goTo}
          pageSizeOptions={pageSizeOptions}
          onPageSizeChange={changeSize}
          itemLabel={itemLabel}
        />
      )}
    </div>
  )
}
