import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFName, PDFDict, PDFHexString, PDFString } from '@cantoo/pdf-lib'
import { assemblePages } from '@/lib/pdf/ops'
import { fillForm, inspectForm, valuesFromJson } from '@/lib/pdf/forms'
import { countItems, pageOutline, writeOutline, type OutlineItem } from '@/lib/pdf/outline'

async function makePdf(pages: [number, number][]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  pages.forEach((s) => doc.addPage(s))
  return doc.save()
}

async function makeForm(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([600, 800])
  const form = doc.getForm()
  const name = form.createTextField('applicant.name')
  name.addToPage(page, { x: 50, y: 700, width: 200, height: 20 })
  name.enableRequired()
  const agree = form.createCheckBox('agree')
  agree.addToPage(page, { x: 50, y: 650, width: 15, height: 15 })
  const color = form.createDropdown('color')
  color.addOptions(['Red', 'Green'])
  color.addToPage(page, { x: 50, y: 600, width: 100, height: 20 })
  const size = form.createRadioGroup('size')
  size.addOptionToPage('S', page, { x: 50, y: 550, width: 15, height: 15 })
  size.addOptionToPage('L', page, { x: 80, y: 550, width: 15, height: 15 })
  return doc.save()
}

describe('assemblePages', () => {
  it('reorders, duplicates, rotates and inserts blank pages across sources', async () => {
    const a = await makePdf([
      [100, 200],
      [110, 210],
    ])
    const b = await makePdf([[300, 400]])
    const bytes = await assemblePages(
      [a, b],
      [
        { source: 1, page: 0, rotation: 90 },
        { source: null, page: 0, rotation: 0 },
        { source: 0, page: 1, rotation: 0 },
        { source: 0, page: 1, rotation: -90 },
      ],
    )
    const out = await PDFDocument.load(bytes)
    const pages = out.getPages()
    expect(pages).toHaveLength(4)
    expect(pages[0].getSize()).toEqual({ width: 300, height: 400 })
    expect(pages[0].getRotation().angle).toBe(90)
    // Blank page copies the previous page's size
    expect(pages[1].getSize()).toEqual({ width: 300, height: 400 })
    expect(pages[2].getSize()).toEqual({ width: 110, height: 210 })
    expect(pages[3].getRotation().angle).toBe(270)
  })

  it('refuses an empty page list', async () => {
    await expect(assemblePages([await makePdf([[100, 100]])], [])).rejects.toThrow()
  })
})

describe('forms', () => {
  it('detects field kinds, positions and required flags', async () => {
    const info = await inspectForm(await makeForm())
    const byName = Object.fromEntries(info.fields.map((f) => [f.name, f]))
    expect(byName['applicant.name'].kind).toBe('text')
    expect(byName['applicant.name'].label).toBe('name')
    expect(byName['applicant.name'].required).toBe(true)
    const w = byName['applicant.name'].widgets[0]
    expect(w.pageIndex).toBe(0)
    // pdf-lib grows the rect by half the border width
    expect(Math.abs(w.x - 50)).toBeLessThanOrEqual(1)
    expect(Math.abs(w.y - 700)).toBeLessThanOrEqual(1)
    expect(byName.agree.kind).toBe('checkbox')
    expect(byName.color).toMatchObject({ kind: 'dropdown', options: ['Red', 'Green'] })
    expect(byName.size).toMatchObject({ kind: 'radio', options: ['S', 'L'] })
    // Reading order: top of the page first
    expect(info.fields[0].name).toBe('applicant.name')
  })

  it('fills values that survive a round trip', async () => {
    const filled = await fillForm(await makeForm(), {
      'applicant.name': 'Ada Lovelace',
      agree: true,
      color: 'Green',
      size: 'L',
    })
    const info = await inspectForm(filled)
    const v = Object.fromEntries(info.fields.map((f) => [f.name, f.value]))
    expect(v).toMatchObject({ 'applicant.name': 'Ada Lovelace', agree: true, color: 'Green', size: 'L' })
  })

  it('flattening removes the fields', async () => {
    const filled = await fillForm(await makeForm(), { 'applicant.name': 'X' }, { flatten: true })
    const info = await inspectForm(filled)
    expect(info.fields).toHaveLength(0)
  })

  it('imports only known fields from JSON', async () => {
    const info = await inspectForm(await makeForm())
    const v = valuesFromJson('{"agree": true, "unknown": "x", "color": "Red"}', info.fields)
    expect(v).toEqual({ agree: true, color: 'Red' })
    expect(() => valuesFromJson('[1,2]', info.fields)).toThrow()
  })
})

describe('outline', () => {
  function readTitles(doc: PDFDocument): { title: string; depth: number }[] {
    const out: { title: string; depth: number }[] = []
    const root = doc.catalog.lookup(PDFName.of('Outlines'), PDFDict)
    const walk = (first: unknown, depth: number) => {
      let node = first instanceof PDFDict ? first : undefined
      while (node) {
        const t = node.lookup(PDFName.of('Title'))
        out.push({ title: t instanceof PDFHexString || t instanceof PDFString ? t.decodeText() : '', depth })
        walk(node.lookup(PDFName.of('First')), depth + 1)
        const nx = node.lookup(PDFName.of('Next'))
        node = nx instanceof PDFDict ? nx : undefined
      }
    }
    walk(root.lookup(PDFName.of('First')), 0)
    return out
  }

  it('writes a nested outline with Unicode titles', async () => {
    const items: OutlineItem[] = [
      { id: '1', title: 'Introduction', pageIndex: 0, children: [{ id: '1a', title: 'ভূমিকা', pageIndex: 1, children: [] }] },
      { id: '2', title: 'Results', pageIndex: 2, children: [] },
    ]
    const bytes = await writeOutline(
      await makePdf([
        [100, 100],
        [100, 100],
        [100, 100],
      ]),
      items,
    )
    const doc = await PDFDocument.load(bytes)
    expect(readTitles(doc)).toEqual([
      { title: 'Introduction', depth: 0 },
      { title: 'ভূমিকা', depth: 1 },
      { title: 'Results', depth: 0 },
    ])
    expect(doc.catalog.get(PDFName.of('PageMode'))).toEqual(PDFName.of('UseOutlines'))
  })

  it('removes the outline when given no items', async () => {
    const withOutline = await writeOutline(await makePdf([[100, 100]]), pageOutline(1))
    const cleared = await writeOutline(withOutline, [])
    const doc = await PDFDocument.load(cleared)
    expect(doc.catalog.get(PDFName.of('Outlines'))).toBeUndefined()
  })

  it('counts nested items', () => {
    expect(countItems(pageOutline(3))).toBe(3)
  })
})
