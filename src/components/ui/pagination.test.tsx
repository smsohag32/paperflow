import { fireEvent, render, screen, within } from '@testing-library/react'
import { getPageTokens, Paginated } from '@/components/ui/pagination'

const items = (n: number) => Array.from({ length: n }, (_, i) => `item-${i + 1}`)

function List({ data, resetKey }: { data: string[]; resetKey?: unknown }) {
  return (
    <Paginated items={data} pageSize={5} pageSizeOptions={[5, 10]} resetKey={resetKey} itemLabel="items">
      {(page) => (
        <ul aria-label="data">
          {page.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
    </Paginated>
  )
}

const visible = () =>
  within(screen.getByRole('list', { name: 'data' }))
    .getAllByRole('listitem')
    .map((li) => li.textContent)

describe('getPageTokens', () => {
  it('lists every page when there are 7 or fewer', () => {
    expect(getPageTokens(3, 5)).toEqual([1, 2, 3, 4, 5])
  })
  it('keeps a fixed 7-slot layout with ellipses', () => {
    expect(getPageTokens(1, 12)).toEqual([1, 2, 3, 4, 5, 'ellipsis-end', 12])
    expect(getPageTokens(6, 12)).toEqual([1, 'ellipsis-start', 5, 6, 7, 'ellipsis-end', 12])
    expect(getPageTokens(12, 12)).toEqual([1, 'ellipsis-start', 8, 9, 10, 11, 12])
  })
})

describe('Paginated', () => {
  it('renders only the current page and moves between pages', () => {
    render(<List data={items(12)} />)
    expect(visible()).toEqual(['item-1', 'item-2', 'item-3', 'item-4', 'item-5'])
    expect(screen.getByText(/Showing/).textContent).toMatch(/1–5 of 12 items/)

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(visible()[0]).toBe('item-6')
    expect(screen.getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page')

    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }))
    expect(visible()).toEqual(['item-11', 'item-12'])
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled()
  })

  it('returns to page 1 on every filter change, including back to an earlier filter', () => {
    const { rerender } = render(<List data={items(12)} resetKey="a" />)
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    expect(visible()[0]).toBe('item-6')

    rerender(<List data={items(12)} resetKey="b" />)
    expect(visible()[0]).toBe('item-1')
    rerender(<List data={items(12)} resetKey="a" />)
    expect(visible()[0]).toBe('item-1')
  })

  it('stays in range when items on the last page are deleted', () => {
    const { rerender } = render(<List data={items(11)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }))
    expect(visible()).toEqual(['item-11'])

    rerender(<List data={items(10)} />)
    expect(visible()[0]).toBe('item-6')
  })

  it('hides the controls when everything fits on one page', () => {
    render(<List data={items(4)} />)
    expect(screen.queryByRole('navigation', { name: 'Pagination' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Showing/)).not.toBeInTheDocument()
  })
})
