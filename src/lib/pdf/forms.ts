import type { PDFDocument, PDFField } from '@cantoo/pdf-lib'
import { loadPdfDoc, loadPdfLib, savePdf } from './pdflib'

/**
 * Fillable PDF (AcroForm) support: discover fields, fill them, optionally flatten.
 * XFA-only forms are not supported by pdf-lib; those report zero fields.
 */

export type FormFieldKind = 'text' | 'multiline' | 'checkbox' | 'radio' | 'dropdown' | 'list' | 'signature' | 'button'

export interface FormWidgetBox {
  pageIndex: number
  /** PDF user-space rectangle (origin bottom-left). */
  x: number
  y: number
  width: number
  height: number
}

export interface FormFieldInfo {
  name: string
  /** Last component of the dotted field name, nicer to show. */
  label: string
  kind: FormFieldKind
  required: boolean
  readOnly: boolean
  /** text/multiline: string · checkbox: boolean · radio/dropdown: string · list: string[] */
  value: string | boolean | string[]
  options: string[]
  maxLength?: number
  widgets: FormWidgetBox[]
}

export type FormValues = Record<string, string | boolean | string[]>

export interface FormInspection {
  fields: FormFieldInfo[]
  pageCount: number
  /** Visible page box (crop box) per page, in PDF user space. */
  pageBoxes: { x: number; y: number; width: number; height: number }[]
  hasXfa: boolean
}

async function classify(field: PDFField): Promise<Pick<FormFieldInfo, 'kind' | 'value' | 'options' | 'maxLength'>> {
  const lib = await loadPdfLib()
  if (field instanceof lib.PDFTextField) {
    return {
      kind: field.isMultiline() ? 'multiline' : 'text',
      value: field.getText() ?? '',
      options: [],
      maxLength: field.getMaxLength(),
    }
  }
  if (field instanceof lib.PDFCheckBox) return { kind: 'checkbox', value: field.isChecked(), options: [] }
  if (field instanceof lib.PDFRadioGroup) {
    return { kind: 'radio', value: field.getSelected() ?? '', options: field.getOptions() }
  }
  if (field instanceof lib.PDFDropdown) {
    return { kind: 'dropdown', value: field.getSelected()[0] ?? '', options: field.getOptions() }
  }
  if (field instanceof lib.PDFOptionList) {
    return { kind: 'list', value: field.getSelected(), options: field.getOptions() }
  }
  if (field instanceof lib.PDFSignature) return { kind: 'signature', value: '', options: [] }
  return { kind: 'button', value: '', options: [] }
}

function widgetBoxes(doc: PDFDocument, field: PDFField): FormWidgetBox[] {
  const pages = doc.getPages()
  const boxes: FormWidgetBox[] = []
  for (const w of field.acroField.getWidgets()) {
    const rect = w.getRectangle()
    const pRef = w.P()
    let pageIndex = pRef ? pages.findIndex((p) => p.ref === pRef) : -1
    if (pageIndex < 0) {
      // Many producers omit /P: find the page whose /Annots holds this widget.
      pageIndex = pages.findIndex((p) => {
        const annots = p.node.Annots()
        if (!annots) return false
        for (let i = 0; i < annots.size(); i++) {
          const a = annots.lookup(i)
          if (a === w.dict) return true
        }
        return false
      })
    }
    if (pageIndex >= 0) boxes.push({ pageIndex, ...rect })
  }
  return boxes
}

export async function inspectForm(data: Blob | ArrayBuffer | Uint8Array, password?: string): Promise<FormInspection> {
  const doc = await loadPdfDoc(data, { password })
  const form = doc.getForm()
  const hasXfa = (() => {
    try {
      return form.hasXFA()
    } catch {
      return false
    }
  })()
  const fields: FormFieldInfo[] = []
  for (const f of form.getFields()) {
    const name = f.getName()
    const info = await classify(f)
    fields.push({
      name,
      label: name.split('.').pop() || name,
      required: f.isRequired(),
      readOnly: f.isReadOnly(),
      widgets: widgetBoxes(doc, f),
      ...info,
    })
  }
  // Reading order: by page, then top-to-bottom, then left-to-right.
  fields.sort((a, b) => {
    const wa = a.widgets[0]
    const wb = b.widgets[0]
    if (!wa || !wb) return wa ? -1 : wb ? 1 : 0
    if (wa.pageIndex !== wb.pageIndex) return wa.pageIndex - wb.pageIndex
    if (Math.abs(wa.y - wb.y) > 4) return wb.y - wa.y
    return wa.x - wb.x
  })
  return {
    fields,
    pageCount: doc.getPageCount(),
    pageBoxes: doc.getPages().map((p) => p.getCropBox()),
    hasXfa,
  }
}

export interface FillOptions {
  password?: string
  /** Bake values into page content so they can no longer be edited. */
  flatten?: boolean
}

export async function fillForm(
  data: Blob | ArrayBuffer | Uint8Array,
  values: FormValues,
  opts: FillOptions = {},
): Promise<Uint8Array> {
  const lib = await loadPdfLib()
  const doc = await loadPdfDoc(data, { password: opts.password })
  const form = doc.getForm()
  for (const field of form.getFields()) {
    const name = field.getName()
    if (!(name in values) || field.isReadOnly()) continue
    const v = values[name]
    try {
      if (field instanceof lib.PDFTextField) {
        field.setText(typeof v === 'string' && v.length > 0 ? v : undefined)
      } else if (field instanceof lib.PDFCheckBox) {
        if (v) field.check()
        else field.uncheck()
      } else if (field instanceof lib.PDFRadioGroup) {
        if (typeof v === 'string' && v) field.select(v)
        else field.clear()
      } else if (field instanceof lib.PDFDropdown) {
        if (typeof v === 'string' && v) field.select(v)
        else field.clear()
      } else if (field instanceof lib.PDFOptionList) {
        const arr = Array.isArray(v) ? v : []
        if (arr.length) field.select(arr)
        else field.clear()
      }
    } catch (e) {
      const msg = (e as Error)?.message ?? ''
      if (/encode|WinAnsi/i.test(msg)) {
        throw new Error(
          `“${field.getName().split('.').pop()}”: this form's font can't show some characters you typed (e.g. Bangla). Use Latin characters for this field.`,
          { cause: e },
        )
      }
      throw e
    }
  }
  if (opts.flatten) form.flatten()
  doc.setProducer('PaperFlow AI')
  return savePdf(doc)
}

/** Values exported as JSON so a user can re-apply them to the same form later. */
export function valuesToJson(values: FormValues): string {
  return JSON.stringify(values, null, 2)
}

export function valuesFromJson(json: string, fields: FormFieldInfo[]): FormValues {
  const parsed = JSON.parse(json) as unknown
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Expected a JSON object of field values.')
  const known = new Set(fields.map((f) => f.name))
  const out: FormValues = {}
  for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
    if (!known.has(k)) continue
    if (typeof v === 'string' || typeof v === 'boolean') out[k] = v
    else if (Array.isArray(v)) out[k] = v.map(String)
  }
  return out
}
