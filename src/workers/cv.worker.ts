interface CvPoint { x: number; y: number }
type CvRequest =
  | { type: 'detect'; bitmap: ImageBitmap; opencvUrl: string }
  | { type: 'warp'; bitmap: ImageBitmap; corners: CvPoint[]; opencvUrl: string }

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function strongestLine(scores: number[], start: number, end: number): number {
  const margin = Math.max(2, Math.round((end - start) * 0.03))
  let best = start
  let bestValue = -1
  for (let index = start + margin; index < end - margin; index += 1) {
    const value = scores[index] + scores[index - 1] * 0.35 + scores[index + 1] * 0.35
    if (value > bestValue) {
      bestValue = value
      best = index
    }
  }
  return best
}

function detectCorners(bitmap: ImageBitmap): CvPoint[] | null {
  const scale = Math.min(1, 900 / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(80, Math.round(bitmap.width * scale))
  const height = Math.max(80, Math.round(bitmap.height * scale))
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  context.drawImage(bitmap, 0, 0, width, height)
  const pixels = context.getImageData(0, 0, width, height).data
  const gray = new Uint8ClampedArray(width * height)
  const edges = new Uint8Array(width * height)
  for (let index = 0, pixel = 0; index < pixels.length; index += 4, pixel += 1) {
    gray[pixel] = Math.round(pixels[index] * 0.299 + pixels[index + 1] * 0.587 + pixels[index + 2] * 0.114)
  }
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const index = y * width + x
      const gx =
        -gray[index - width - 1] + gray[index - width + 1]
        - 2 * gray[index - 1] + 2 * gray[index + 1]
        - gray[index + width - 1] + gray[index + width + 1]
      const gy =
        -gray[index - width - 1] - 2 * gray[index - width] - gray[index - width + 1]
        + gray[index + width - 1] + 2 * gray[index + width] + gray[index + width + 1]
      edges[index] = clamp(Math.round(Math.sqrt(gx * gx + gy * gy)), 0, 255)
    }
  }

  const horizontal = new Array<number>(height).fill(0)
  const vertical = new Array<number>(width).fill(0)
  for (let y = 0; y < height; y += 1) {
    let line = 0
    for (let x = 0; x < width; x += 1) line += edges[y * width + x]
    horizontal[y] = line / width
  }
  for (let x = 0; x < width; x += 1) {
    let line = 0
    for (let y = 0; y < height; y += 1) line += edges[y * width + x]
    vertical[x] = line / height
  }

  const top = strongestLine(horizontal, 0, Math.round(height * 0.55))
  const bottom = strongestLine(horizontal, Math.round(height * 0.45), height)
  const left = strongestLine(vertical, 0, Math.round(width * 0.55))
  const right = strongestLine(vertical, Math.round(width * 0.45), width)
  const docWidth = (right - left) / width
  const docHeight = (bottom - top) / height
  if (docWidth < 0.28 || docHeight < 0.28) return null

  const scaleX = bitmap.width / width
  const scaleY = bitmap.height / height
  return [
    { x: left * scaleX, y: top * scaleY },
    { x: right * scaleX, y: top * scaleY },
    { x: right * scaleX, y: bottom * scaleY },
    { x: left * scaleX, y: bottom * scaleY },
  ]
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
  try {
    const { bitmap } = event.data
    if (event.data.type === 'detect') {
      const corners = detectCorners(bitmap)
      bitmap.close()
      self.postMessage({ ok: true, corners })
      return
    }

    const corners = event.data.corners
    if (corners.length !== 4) throw new Error('Se requieren cuatro bordes')
    const tl = corners.reduce((best, point) => point.x + point.y < best.x + best.y ? point : best)
    const br = corners.reduce((best, point) => point.x + point.y > best.x + best.y ? point : best)
    const tr = corners.reduce((best, point) => point.x - point.y > best.x - best.y ? point : best)
    const bl = corners.reduce((best, point) => point.x - point.y < best.x - best.y ? point : best)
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

    const sourceCanvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently: true })
    if (!sourceContext) throw new Error('No se pudo preparar la perspectiva')
    sourceContext.drawImage(bitmap, 0, 0)
    const sourcePixels = sourceContext.getImageData(0, 0, bitmap.width, bitmap.height).data
    const output = new OffscreenCanvas(width, height)
    const outputContext = output.getContext('2d')
    if (!outputContext) throw new Error('No se pudo generar la imagen')
    const outputPixels = outputContext.createImageData(width, height)

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const denominator = inverse[6] * x + inverse[7] * y + inverse[8]
        const sx = (inverse[0] * x + inverse[1] * y + inverse[2]) / denominator
        const sy = (inverse[3] * x + inverse[4] * y + inverse[5]) / denominator
        const ix = Math.round(clamp(sx, 0, bitmap.width - 1))
        const iy = Math.round(clamp(sy, 0, bitmap.height - 1))
        const sourceIndex = (iy * bitmap.width + ix) * 4
        const outputIndex = (y * width + x) * 4
        outputPixels.data[outputIndex] = sourcePixels[sourceIndex]
        outputPixels.data[outputIndex + 1] = sourcePixels[sourceIndex + 1]
        outputPixels.data[outputIndex + 2] = sourcePixels[sourceIndex + 2]
        outputPixels.data[outputIndex + 3] = 255
      }
    }
    outputContext.putImageData(outputPixels, 0, 0)
    const blob = await output.convertToBlob({ type: 'image/jpeg', quality: 0.92 })
    bitmap.close()
    self.postMessage({ ok: true, blob })
  } catch (error) {
    self.postMessage({ ok: false, error: error instanceof Error ? error.message : 'Error de bordes' })
  }
}
