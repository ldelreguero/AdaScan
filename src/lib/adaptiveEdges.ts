/** Imagen reducida en un espacio de color oponente: luminancia y dos ejes de croma. */
export interface DocumentChannels {
  width: number
  height: number
  luma: Float32Array
  redGreen: Float32Array
  yellowBlue: Float32Array
}

export interface GradientMap {
  magnitude: Float32Array
  /** Ángulo de la normal al borde, en radianes. */
  angle: Float32Array
  edges: Uint8Array
  threshold: number
}

export const CHROMA_WEIGHT = 1.6

export function toDocumentChannels(pixels: Uint8ClampedArray | Uint8Array, width: number, height: number): DocumentChannels {
  const size = width * height
  const luma = new Float32Array(size)
  const redGreen = new Float32Array(size)
  const yellowBlue = new Float32Array(size)
  for (let pixel = 0, index = 0; pixel < size; pixel += 1, index += 4) {
    const red = pixels[index]
    const green = pixels[index + 1]
    const blue = pixels[index + 2]
    luma[pixel] = red * 0.299 + green * 0.587 + blue * 0.114
    redGreen[pixel] = (red - green) * 0.5
    yellowBlue[pixel] = ((red + green) * 0.5 - blue) * 0.5
  }
  return { width, height, luma, redGreen, yellowBlue }
}

/**
 * Filtro de máximo o mínimo separable (van Herk / Gil-Werman) que conserva
 * el índice del píxel elegido. Su costo no depende del radio.
 */
function extremePass(
  source: Int32Array,
  values: Float32Array,
  width: number,
  height: number,
  radius: number,
  horizontal: boolean,
  sign: number,
): Int32Array {
  const output = new Int32Array(source.length)
  const length = horizontal ? width : height
  const lines = horizontal ? height : width
  const step = horizontal ? 1 : width
  const window = radius * 2 + 1
  const padded = length + radius * 2
  const prefix = new Int32Array(padded)
  const suffix = new Int32Array(padded)
  const pick = (a: number, b: number) => ((values[b] - values[a]) * sign > 0 ? b : a)
  for (let line = 0; line < lines; line += 1) {
    const start = horizontal ? line * width : line
    for (let i = 0; i < padded; i += 1) {
      const value = source[start + Math.max(0, Math.min(length - 1, i - radius)) * step]
      suffix[i] = value
      prefix[i] = i % window === 0 ? value : pick(prefix[i - 1], value)
    }
    for (let i = padded - 2; i >= 0; i -= 1) {
      if ((i + 1) % window !== 0) suffix[i] = pick(suffix[i + 1], suffix[i])
    }
    for (let position = 0; position < length; position += 1) {
      output[start + position * step] = pick(suffix[position], prefix[position + window - 1])
    }
  }
  return output
}

function boxBlurPass(source: Float32Array, width: number, height: number, radius: number, horizontal: boolean): Float32Array {
  const output = new Float32Array(source.length)
  const length = horizontal ? width : height
  const lines = horizontal ? height : width
  const step = horizontal ? 1 : width
  const scale = 1 / (radius * 2 + 1)
  const last = length - 1
  for (let line = 0; line < lines; line += 1) {
    const start = horizontal ? line * width : line
    let sum = 0
    for (let offset = -radius; offset <= radius; offset += 1) {
      sum += source[start + Math.max(0, Math.min(last, offset)) * step]
    }
    for (let position = 0; position < length; position += 1) {
      output[start + position * step] = sum * scale
      sum += source[start + Math.min(last, position + radius + 1) * step] - source[start + Math.max(0, position - radius) * step]
    }
  }
  return output
}

export function blurChannel(source: Float32Array, width: number, height: number, radius: number): Float32Array {
  let result = source
  for (let pass = 0; pass < 2; pass += 1) {
    result = boxBlurPass(boxBlurPass(result, width, height, radius, true), width, height, radius, false)
  }
  return result
}

/**
 * Cierre morfológico guiado por la luminancia: elimina trazos oscuros finos
 * (texto, renglones, líneas de tablas) y conserva el color del papel vecino.
 */
export function removeText(channels: DocumentChannels, radius: number): DocumentChannels {
  const { width, height, luma } = channels
  let indices: Int32Array = new Int32Array(luma.length)
  for (let index = 0; index < indices.length; index += 1) indices[index] = index
  for (const sign of [1, -1]) {
    indices = extremePass(indices, luma, width, height, radius, true, sign)
    indices = extremePass(indices, luma, width, height, radius, false, sign)
  }
  const remap = (channel: Float32Array) => {
    const closed = new Float32Array(channel.length)
    for (let index = 0; index < closed.length; index += 1) closed[index] = channel[indices[index]]
    return blurChannel(closed, width, height, 1)
  }
  return { width, height, luma: remap(luma), redGreen: remap(channels.redGreen), yellowBlue: remap(channels.yellowBlue) }
}

export function percentile(values: Float32Array, fraction: number): number {
  const stride = Math.max(1, Math.floor(values.length / 4000))
  const sample = new Float32Array(Math.ceil(values.length / stride))
  for (let index = 0; index < sample.length; index += 1) sample[index] = values[index * stride]
  sample.sort()
  return sample[Math.min(sample.length - 1, Math.floor(sample.length * fraction))] ?? 0
}

/** Amplía el rango de fotos oscuras o con poco contraste. */
export function normalizeContrast(channels: DocumentChannels): DocumentChannels {
  const low = percentile(channels.luma, 0.02), high = percentile(channels.luma, 0.98)
  const gain = Math.max(1, Math.min(2.5, 140 / Math.max(1, high - low)))
  if (gain < 1.15) return channels
  const scale = (plane: Float32Array, offset: number) => plane.map((value) => (value - offset) * gain)
  return {
    ...channels,
    luma: scale(channels.luma, low),
    redGreen: scale(channels.redGreen, 0),
    yellowBlue: scale(channels.yellowBlue, 0),
  }
}

/** Gradiente combinado de brillo y color, con bordes de un píxel y umbral adaptativo. */
export function createGradientMap(channels: DocumentChannels): GradientMap {
  const { width, height, luma, redGreen, yellowBlue } = channels
  const magnitude = new Float32Array(luma.length)
  const angle = new Float32Array(luma.length)
  const planes = [luma, redGreen, yellowBlue]
  const weights = [1, CHROMA_WEIGHT, CHROMA_WEIGHT]
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const index = y * width + x
      let best = 0
      let bestX = 0
      let bestY = 0
      for (let plane = 0; plane < 3; plane += 1) {
        const v = planes[plane]
        const gx = (v[index - width + 1] + 2 * v[index + 1] + v[index + width + 1]
          - v[index - width - 1] - 2 * v[index - 1] - v[index + width - 1]) * 0.25 * weights[plane]
        const gy = (v[index + width - 1] + 2 * v[index + width] + v[index + width + 1]
          - v[index - width - 1] - 2 * v[index - width] - v[index - width + 1]) * 0.25 * weights[plane]
        const value = Math.sqrt(gx * gx + gy * gy)
        if (value > best) {
          best = value
          bestX = gx
          bestY = gy
        }
      }
      magnitude[index] = best
      angle[index] = Math.atan2(bestY, bestX)
    }
  }

  const threshold = Math.max(2, Math.min(10, percentile(magnitude, 0.97) * 0.2))
  const edges = new Uint8Array(luma.length)
  const offsets = [1, width + 1, width, width - 1]
  for (let y = 2; y < height - 2; y += 1) {
    for (let x = 2; x < width - 2; x += 1) {
      const index = y * width + x
      const value = magnitude[index]
      if (value < threshold) continue
      const sector = ((Math.round(angle[index] / (Math.PI / 4)) % 4) + 4) % 4
      const offset = offsets[sector]
      if (value >= magnitude[index + offset] && value > magnitude[index - offset]) edges[index] = 1
    }
  }
  return { magnitude, angle, edges, threshold }
}
