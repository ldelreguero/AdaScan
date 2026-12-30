import { orderQuadrilateral, type Corner } from './corners'

/** Lado máximo con el que se trabaja cualquier foto. */
export const WORKING_MAX_DIMENSION = 2000

export function fitWithin(width: number, height: number, maxDimension: number) {
  const scale = Math.min(1, maxDimension / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

type Vec = [number, number, number]
const crossV = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const dist = (a: Corner, b: Corner) => Math.hypot(a.x - b.x, a.y - b.y)

/**
 * Estima la proporción real ancho/alto del rectángulo fotografiado
 * (método de Zhang y He) suponiendo una focal típica de celular.
 */
export function estimateAspectRatio(corners: Corner[], imageWidth: number, imageHeight: number): number {
  const [tl, tr, br, bl] = corners
  const naive = Math.max(dist(tl, tr), dist(bl, br)) / Math.max(dist(tl, bl), dist(tr, br))
  const focal = 0.8 * Math.max(imageWidth, imageHeight)
  const v = (p: Corner): Vec => [(p.x - imageWidth / 2) / focal, (p.y - imageHeight / 2) / focal, 1]
  const m1 = v(tl), m2 = v(tr), m3 = v(bl), m4 = v(br)
  const k2 = dot(crossV(m1, m4), m3) / dot(crossV(m2, m4), m3)
  const k3 = dot(crossV(m1, m4), m2) / dot(crossV(m3, m4), m2)
  const n2: Vec = [k2 * m2[0] - m1[0], k2 * m2[1] - m1[1], k2 - 1]
  const n3: Vec = [k3 * m3[0] - m1[0], k3 * m3[1] - m1[1], k3 - 1]
  const ratio = Math.sqrt(dot(n2, n2) / dot(n3, n3))
  if (!Number.isFinite(ratio) || ratio <= 0) return naive
  return Math.max(naive / 1.6, Math.min(naive * 1.6, ratio))
}

/** Homografía que lleva los puntos `from` a los puntos `to`. */
function solveHomography(from: Corner[], to: Corner[]): number[] {
  const rows: number[][] = []
  for (let i = 0; i < 4; i += 1) {
    const { x, y } = from[i]
    const { x: u, y: v } = to[i]
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v])
  }
  for (let c = 0; c < 8; c += 1) {
    let pivot = c
    for (let r = c + 1; r < 8; r += 1) if (Math.abs(rows[r][c]) > Math.abs(rows[pivot][c])) pivot = r
    if (Math.abs(rows[pivot][c]) < 1e-10) throw new Error('No se pudo resolver la homografía')
    ;[rows[pivot], rows[c]] = [rows[c], rows[pivot]]
    const divisor = rows[c][c]
    for (let i = c; i < 9; i += 1) rows[c][i] /= divisor
    for (let r = 0; r < 8; r += 1) {
      if (r === c) continue
      const factor = rows[r][c]
      for (let i = c; i < 9; i += 1) rows[r][i] -= factor * rows[c][i]
    }
  }
  return rows.map((row) => row[8])
}

export function warpPerspective(source: Uint8ClampedArray, sourceWidth: number, sourceHeight: number, corners: Corner[]) {
  const quad = orderQuadrilateral(corners)
  const [tl, tr, br, bl] = quad
  const ratio = estimateAspectRatio(quad, sourceWidth, sourceHeight)
  const measuredWidth = Math.max(dist(tl, tr), dist(bl, br))
  const measuredHeight = Math.max(dist(tl, bl), dist(tr, br))
  // Se conserva la resolución del lado menos acortado por la perspectiva.
  const fullHeight = Math.max(measuredHeight, measuredWidth / ratio)
  const { width, height } = fitWithin(fullHeight * ratio, fullHeight, WORKING_MAX_DIMENSION)
  if (width < 10 || height < 10) throw new Error('El documento detectado es demasiado pequeño')

  const target = [{ x: 0, y: 0 }, { x: width - 1, y: 0 }, { x: width - 1, y: height - 1 }, { x: 0, y: height - 1 }]
  const [a, b, c, d, e, f, g, h] = solveHomography(target, quad)
  const data = new Uint8ClampedArray(width * height * 4)
  const maxX = sourceWidth - 1, maxY = sourceHeight - 1
  let o = 0
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1, o += 4) {
      const w = g * x + h * y + 1
      const px = (a * x + b * y + c) / w, py = (d * x + e * y + f) / w
      if (px < -2 || py < -2 || px > maxX + 2 || py > maxY + 2) {
        // Zona de la hoja que quedó fuera de la foto.
        data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 255
        continue
      }
      const sx = Math.min(maxX, Math.max(0, px))
      const sy = Math.min(maxY, Math.max(0, py))
      const x0 = sx | 0, y0 = sy | 0
      const fx = sx - x0, fy = sy - y0
      const i00 = (y0 * sourceWidth + x0) * 4
      const i10 = x0 < maxX ? i00 + 4 : i00
      const i01 = y0 < maxY ? i00 + sourceWidth * 4 : i00
      const i11 = i01 + (i10 - i00)
      for (let ch = 0; ch < 3; ch += 1) {
        const top = source[i00 + ch] + (source[i10 + ch] - source[i00 + ch]) * fx
        const bottom = source[i01 + ch] + (source[i11 + ch] - source[i01 + ch]) * fx
        data[o + ch] = top + (bottom - top) * fy
      }
      data[o + 3] = 255
    }
  }
  return { data, width, height }
}
