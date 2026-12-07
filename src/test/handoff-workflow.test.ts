import { describe, expect, it, beforeEach } from 'vitest'
import { PDFDocument } from '@cantoo/pdf-lib'
import { handoff, matchesAccept, takeHandoff, suggestTools, recordOutput, clearLastOutput, nextStepsAfter } from '@/lib/handoff'
import { orderSteps, runWorkflow, validateSteps, type WorkflowStep } from '@/lib/pdf/workflow'

const pdfFile = (name = 'a.pdf') => new File([new Uint8Array([37, 80, 68, 70])], name, { type: 'application/pdf' })
const pngFile = (name = 'p.png') => new File([new Uint8Array([1])], name, { type: 'image/png' })

async function makePdfFile(name: string, pages: number): Promise<File> {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pages; i++) doc.addPage([300, 400])
  return new File([(await doc.save()) as BlobPart], name, { type: 'application/pdf' })
}

describe('handoff', () => {
  beforeEach(() => {
    takeHandoff('/compress', undefined, true) // clear anything left over
    clearLastOutput()
  })

  it('matches accept strings by extension, mime and wildcard', () => {
    expect(matchesAccept(pdfFile(), '.pdf,application/pdf')).toBe(true)
    expect(matchesAccept(pngFile(), '.pdf,application/pdf')).toBe(false)
    expect(matchesAccept(pngFile(), 'image/*')).toBe(true)
    expect(matchesAccept(pdfFile('X.PDF'), '.pdf')).toBe(true)
    expect(matchesAccept(pdfFile(), undefined)).toBe(true)
  })

  it('delivers files once, only to the intended route and a fitting dropzone', () => {
    handoff([pdfFile()], '/compress?x=1')
    expect(takeHandoff('/split')).toBeNull()
    expect(takeHandoff('/compress', 'image/*')).toBeNull() // wrong kind: stays parked
    const got = takeHandoff('/compress', '.pdf')
    expect(got).toHaveLength(1)
    expect(takeHandoff('/compress', '.pdf')).toBeNull()
  })

  it('gives single-file dropzones one file and multi-file dropzones all', () => {
    handoff([pdfFile('1.pdf'), pdfFile('2.pdf')], '/merge')
    expect(takeHandoff('/merge', '.pdf', true)).toHaveLength(2)
    handoff([pdfFile('1.pdf'), pdfFile('2.pdf')], '/split')
    expect(takeHandoff('/split', '.pdf', false)).toHaveLength(1)
  })

  it('suggests tools by file type', () => {
    expect(suggestTools([pngFile()])[0]).toBe('scan')
    expect(suggestTools([pdfFile(), pdfFile()])[0]).toBe('merge')
    expect(suggestTools([pdfFile()])).toContain('compress')
    expect(nextStepsAfter('/compress')).not.toContain('compress')
  })

  it('records PDF outputs only', () => {
    expect(() => recordOutput(new Blob(['x'], { type: 'text/plain' }), 'notes.txt')).not.toThrow()
  })
})

describe('workflow', () => {
  it('always moves password protection to the end', () => {
    const steps: WorkflowStep[] = [
      { kind: 'protect', password: 'x', allowPrinting: true },
      { kind: 'reverse' },
    ]
    expect(orderSteps(steps).map((s) => s.kind)).toEqual(['reverse', 'protect'])
  })

  it('flags missing inputs before running', () => {
    expect(validateSteps([])).toHaveLength(1)
    expect(validateSteps([{ kind: 'protect', password: '', allowPrinting: true }])[0]).toMatch(/password/)
    expect(validateSteps([{ kind: 'reverse' }])).toEqual([])
  })

  it('merges inputs, then keeps pages, reverses, numbers and watermarks', async () => {
    const a = await makePdfFile('a.pdf', 2)
    const b = await makePdfFile('b.pdf', 3)
    const out = await runWorkflow(
      [a, b],
      [
        { kind: 'keepPages', pages: '1-4' },
        { kind: 'reverse' },
        { kind: 'pageNumbers', position: 'bottom-center', format: 'n-of-total', startAt: 1 },
        { kind: 'watermark', text: 'DRAFT ভূমিকা', opacity: 0.2, size: 50 },
        { kind: 'metadata', title: 'Report', author: 'Me' },
      ],
      { separately: false },
    )
    expect(out).toHaveLength(1)
    const doc = await PDFDocument.load(out[0].bytes)
    expect(doc.getPageCount()).toBe(4)
    expect(doc.getTitle()).toBe('Report')
  })

  it('processes files separately and can encrypt', async () => {
    const files = [await makePdfFile('one.pdf', 1), await makePdfFile('two.pdf', 2)]
    const steps: WorkflowStep[] = [
      { kind: 'protect', password: 'secret', allowPrinting: true },
      { kind: 'rotate', degrees: 90, pages: 'all' },
    ]
    const out = await runWorkflow(files, steps, { separately: true })
    expect(out.map((o) => o.name)).toEqual(['one-processed.pdf', 'two-processed.pdf'])
    await expect(PDFDocument.load(out[1].bytes)).rejects.toThrow()
    const opened = await PDFDocument.load(out[1].bytes, { password: 'secret' })
    expect(opened.getPage(0).getRotation().angle).toBe(90)
  })

  it('reports which step failed', async () => {
    const f = await makePdfFile('x.pdf', 2)
    await expect(runWorkflow([f], [{ kind: 'keepPages', pages: '9' }], { separately: false })).rejects.toThrow(/Keep only pages failed on x.pdf/)
  })
})
