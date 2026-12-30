import { orderQuadrilateral, type Corner } from './corners'
import {
  CHROMA_WEIGHT, createGradientMap, normalizeContrast, percentile, removeText, toDocumentChannels,
  type DocumentChannels, type GradientMap,
} from './adaptiveEdges'

export interface QuadrilateralDetection {
  corners: Corner[]
  confidence: number
}

interface Line { nx: number; ny: number; rho: number }
interface ScoredLine extends Line { angle: number; votes: number }
interface SideEvidence { support: number; contrast: number; fit: number; visible: number; outside: number[] }
interface Candidate { corners: Corner[]; confidence: number; score: number; area: number; partial: boolean }

const DEG = Math.PI / 180
const MIN_AREA = 0.1
const MAX_AREA = 1.1
const OUTSIDE_MARGIN = 0.12
const MAX_ANGLE_DEVIATION = 40 * DEG
const MAX_OPPOSITE_ANGLE = 38 * DEG
const MAX_OPPOSITE_RATIO = 2.2
const MAX_ASPECT = 4.5
const MIN_SIDE_CONTRAST = 6
const MIN_SIDE_SUPPORT = 0.45
const MIN_MEAN_SUPPORT = 0.68
const MIN_CONFIDENCE = 0.65
const MIN_VISIBLE = 0.4

export const DETECTION_MAX_DIMENSION = 400

const distance = (a: Corner, b: Corner) => Math.hypot(a.x - b.x, a.y - b.y)
const clamp01 = (value: number) => Math.max(0, Math.min(1, value))

function angleBetween(a: number, b: number): number {
  const difference = Math.abs(a - b) % Math.PI
  return Math.min(difference, Math.PI - difference)
}

export function polygonArea(points: Corner[]): number {
  let sum = 0
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index]
    const b = points[(index + 1) % points.length]
    sum += a.x * b.y - b.x * a.y
  }
  return Math.abs(sum) / 2
}

function cross(o: Corner, a: Corner, b: Corner): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
}

function lineThrough(a: Corner, b: Corner): Line {
  const length = distance(a, b) || 1
  const nx = -(b.y - a.y) / length
  const ny = (b.x - a.x) / length
  return { nx, ny, rho: nx * a.x + ny * a.y }
}

function intersect(a: Line, b: Line): Corner | null {
  const determinant = a.nx * b.ny - b.nx * a.ny
  if (Math.abs(determinant) < 0.3) return null
  return { x: (a.rho * b.ny - b.rho * a.ny) / determinant, y: (b.rho * a.nx - a.rho * b.nx) / determinant }
}

function quadFromLines(lines: Line[]): Corner[] | null {
  const corners: Corner[] = []
  for (let index = 0; index < 4; index += 1) {
    const point = intersect(lines[(index + 3) % 4], lines[index])
    if (!point) return null
    corners.push(point)
  }
  return orderQuadrilateral(corners)
}

/** Devuelve el área relativa si la figura puede ser una hoja fotografiada, o 0 si no. */
export function plausibleQuadArea(corners: Corner[], width: number, height: number): number {
  const marginX = width * OUTSIDE_MARGIN
  const marginY = height * OUTSIDE_MARGIN
  for (const point of corners) {
    if (point.x < -marginX || point.x > width + marginX || point.y < -marginY || point.y > height + marginY) return 0
  }
  const sides: number[] = []
  const directions: number[] = []
  for (let index = 0; index < 4; index += 1) {
    const previous = corners[(index + 3) % 4]
    const current = corners[index]
    const next = corners[(index + 1) % 4]
    if (cross(previous, current, next) <= 0) return 0
    const ax = previous.x - current.x, ay = previous.y - current.y
    const bx = next.x - current.x, by = next.y - current.y
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by)
    const angle = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb))))
    if (Math.abs(angle - Math.PI / 2) > MAX_ANGLE_DEVIATION) return 0
    sides.push(lb)
    directions.push(Math.atan2(by, bx))
  }
  for (const index of [0, 1]) {
    const a = sides[index], b = sides[index + 2]
    if (Math.max(a, b) / Math.min(a, b) > MAX_OPPOSITE_RATIO) return 0
    if (angleBetween(directions[index], directions[index + 2]) > MAX_OPPOSITE_ANGLE) return 0
  }
  const aspect = (sides[0] + sides[2]) / (sides[1] + sides[3])
  if (aspect > MAX_ASPECT || aspect < 1 / MAX_ASPECT) return 0
  const area = polygonArea(corners) / (width * height)
  return area < MIN_AREA || area > MAX_AREA ? 0 : area
}

// ---------- Candidatos por segmentación ----------

function otsu(values: Float32Array, low: number, high: number): number {
  const histogram = new Float64Array(128)
  const scale = 127 / Math.max(1e-6, high - low)
  for (let index = 0; index < values.length; index += 1) {
    histogram[Math.max(0, Math.min(127, Math.round((values[index] - low) * scale)))] += 1
  }
  let total = 0
  for (let bin = 0; bin < 128; bin += 1) total += bin * histogram[bin]
  let weight = 0, sum = 0, best = -1, threshold = 64
  for (let bin = 0; bin < 128; bin += 1) {
    weight += histogram[bin]
    sum += bin * histogram[bin]
    const rest = values.length - weight
    if (!weight || !rest) continue
    const difference = sum / weight - (total - sum) / rest
    const between = weight * rest * difference * difference
    if (between > best) {
      best = between
      threshold = bin
    }
  }
  return low + threshold / scale
}

function convexHull(points: Corner[]): Corner[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y)
  const build = (list: Corner[]) => {
    const hull: Corner[] = []
    for (const point of list) {
      while (hull.length >= 2 && cross(hull[hull.length - 2], hull[hull.length - 1], point) <= 0) hull.pop()
      hull.push(point)
    }
    hull.pop()
    return hull
  }
  return [...build(sorted), ...build(sorted.reverse())]
}

/** Reduce un polígono convexo a cuatro lados eliminando el lado que menos área agrega. */
function reduceToQuad(polygon: Corner[]): Corner[] | null {
  let points = polygon
  while (points.length > 4) {
    let bestIndex = -1
    let bestCost = Infinity
    let bestPoint: Corner | null = null
    const count = points.length
    for (let index = 0; index < count; index += 1) {
      const a = points[(index + count - 1) % count], b = points[index]
      const c = points[(index + 1) % count], d = points[(index + 2) % count]
      const first = lineThrough(a, b), second = lineThrough(c, d)
      const determinant = first.nx * second.ny - second.nx * first.ny
      if (Math.abs(determinant) < 0.05) continue
      const point = {
        x: (first.rho * second.ny - second.rho * first.ny) / determinant,
        y: (second.rho * first.nx - first.rho * second.nx) / determinant,
      }
      if ((point.x - b.x) * (b.x - a.x) + (point.y - b.y) * (b.y - a.y) < 0) continue
      const cost = Math.abs(cross(b, point, c))
      if (cost < bestCost) {
        bestCost = cost
        bestIndex = index
        bestPoint = point
      }
    }
    if (!bestPoint) return null
    const next = (bestIndex + 1) % count
    points = points.flatMap((point, index) => index === bestIndex ? [bestPoint!] : index === next ? [] : [point])
  }
  return points.length === 4 ? orderQuadrilateral(points) : null
}

function simplify(points: Corner[], tolerance: number): Corner[] {
  if (points.length < 3) return points
  const first = points[0], last = points[points.length - 1]
  const length = distance(first, last) || 1
  let farthest = 0, index = 0
  for (let i = 1; i < points.length - 1; i += 1) {
    const d = Math.abs(cross(first, last, points[i])) / length
    if (d > farthest) { farthest = d; index = i }
  }
  if (farthest <= tolerance) return [first, last]
  return [...simplify(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(points.slice(index), tolerance)]
}

function quadsFromMask(mask: Uint8Array, width: number, height: number): Corner[][] {
  const result: Corner[][] = []
  const stack = new Int32Array(mask.length)
  const visited = new Uint8Array(mask.length)
  const left = new Int32Array(height), right = new Int32Array(height)
  for (let seed = 0; seed < mask.length; seed += 1) {
    if (!mask[seed] || visited[seed]) continue
    left.fill(width)
    right.fill(-1)
    let top = 0, count = 0
    stack[top++] = seed
    visited[seed] = 1
    while (top) {
      const index = stack[--top]
      const x = index % width, y = (index - x) / width
      count += 1
      if (x < left[y]) left[y] = x
      if (x > right[y]) right[y] = x
      if (x > 0 && mask[index - 1] && !visited[index - 1]) { visited[index - 1] = 1; stack[top++] = index - 1 }
      if (x < width - 1 && mask[index + 1] && !visited[index + 1]) { visited[index + 1] = 1; stack[top++] = index + 1 }
      if (y > 0 && mask[index - width] && !visited[index - width]) { visited[index - width] = 1; stack[top++] = index - width }
      if (y < height - 1 && mask[index + width] && !visited[index + width]) { visited[index + width] = 1; stack[top++] = index + width }
    }
    if (count < mask.length * MIN_AREA * 0.7 || count > mask.length * MAX_AREA) continue
    const boundary: Corner[] = []
    for (let y = 0; y < height; y += 1) {
      if (right[y] >= 0) boundary.push({ x: left[y], y }, { x: right[y], y })
    }
    const hull = convexHull(boundary)
    if (hull.length < 4 || count < polygonArea(hull) * 0.75) continue
    let far = 0
    hull.forEach((point, index) => { if (distance(point, hull[0]) > distance(hull[far], hull[0])) far = index })
    const tolerance = Math.max(width, height) * 0.01
    const simplified = [
      ...simplify(hull.slice(0, far + 1), tolerance).slice(0, -1),
      ...simplify([...hull.slice(far), hull[0]], tolerance).slice(0, -1),
    ]
    const quad = reduceToQuad(simplified)
    if (quad) result.push(quad)
  }
  return result
}

function median(values: number[]): number {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[sorted.length >> 1]
}

function segmentationQuads(channels: DocumentChannels): Corner[][] {
  // La segmentación solo propone figuras aproximadas, así que trabaja a media resolución.
  const factor = Math.max(channels.width, channels.height) > 240 ? 2 : 1
  const width = Math.floor(channels.width / factor), height = Math.floor(channels.height / factor)
  const shrink = (plane: Float32Array) => {
    const output = new Float32Array(width * height)
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) output[y * width + x] = plane[y * factor * channels.width + x * factor]
    }
    return output
  }
  const luma = shrink(channels.luma), redGreen = shrink(channels.redGreen), yellowBlue = shrink(channels.yellowBlue)
  const size = luma.length
  const paper = new Float32Array(size)
  for (let i = 0; i < size; i += 1) paper[i] = luma[i] - 2 * Math.hypot(redGreen[i], yellowBlue[i])

  const border: number[] = []
  const band = Math.max(2, Math.round(Math.min(width, height) * 0.04))
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      if (x < band || y < band || x >= width - band || y >= height - band) border.push(y * width + x)
    }
  }
  const bl = median(border.map((i) => luma[i]))
  const ba = median(border.map((i) => redGreen[i]))
  const bb = median(border.map((i) => yellowBlue[i]))
  const fromBackground = new Float32Array(size)
  for (let i = 0; i < size; i += 1) {
    fromBackground[i] = Math.hypot(luma[i] - bl, (redGreen[i] - ba) * CHROMA_WEIGHT, (yellowBlue[i] - bb) * CHROMA_WEIGHT)
  }

  const quads: Corner[][] = []
  for (const plane of [luma, paper, fromBackground]) {
    const low = percentile(plane, 0.02), high = percentile(plane, 0.98)
    if (high - low < MIN_SIDE_CONTRAST * 1.5) continue
    const base = otsu(plane, low, high)
    const spread = (high - low) * 0.15
    for (const threshold of [base - spread, base, base + spread]) {
      const mask = new Uint8Array(size)
      for (let i = 0; i < size; i += 1) mask[i] = plane[i] > threshold ? 1 : 0
      quads.push(...quadsFromMask(mask, width, height))
    }
  }
  return quads.map((quad) => quad.map((p) => ({ x: p.x * factor, y: p.y * factor })))
}

// ---------- Candidatos por líneas con dirección ----------

function findLines(gradient: GradientMap, width: number, height: number): ScoredLine[] {
  const thetaCount = 180
  const radius = Math.ceil(Math.hypot(width, height) / 2) + 2
  const rhoCount = radius * 2 + 1
  const accumulator = new Float32Array(thetaCount * rhoCount)
  const cos = Float32Array.from({ length: thetaCount }, (_, t) => Math.cos(t * DEG))
  const sin = Float32Array.from({ length: thetaCount }, (_, t) => Math.sin(t * DEG))
  const cx = width / 2, cy = height / 2
  for (let y = 2; y < height - 2; y += 1) {
    for (let x = 2; x < width - 2; x += 1) {
      const index = y * width + x
      if (!gradient.edges[index]) continue
      const center = Math.round(gradient.angle[index] / DEG)
      const weight = Math.min(1, 0.4 + gradient.magnitude[index] / (gradient.threshold * 6))
      for (let offset = -6; offset <= 6; offset += 1) {
        const t = (((center + offset) % thetaCount) + thetaCount) % thetaCount
        const rho = Math.round((x - cx) * cos[t] + (y - cy) * sin[t]) + radius
        accumulator[t * rhoCount + rho] += weight
      }
    }
  }
  const minimum = Math.min(width, height) * 0.1
  const peaks: Array<{ t: number; rho: number; votes: number }> = []
  for (let t = 0; t < thetaCount; t += 1) {
    for (let r = 2; r < rhoCount - 2; r += 1) {
      const i = t * rhoCount + r
      const votes = accumulator[i] + 0.5 * (accumulator[i - 1] + accumulator[i + 1])
      if (votes >= minimum && accumulator[i] >= accumulator[i - 1] && accumulator[i] >= accumulator[i + 1]) {
        peaks.push({ t, rho: r - radius, votes })
      }
    }
  }
  peaks.sort((a, b) => b.votes - a.votes)
  const kept: typeof peaks = []
  const separation = Math.max(width, height) * 0.025
  for (const peak of peaks) {
    const duplicate = kept.some((other) => {
      if (angleBetween(other.t * DEG, peak.t * DEG) > 8 * DEG) return false
      const flipped = Math.abs(other.t - peak.t) > 90
      return Math.abs(other.rho - (flipped ? -peak.rho : peak.rho)) < separation
    })
    if (!duplicate) kept.push(peak)
    if (kept.length === 24) break
  }
  return kept.map(({ t, rho, votes }) => ({
    nx: cos[t], ny: sin[t], rho: rho + cos[t] * cx + sin[t] * cy, angle: t * DEG, votes,
  }))
}

function lineQuads(gradient: GradientMap, width: number, height: number): Corner[][] {
  const lines = findLines(gradient, width, height)
  const pairs: Array<[ScoredLine, ScoredLine]> = []
  const minGap = Math.min(width, height) * 0.18
  for (let i = 0; i < lines.length; i += 1) {
    for (let j = i + 1; j < lines.length; j += 1) {
      const a = lines[i], b = lines[j]
      if (angleBetween(a.angle, b.angle) > MAX_OPPOSITE_ANGLE) continue
      const cx = width / 2, cy = height / 2
      const da = a.rho - a.nx * cx - a.ny * cy
      const sign = a.nx * b.nx + a.ny * b.ny < 0 ? -1 : 1
      const db = sign * (b.rho - b.nx * cx - b.ny * cy)
      if (Math.abs(da - db) >= minGap) pairs.push([a, b])
    }
  }
  pairs.sort((p, q) => (q[0].votes + q[1].votes) - (p[0].votes + p[1].votes))
  const limited = pairs.slice(0, 40)
  // Un lado de la hoja puede quedar fuera del cuadro: se prueba con el borde de la imagen.
  const frame: ScoredLine[] = [
    { nx: 1, ny: 0, rho: 0, angle: 0, votes: 0 },
    { nx: 1, ny: 0, rho: width - 1, angle: 0, votes: 0 },
    { nx: 0, ny: 1, rho: 0, angle: Math.PI / 2, votes: 0 },
    { nx: 0, ny: 1, rho: height - 1, angle: Math.PI / 2, votes: 0 },
  ]
  for (const line of lines.slice(0, 10)) {
    for (const edge of frame) {
      if (angleBetween(line.angle, edge.angle) > 20 * DEG) continue
      const gap = Math.abs(edge.rho - edge.nx * width / 2 - edge.ny * height / 2
        - Math.sign(edge.nx * line.nx + edge.ny * line.ny) * (line.rho - line.nx * width / 2 - line.ny * height / 2))
      if (gap > Math.min(width, height) * 0.45) limited.push([line, edge])
    }
  }
  const quads: Corner[][] = []
  for (let i = 0; i < limited.length; i += 1) {
    for (let j = i + 1; j < limited.length; j += 1) {
      const [a, b] = limited[i], [c, d] = limited[j]
      if (!b.votes && !d.votes) continue
      if (angleBetween(a.angle, c.angle) < 50 * DEG) continue
      const quad = quadFromLines([a, c, b, d])
      if (quad) quads.push(quad)
    }
  }
  return quads
}

// ---------- Validación de cada lado ----------

function pixelIndex(x: number, y: number, width: number, height: number): number {
  const px = Math.round(x), py = Math.round(y)
  return px < 0 || py < 0 || px >= width || py >= height ? -1 : py * width + px
}

function measureSide(a: Corner, b: Corner, channels: DocumentChannels, gradient: GradientMap): SideEvidence {
  const { width, height, luma, redGreen, yellowBlue } = channels
  const length = distance(a, b)
  const dx = (b.x - a.x) / length, dy = (b.y - a.y) / length
  // Con orden horario en pantalla, la normal (-dy, dx) apunta hacia adentro.
  const nx = -dy, ny = dx
  const offset = Math.max(3, Math.max(width, height) * 0.012)
  const samples = 48
  const diffs: number[][] = []
  const minPeak = Math.max(1.2, gradient.threshold * 0.5)
  let located = 0
  let fit = 0
  let visible = 0
  const outside: number[] = []
  for (let s = 0; s < samples; s += 1) {
    const t = (0.06 + 0.88 * (s / (samples - 1))) * length
    const x = a.x + dx * t, y = a.y + dy * t
    const inner = pixelIndex(x + nx * offset, y + ny * offset, width, height)
    const outer = pixelIndex(x - nx * offset, y - ny * offset, width, height)
    if (inner < 0 || outer < 0 || pixelIndex(x, y, width, height) < 0) continue
    visible += 1
    const inner2 = pixelIndex(x + nx * offset * 1.8, y + ny * offset * 1.8, width, height)
    const outer2 = pixelIndex(x - nx * offset * 1.8, y - ny * offset * 1.8, width, height)
    const i2 = inner2 < 0 ? inner : inner2, o2 = outer2 < 0 ? outer : outer2
    const outer3 = pixelIndex(x - nx * offset * 4, y - ny * offset * 4, width, height)
    outside.push(outer3 < 0 ? o2 : outer3)
    const diff = [
      (luma[inner] + luma[i2] - luma[outer] - luma[o2]) / 2,
      (redGreen[inner] + redGreen[i2] - redGreen[outer] - redGreen[o2]) / 2 * CHROMA_WEIGHT,
      (yellowBlue[inner] + yellowBlue[i2] - yellowBlue[outer] - yellowBlue[o2]) / 2 * CHROMA_WEIGHT,
    ]
    const magnitude = Math.hypot(diff[0], diff[1], diff[2])
    // El cambio debe concentrarse en el borde; un degradado suave no cuenta.
    const inner3 = pixelIndex(x + nx * offset * 3.5, y + ny * offset * 3.5, width, height)
    const drift = inner3 < 0 ? 0 : Math.hypot(
      luma[inner3] - luma[i2], (redGreen[inner3] - redGreen[i2]) * CHROMA_WEIGHT, (yellowBlue[inner3] - yellowBlue[i2]) * CHROMA_WEIGHT,
    )
    let peak = 0
    let center = 0
    for (let k = -4; k <= 4; k += 1) {
      const index = pixelIndex(x + nx * k, y + ny * k, width, height)
      if (index < 0) continue
      const alignment = Math.abs(Math.cos(gradient.angle[index]) * nx + Math.sin(gradient.angle[index]) * ny)
      if (alignment <= 0.8) continue
      peak = Math.max(peak, gradient.magnitude[index])
      if (Math.abs(k) <= 1) center = Math.max(center, gradient.magnitude[index])
    }
    if (peak >= minPeak) {
      located += 1
      fit += center / peak
    }
    if (magnitude >= MIN_SIDE_CONTRAST && drift < magnitude && peak >= minPeak) {
      diffs.push([...diff, magnitude])
    }
  }
  if (!diffs.length) return { support: 0, contrast: 0, fit: 0, visible: visible / samples, outside }
  const reference = [0, 1, 2].map((c) => median(diffs.map((d) => d[c])))
  const referenceLength = Math.hypot(reference[0], reference[1], reference[2]) || 1
  const consistent = diffs.filter((d) => (d[0] * reference[0] + d[1] * reference[1] + d[2] * reference[2]) / (d[3] * referenceLength) > 0.3).length
  // Se tolera que parte del fondo cambie de tono, pero no una mayoría incoherente.
  const support = (consistent + 0.6 * (diffs.length - consistent)) / visible
  return {
    support: Math.min(support, located / visible),
    contrast: median(diffs.map((d) => d[3])),
    fit: Math.min(1, fit / visible),
    visible: visible / samples,
    outside,
  }
}

/** Descarte rápido antes de refinar: cada lado necesita algún cambio de tono. */
function hasRoughContrast(corners: Corner[], channels: DocumentChannels): boolean {
  const { width, height, luma, redGreen, yellowBlue } = channels
  const offset = Math.max(width, height) * 0.025
  let hidden = 0
  for (let index = 0; index < 4; index += 1) {
    const a = corners[index], b = corners[(index + 1) % 4]
    const length = distance(a, b)
    const ox = -(b.y - a.y) / length * offset, oy = (b.x - a.x) / length * offset
    let hits = 0, visible = 0
    for (let s = 1; s <= 12; s += 1) {
      const x = a.x + (b.x - a.x) * s / 13, y = a.y + (b.y - a.y) * s / 13
      const i = pixelIndex(x + ox, y + oy, width, height), o = pixelIndex(x - ox, y - oy, width, height)
      if (i < 0 || o < 0) continue
      visible += 1
      if (Math.hypot(luma[i] - luma[o], (redGreen[i] - redGreen[o]) * CHROMA_WEIGHT,
        (yellowBlue[i] - yellowBlue[o]) * CHROMA_WEIGHT) >= MIN_SIDE_CONTRAST * 0.8) hits += 1
    }
    if (visible < 4) {
      hidden += 1
      if (hidden > 1) return false
    } else if (hits < visible * 0.3) return false
  }
  return true
}

function interiorSamples(corners: Corner[], { width, height }: DocumentChannels, margin = 0.08): number[] {
  const [tl, tr, br, bl] = corners
  const samples: number[] = []
  const step = (1 - 2 * margin) / 12
  for (let u = margin; u <= 1 - margin + 1e-6; u += step) {
    for (let v = margin; v <= 1 - margin + 1e-6; v += step) {
      const x = (tl.x * (1 - u) + tr.x * u) * (1 - v) + (bl.x * (1 - u) + br.x * u) * v
      const y = (tl.y * (1 - u) + tr.y * u) * (1 - v) + (bl.y * (1 - u) + br.y * u) * v
      const i = pixelIndex(x, y, width, height)
      if (i >= 0) samples.push(i)
    }
  }
  return samples
}

function interiorTone(corners: Corner[], channels: DocumentChannels): number[] {
  const samples = interiorSamples(corners, channels, 0.04)
  return [channels.luma, channels.redGreen, channels.yellowBlue].map((plane) => median(samples.map((i) => plane[i])))
}

/** Fracción del interior con un tono parecido al dominante. */
function interiorCoherence(corners: Corner[], channels: DocumentChannels): number {
  const { luma, redGreen, yellowBlue } = channels
  const samples = interiorSamples(corners, channels)
  if (!samples.length) return 0
  const a = median(samples.map((i) => redGreen[i])), b = median(samples.map((i) => yellowBlue[i]))
  const l = median(samples.map((i) => luma[i]))
  // La luminancia se tolera más que el color por las sombras.
  return samples.filter((i) => Math.hypot((redGreen[i] - a) * 2.5, (yellowBlue[i] - b) * 2.5, (luma[i] - l) * 0.6) < 45).length / samples.length
}

function evaluate(corners: Corner[], channels: DocumentChannels, gradient: GradientMap): Candidate | null {
  const area = plausibleQuadArea(corners, channels.width, channels.height)
  if (!area) return null
  const sides: SideEvidence[] = []
  let hidden = 0
  for (let index = 0; index < 4; index += 1) {
    const side = measureSide(corners[index], corners[(index + 1) % 4], channels, gradient)
    if (side.visible < MIN_VISIBLE) {
      hidden += 1
      if (hidden > 1) return null
      continue
    }
    if (side.support < MIN_SIDE_SUPPORT) return null
    sides.push(side)
  }
  const average = (pick: (side: SideEvidence) => number) => sides.reduce((sum, side) => sum + pick(side), 0) / sides.length
  const mean = average((side) => side.support)
  if (mean < MIN_MEAN_SUPPORT) return null
  const weakest = Math.min(...sides.map((side) => side.support))
  const contrast = average((side) => clamp01(Math.log(Math.max(side.contrast, MIN_SIDE_CONTRAST) / MIN_SIDE_CONTRAST) / Math.log(10)))
  const confidence = clamp01(0.65 * mean + 0.35 * weakest)
  const coherence = interiorCoherence(corners, channels)
  const partial = hidden > 0
  const reliable = partial
    ? area > 0.3 && weakest >= 0.7 && mean >= 0.8 && coherence >= 0.6
    : confidence >= MIN_CONFIDENCE && (coherence >= 0.7 || confidence >= 0.85)
  if (!reliable) return null
  const coverage = average((side) => side.visible)
  // Si más allá de un lado sigue habiendo papel, probablemente es un corte interno.
  const [l, a, b] = interiorTone(corners, channels)
  const leak = sides.reduce((sum, side) => sum + side.outside.filter((i) =>
    Math.hypot(channels.luma[i] - l, (channels.redGreen[i] - a) * 2, (channels.yellowBlue[i] - b) * 2) < 18).length / side.outside.length, 0)
  const score = confidence * confidence * (0.6 + 0.4 * contrast) * (0.7 + 0.3 * average((side) => side.fit))
    * (0.7 + 0.3 * coherence) * (0.6 + 0.4 * coverage) * Math.sqrt(area) / (1 + leak)
  return { corners, confidence, score, area, partial }
}

function sampleMagnitude(magnitude: Float32Array, x: number, y: number, width: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y)
  const fx = x - x0, fy = y - y0
  const i = y0 * width + x0
  return (magnitude[i] * (1 - fx) + magnitude[i + 1] * fx) * (1 - fy)
    + (magnitude[i + width] * (1 - fx) + magnitude[i + width + 1] * fx) * fy
}

/** Ajusta cada lado a los máximos de gradiente cercanos. */
function refine(corners: Corner[], gradient: GradientMap, width: number, height: number, reachRatio = 0.015): Corner[] {
  const reach = Math.max(2, Math.round(Math.max(width, height) * reachRatio))
  const lines: Line[] = []
  for (let index = 0; index < 4; index += 1) {
    const a = corners[index], b = corners[(index + 1) % 4]
    const length = distance(a, b)
    const dx = (b.x - a.x) / length, dy = (b.y - a.y) / length
    const nx = -dy, ny = dx
    const points: Array<{ t: number; k: number }> = []
    for (let t = length * 0.08; t < length * 0.92; t += 3) {
      let best = 0, bestK = 0, sum = 0, weighted = 0
      for (let k = -reach; k <= reach; k += 1) {
        const x = a.x + dx * t + nx * k, y = a.y + dy * t + ny * k
        if (x < 0 || y < 0 || x >= width - 1 || y >= height - 1) continue
        const i = Math.round(y) * width + Math.round(x)
        if (Math.abs(Math.cos(gradient.angle[i]) * nx + Math.sin(gradient.angle[i]) * ny) < 0.9) continue
        const value = sampleMagnitude(gradient.magnitude, x, y, width) * (1 - 0.4 * Math.abs(k) / reach)
        if (value > best) { best = value; bestK = k }
      }
      if (best < gradient.threshold * 0.6) continue
      // Centro de masa del pico para ubicar el borde con precisión subpíxel.
      for (let k = bestK - 2; k <= bestK + 2; k += 0.5) {
        const x = a.x + dx * t + nx * k, y = a.y + dy * t + ny * k
        if (x < 0 || y < 0 || x >= width - 1 || y >= height - 1) continue
        const value = sampleMagnitude(gradient.magnitude, x, y, width) ** 2
        sum += value
        weighted += value * k
      }
      if (sum > 0) points.push({ t, k: weighted / sum })
    }
    let slope = 0, intercept = 0
    let inliers = points
    for (let iteration = 0; iteration < 3 && inliers.length >= 8; iteration += 1) {
      const mt = inliers.reduce((s, p) => s + p.t, 0) / inliers.length
      const mk = inliers.reduce((s, p) => s + p.k, 0) / inliers.length
      let num = 0, den = 0
      for (const p of inliers) { num += (p.t - mt) * (p.k - mk); den += (p.t - mt) ** 2 }
      slope = den ? num / den : 0
      intercept = mk - slope * mt
      inliers = points.filter((p) => Math.abs(p.k - (intercept + slope * p.t)) <= 2.5)
    }
    if (inliers.length < 8 || Math.abs(slope) > 0.08) {
      lines.push(lineThrough(a, b))
      continue
    }
    const end = intercept + slope * length
    lines.push(lineThrough(
      { x: a.x + nx * intercept, y: a.y + ny * intercept },
      { x: b.x + nx * end, y: b.y + ny * end },
    ))
  }
  return quadFromLines(lines) ?? corners
}

function contains(outer: Corner[], inner: Corner[], tolerance: number): boolean {
  return inner.every((point) => outer.every((a, index) => {
    const b = outer[(index + 1) % 4]
    return cross(a, b, point) / distance(a, b) >= -tolerance
  }))
}

/**
 * Detecta las cuatro esquinas de un documento en una imagen RGBA reducida.
 * Las esquinas pueden quedar un poco fuera de la imagen.
 * Devuelve null cuando ninguna figura supera las validaciones.
 */
export function detectDocument(pixels: Uint8ClampedArray | Uint8Array, width: number, height: number): QuadrilateralDetection | null {
  if (width < 40 || height < 40 || pixels.length !== width * height * 4) return null
  const size = Math.max(width, height)
  const channels = normalizeContrast(removeText(toDocumentChannels(pixels, width, height), Math.max(2, Math.round(size * 0.012))))
  const gradient = createGradientMap(channels)

  const seen: Corner[][] = []
  const all: Candidate[] = []
  const raw = [...segmentationQuads(channels), ...lineQuads(gradient, width, height)]
  for (const quad of raw) {
    if (!plausibleQuadArea(quad, width, height) || !hasRoughContrast(quad, channels)) continue
    if (seen.some((other) => other.every((p, i) => distance(p, quad[i]) < size * 0.01))) continue
    if (seen.length >= 160) break
    seen.push(quad)
    const refined = refine(refine(quad, gradient, width, height), gradient, width, height, 0.008)
    const candidate = evaluate(refined, channels, gradient)
    if (candidate) all.push(candidate)
  }
  all.sort((a, b) => b.score - a.score)
  const complete = all.filter((c) => !c.partial)
  const partial = all.filter((c) => c.partial)
  // Una hoja cortada por el cuadro solo gana si contiene a la figura completa encontrada.
  const enclosing = complete.length
    ? partial.filter((c) => c.area > complete[0].area * 1.25 && c.score > complete[0].score
      && contains(c.corners, complete[0].corners, size * 0.03))
    : []
  const candidates = enclosing.length ? enclosing : complete.length ? complete : partial
  if (!candidates.length) return null
  let best = candidates[0]
  // Un recuadro dentro de la hoja también parece un documento: se prefiere la figura que lo contiene.
  const inner = best
  const innerTone = interiorTone(inner.corners, channels)
  for (const candidate of candidates) {
    if (candidate.area > best.area * 1.15 && candidate.confidence >= Math.max(0.8, inner.confidence - 0.08)
      && contains(candidate.corners, inner.corners, size * 0.03)) {
      const tone = interiorTone(candidate.corners, channels)
      if (Math.hypot(tone[0] - innerTone[0], tone[1] - innerTone[1], tone[2] - innerTone[2]) < 30) best = candidate
    }
  }
  return { corners: best.corners, confidence: best.confidence }
}
