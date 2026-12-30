import { orderQuadrilateral } from '../lib/corners'
import { createAdaptiveEdgeMap } from '../lib/adaptiveEdges'
import { detectQuadrilateralCandidateFromEdges } from '../lib/documentDetection'

interface CvPoint { x: number; y: number }
type CvRequest =
  | { type: 'detect'; bitmap: ImageBitmap; maxDimension: number }
  | { type: 'warp'; bitmap: ImageBitmap; corners: CvPoint[]; maxDimension: number }

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function detectCorners(bitmap: ImageBitmap, maxDimension: number): { corners: CvPoint[]; confidence: number } | null {
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(80, Math.round(bitmap.width * scale))
  const height = Math.max(80, Math.round(bitmap.height * scale))
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  context.drawImage(bitmap, 0, 0, width, height)
  const pixels = context.getImageData(0, 0, width, height).data
  const gray = new Uint8Array(width * height)
  for (let index = 0, pixel = 0; index < pixels.length; index += 4, pixel += 1) {
    gray[pixel] = Math.round(pixels[index] * 0.299 + pixels[index + 1] * 0.587 + pixels[index + 2] * 0.114)
  }
  const { edges } = createAdaptiveEdgeMap(gray, width, height)
  const detection = detectQuadrilateralCandidateFromEdges(edges, width, height)
  if (!detection) return null
  const scaleX = bitmap.width / width
  const scaleY = bitmap.height / height
  return {
    corners: detection.corners.map((point) => ({ x: point.x * scaleX, y: point.y * scaleY })),
    confidence: detection.confidence,
  }
}

function solveHomography(source: CvPoint[], destination: CvPoint[]): number[] {
  const matrix: number[][] = []
  const vector: number[] = []
  for (let index = 0; index < 4; index += 1) {
    const x = source[index].x
    const y = source[index].y
    const u = destination[index].x
    const v = destination[index].y
    matrix.push([x, y, 1, 0, 0, 0, -u * x, -u * y])
    vector.push(u)
    matrix.push([0, 0, 0, x, y, 1, -v * x, -v * y])
    vector.push(v)
  }
  const augmented = matrix.map((row, index) => [...row, vector[index]])
  for (let column = 0; column < 8; column += 1) {
    let pivot = column
    for (let row = column + 1; row < 8; row += 1) {
      if (Math.abs(augmented[row][column]) > Math.abs(augmented[pivot][column])) pivot = row
    }
    if (Math.abs(augmented[pivot][column]) < 1e-10) throw new Error('No se pudo resolver la homografía')
    if (pivot !== column) [augmented[pivot], augmented[column]] = [augmented[column], augmented[pivot]]
    const divisor = augmented[column][column]
    for (let index = column; index < 9; index += 1) augmented[column][index] /= divisor
    for (let row = 0; row < 8; row += 1) {
      if (row === column) continue
      const factor = augmented[row][column]
      for (let index = column; index < 9; index += 1) augmented[row][index] -= factor * augmented[column][index]
    }
  }
  return augmented.map((row) => row[8])
}

function invert3x3(matrix: number[]): number[] {
  const a = matrix[0], b = matrix[1], c = matrix[2]
  const d = matrix[3], e = matrix[4], f = matrix[5]
  const g = matrix[6], h = matrix[7], i = matrix[8]
  const determinant = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
  if (Math.abs(determinant) < 1e-10) throw new Error('Perspectiva inválida')
  return [
    (e * i - f * h) / determinant,
    (c * h - b * i) / determinant,
    (b * f - c * e) / determinant,
    (f * g - d * i) / determinant,
    (a * i - c * g) / determinant,
    (c * d - a * f) / determinant,
    (d * h - e * g) / determinant,
    (b * g - a * h) / determinant,
    (a * e - b * d) / determinant,
  ]
}

self.onmessage = async (event: MessageEvent<CvRequest>) => {
  const { bitmap } = event.data
  try {
    if (event.data.type === 'detect') {
      const detection = await detectCorners(bitmap, event.data.maxDimension)
      self.postMessage({ ok: true, detection })
      return
    }

    const corners = event.data.corners
    if (corners.length !== 4) throw new Error('Se requieren cuatro bordes')
    const scale = Math.min(1, event.data.maxDimension / Math.max(bitmap.width, bitmap.height))
    const sourceWidth = Math.max(1, Math.round(bitmap.width * scale))
    const sourceHeight = Math.max(1, Math.round(bitmap.height * scale))
    const scaleX = sourceWidth / bitmap.width
    const scaleY = sourceHeight / bitmap.height
    const [tl, tr, br, bl] = orderQuadrilateral(corners.map((point) => ({
      x: point.x * scaleX,
      y: point.y * scaleY,
    })))
    const width = Math.round(Math.max(
      Math.hypot(br.x - bl.x, br.y - bl.y),
      Math.hypot(tr.x - tl.x, tr.y - tl.y),
    ))
    const height = Math.round(Math.max(
      Math.hypot(tr.x - br.x, tr.y - br.y),
      Math.hypot(tl.x - bl.x, tl.y - bl.y),
    ))
    if (width < 10 || height < 10) throw new Error('El documento detectado es demasiado pequeño')

    const destination: CvPoint[] = [
      { x: 0, y: 0 },
      { x: width - 1, y: 0 },
      { x: width - 1, y: height - 1 },
      { x: 0, y: height - 1 },
    ]
    const source: CvPoint[] = [tl, tr, br, bl]
    const forward = solveHomography(source, destination)
    const inverse = invert3x3([
      forward[0], forward[1], forward[2],
      forward[3], forward[4], forward[5],
      forward[6], forward[7], 1,
    ])

    const sourceCanvas = new OffscreenCanvas(sourceWidth, sourceHeight)
    const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently: true })
    if (!sourceContext) throw new Error('No se pudo preparar la perspectiva')
    sourceContext.drawImage(bitmap, 0, 0, sourceWidth, sourceHeight)
    const sourcePixels = sourceContext.getImageData(0, 0, sourceWidth, sourceHeight).data
    const output = new OffscreenCanvas(width, height)
    const outputContext = output.getContext('2d')
    if (!outputContext) throw new Error('No se pudo generar la imagen')
    const outputPixels = outputContext.createImageData(width, height)

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const denominator = inverse[6] * x + inverse[7] * y + inverse[8]
        const sx = (inverse[0] * x + inverse[1] * y + inverse[2]) / denominator
        const sy = (inverse[3] * x + inverse[4] * y + inverse[5]) / denominator
        const outputIndex = (y * width + x) * 4
        if (!Number.isFinite(sx) || !Number.isFinite(sy)) throw new Error('La perspectiva detectada no es válida')
        const sourceX = clamp(sx, 0, sourceWidth - 1)
        const sourceY = clamp(sy, 0, sourceHeight - 1)
        const left = Math.floor(sourceX)
        const top = Math.floor(sourceY)
        const right = Math.min(left + 1, bitmap.width - 1)
        const bottom = Math.min(top + 1, bitmap.height - 1)
        const horizontal = sourceX - left
        const vertical = sourceY - top
        const topLeft = (top * sourceWidth + left) * 4
        const topRight = (top * sourceWidth + right) * 4
        const bottomLeft = (bottom * sourceWidth + left) * 4
        const bottomRight = (bottom * sourceWidth + right) * 4
        for (let channel = 0; channel < 3; channel += 1) {
          const upper = sourcePixels[topLeft + channel] * (1 - horizontal)
            + sourcePixels[topRight + channel] * horizontal
          const lower = sourcePixels[bottomLeft + channel] * (1 - horizontal)
            + sourcePixels[bottomRight + channel] * horizontal
          outputPixels.data[outputIndex + channel] = Math.round(upper * (1 - vertical) + lower * vertical)
        }
        outputPixels.data[outputIndex + 3] = 255
      }
    }
    outputContext.putImageData(outputPixels, 0, 0)
    const blob = await output.convertToBlob({ type: 'image/jpeg', quality: 0.95 })
    self.postMessage({ ok: true, blob })
  } catch (error) {
    self.postMessage({ ok: false, error: error instanceof Error ? error.message : 'Error de bordes' })
  } finally {
    bitmap.close()
  }
}
