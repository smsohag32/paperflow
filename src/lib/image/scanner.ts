import { enhanceImageData, SCAN_PRESETS, type EnhanceSettings } from './enhance'

/**
 * Phone-camera document scanning: find the page in a photo, flatten its
 * perspective, and clean it up. Pure canvas math, no OpenCV download.
 */

export interface Point {
  x: number
  y: number
}
/** Corners in source-image pixels: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Point, Point, Point, Point]

export type ScanFilter = 'original' | 'magic' | 'gray' | 'bw'

export const SCAN_FILTERS: { value: ScanFilter; label: string }[] = [
  { value: 'magic', label: 'Auto (clean)' },
  { value: 'original', label: 'Original' },
  { value: 'gray', label: 'Grayscale' },
  { value: 'bw', label: 'Black & White' },
]

export function fullQuad(w: number, h: number, inset = 0): Quad {
  const ix = w * inset
  const iy = h * inset
  return [
    { x: ix, y: iy },
    { x: w - ix, y: iy },
    { x: w - ix, y: h - iy },
    { x: ix, y: h - iy },
  ]
}

function otsu(hist: Uint32Array, total: number): number {
  let sum = 0
  for (let i = 0; i < 256; i++) sum += i * hist[i]
  let sumB = 0
  let wB = 0
  let best = 0
  let thr = 127
  for (let t = 0; t < 256; t++) {
    wB += hist[t]
    if (!wB) continue
    const wF = total - wB
    if (!wF) break
    sumB += t * hist[t]
    const mB = sumB / wB
    const mF = (sum - sumB) / wF
    const between = wB * wF * (mB - mF) ** 2
    if (between > best) {
      best = between
      thr = t
    }
  }
  return thr
}

/**
 * Detect the page's four corners. Assumes the page is brighter than what it
 * lies on (true for most paper on desks/tables). Returns null if unsure.
 */
export function detectDocumentQuad(source: CanvasImageSource, width: number, height: number): Quad | null {
  const maxSide = 360
  const s = Math.min(1, maxSide / Math.max(width, height))
  const w = Math.max(16, Math.round(width * s))
  const h = Math.max(16, Math.round(height * s))
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.filter = 'blur(2px)'
  ctx.drawImage(source, 0, 0, w, h)
  const { data } = ctx.getImageData(0, 0, w, h)

  const gray = new Uint8Array(w * h)
  const hist = new Uint32Array(256)
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    const g = (data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114) / 1000
    gray[i] = g
    hist[g | 0]++
  }
  const thr = otsu(hist, gray.length)

  // Mask of bright pixels, then keep the connected region touching the image centre (or the largest).
  const mask = new Uint8Array(w * h)
  for (let i = 0; i < gray.length; i++) mask[i] = gray[i] > thr ? 1 : 0

  const label = new Int32Array(w * h).fill(-1)
  let bestLabel = -1
  let bestSize = 0
  const centre = (h >> 1) * w + (w >> 1)
  let centreLabel = -1
  const stack: number[] = []
  let next = 0
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || label[i] >= 0) continue
    let size = 0
    stack.push(i)
    label[i] = next
    while (stack.length) {
      const q = stack.pop()!
      size++
      const x = q % w
      const y = (q / w) | 0
      const visit = (n: number) => {
        if (mask[n] && label[n] < 0) {
          label[n] = next
          stack.push(n)
        }
      }
      if (x > 0) visit(q - 1)
      if (x < w - 1) visit(q + 1)
      if (y > 0) visit(q - w)
      if (y < h - 1) visit(q + w)
    }
    if (size > bestSize) {
      bestSize = size
      bestLabel = next
    }
    next++
  }
  if (label[centre] >= 0) centreLabel = label[centre]
  const target = centreLabel >= 0 ? centreLabel : bestLabel
  if (target < 0) return null

  // Extreme points along the diagonals give the corners of a roughly rectangular blob.
  let tl = { v: Infinity, x: 0, y: 0 }
  let br = { v: -Infinity, x: 0, y: 0 }
  let tr = { v: -Infinity, x: 0, y: 0 }
  let bl = { v: Infinity, x: 0, y: 0 }
  let area = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (label[y * w + x] !== target) continue
      area++
      const sum = x + y
      const diff = x - y
      if (sum < tl.v) tl = { v: sum, x, y }
      if (sum > br.v) br = { v: sum, x, y }
      if (diff > tr.v) tr = { v: diff, x, y }
      if (diff < bl.v) bl = { v: diff, x, y }
    }
  }
  const frac = area / (w * h)
  // Too small = probably noise. Nearly everything = the photo is already just the page.
  if (frac < 0.15 || frac > 0.97) return null
  const quad: Quad = [tl, tr, br, bl].map((p) => ({ x: p.x / s, y: p.y / s })) as Quad
  // Reject degenerate shapes.
  if (polygonArea(quad) < width * height * 0.12) return null
  return quad
}

function polygonArea(q: Quad) {
  let a = 0
  for (let i = 0; i < 4; i++) {
    const p = q[i]
    const n = q[(i + 1) % 4]
    a += p.x * n.y - n.x * p.y
  }
  return Math.abs(a) / 2
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

/** Solve the 8-parameter homography mapping unit-rect corners to `quad`. */
function homography(quad: Quad, w: number, h: number): number[] {
  const src: Point[] = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ]
  const A: number[][] = []
  const b: number[] = []
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i]
    const { x: u, y: v } = quad[i]
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y])
    b.push(u)
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y])
    b.push(v)
  }
  // Gaussian elimination with partial pivoting.
  const n = 8
  for (let col = 0; col < n; col++) {
    let piv = col
    for (let r = col + 1; r < n; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r
    ;[A[col], A[piv]] = [A[piv], A[col]]
    ;[b[col], b[piv]] = [b[piv], b[col]]
    const d = A[col][col] || 1e-12
    for (let r = 0; r < n; r++) {
      if (r === col) continue
      const f = A[r][col] / d
      if (!f) continue
      for (let k = col; k < n; k++) A[r][k] -= f * A[col][k]
      b[r] -= f * b[col]
    }
  }
  return b.map((v, i) => v / A[i][i])
}

/**
 * Flatten the region inside `quad` into an upright rectangle.
 * Output size follows the quad's edge lengths, capped at `maxSide` pixels.
 */
export function warpQuad(source: HTMLCanvasElement, quad: Quad, maxSide = 2400): HTMLCanvasElement {
  let outW = Math.max(dist(quad[0], quad[1]), dist(quad[3], quad[2]))
  let outH = Math.max(dist(quad[0], quad[3]), dist(quad[1], quad[2]))
  const k = Math.min(1, maxSide / Math.max(outW, outH))
  outW = Math.max(1, Math.round(outW * k))
  outH = Math.max(1, Math.round(outH * k))

  const sctx = source.getContext('2d', { willReadFrequently: true })!
  const sw = source.width
  const sh = source.height
  const sdata = sctx.getImageData(0, 0, sw, sh).data
  const out = document.createElement('canvas')
  out.width = outW
  out.height = outH
  const octx = out.getContext('2d')!
  const img = octx.createImageData(outW, outH)
  const o = img.data
  const [a, b, c, d, e, f, g, hh] = homography(quad, outW, outH)

  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const den = g * x + hh * y + 1
      const u = (a * x + b * y + c) / den
      const v = (d * x + e * y + f) / den
      const di = (y * outW + x) * 4
      if (u < 0 || v < 0 || u >= sw - 1 || v >= sh - 1) {
        o[di] = o[di + 1] = o[di + 2] = 255
        o[di + 3] = 255
        continue
      }
      // Bilinear sample
      const x0 = u | 0
      const y0 = v | 0
      const fx = u - x0
      const fy = v - y0
      const i00 = (y0 * sw + x0) * 4
      const i10 = i00 + 4
      const i01 = i00 + sw * 4
      const i11 = i01 + 4
      for (let ch = 0; ch < 3; ch++) {
        const top = sdata[i00 + ch] * (1 - fx) + sdata[i10 + ch] * fx
        const bot = sdata[i01 + ch] * (1 - fx) + sdata[i11 + ch] * fx
        o[di + ch] = top * (1 - fy) + bot * fy
      }
      o[di + 3] = 255
    }
  }
  octx.putImageData(img, 0, 0)
  return out
}

export function rotateCanvas(src: HTMLCanvasElement, deg: 90 | 180 | 270): HTMLCanvasElement {
  const out = document.createElement('canvas')
  const swap = deg !== 180
  out.width = swap ? src.height : src.width
  out.height = swap ? src.width : src.height
  const ctx = out.getContext('2d')!
  ctx.translate(out.width / 2, out.height / 2)
  ctx.rotate((deg * Math.PI) / 180)
  ctx.drawImage(src, -src.width / 2, -src.height / 2)
  return out
}

const FILTER_SETTINGS: Record<Exclude<ScanFilter, 'original'>, EnhanceSettings> = {
  magic: { preset: 'document', rotation: 0, ...SCAN_PRESETS.document.settings },
  gray: { preset: 'book', rotation: 0, ...SCAN_PRESETS.book.settings },
  bw: { preset: 'receipt', rotation: 0, ...SCAN_PRESETS.receipt.settings },
}

export function applyScanFilter(src: HTMLCanvasElement, filter: ScanFilter): HTMLCanvasElement {
  if (filter === 'original') return src
  const ctx = src.getContext('2d', { willReadFrequently: true })!
  const data = ctx.getImageData(0, 0, src.width, src.height)
  const outData = enhanceImageData(data, FILTER_SETTINGS[filter])
  const out = document.createElement('canvas')
  out.width = src.width
  out.height = src.height
  out.getContext('2d')!.putImageData(outData, 0, 0)
  return out
}

export function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/jpeg', quality = 0.88): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), type, quality),
  )
}

/** Decode any image file into a canvas (respecting EXIF orientation where supported). */
export async function fileToCanvas(file: Blob, maxSide = 3200): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions)
  try {
    const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * k)
    c.height = Math.round(bmp.height * k)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    return c
  } finally {
    bmp.close()
  }
}
