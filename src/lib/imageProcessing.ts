export type ImageFilter = 'Auto' | 'Blanco y negro' | 'Grises' | 'Color' | 'Sin sombras'

function luminance(red: number, green: number, blue: number): number {
  return red * 0.299 + green * 0.587 + blue * 0.114
}

function createLuminance(pixels: Uint8ClampedArray): Float32Array {
  const values = new Float32Array(pixels.length / 4)
  for (let index = 0, pixel = 0; index < pixels.length; index += 4, pixel += 1) {
    values[pixel] = luminance(pixels[index], pixels[index + 1], pixels[index + 2])
  }
  return values
}

function createLocalMeans(values: Float32Array, width: number, height: number, tileSize = 32): Float32Array {
  const columns = Math.ceil(width / tileSize)
  const rows = Math.ceil(height / tileSize)
  const sums = new Float64Array(columns * rows)
  const counts = new Uint32Array(columns * rows)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const tile = Math.floor(y / tileSize) * columns + Math.floor(x / tileSize)
      sums[tile] += values[y * width + x]
      counts[tile] += 1
    }
  }
  const means = sums.map((sum, index) => sum / counts[index])
  const localMeans = new Float32Array(width * height)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const tileX = clamp(x / tileSize - 0.5, 0, columns - 1)
      const tileY = clamp(y / tileSize - 0.5, 0, rows - 1)
      const x0 = Math.floor(tileX)
      const y0 = Math.floor(tileY)
      const x1 = Math.min(columns - 1, x0 + 1)
      const y1 = Math.min(rows - 1, y0 + 1)
      const xWeight = tileX - x0
      const yWeight = tileY - y0
      const top = means[y0 * columns + x0] * (1 - xWeight) + means[y0 * columns + x1] * xWeight
      const bottom = means[y1 * columns + x0] * (1 - xWeight) + means[y1 * columns + x1] * xWeight
      localMeans[y * width + x] = top * (1 - yWeight) + bottom * yWeight
    }
  }
  return localMeans
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function applyAdaptiveBlackWhite(pixels: Uint8ClampedArray, width: number, height: number): void {
  const values = createLuminance(pixels)
  const localMeans = createLocalMeans(values, width, height)
  for (let pixel = 0; pixel < values.length; pixel += 1) {
    const value = values[pixel] > localMeans[pixel] * 0.88 ? 255 : 0
    const index = pixel * 4
    pixels[index] = value
    pixels[index + 1] = value
    pixels[index + 2] = value
  }
}

function applyColorEnhancement(pixels: Uint8ClampedArray): void {
  const contrast = 1.12
  for (let index = 0; index < pixels.length; index += 4) {
    const gray = luminance(pixels[index], pixels[index + 1], pixels[index + 2])
    for (let channel = 0; channel < 3; channel += 1) {
      const enhanced = (pixels[index + channel] - 128) * contrast + 128
      pixels[index + channel] = clamp(gray + (enhanced - gray) * 1.08, 0, 255)
    }
  }
}

function applyShadowRemoval(pixels: Uint8ClampedArray, width: number, height: number): void {
  const values = createLuminance(pixels)
  const localMeans = createLocalMeans(values, width, height, 48)
  for (let pixel = 0; pixel < values.length; pixel += 1) {
    const correction = Math.min(2.2, 220 / Math.max(50, localMeans[pixel]))
    const index = pixel * 4
    for (let channel = 0; channel < 3; channel += 1) {
      pixels[index + channel] = clamp(pixels[index + channel] * correction, 0, 255)
    }
  }
}

function applySharpening(pixels: Uint8ClampedArray, width: number, height: number, amount: number): void {
  if (amount <= 0 || width < 3 || height < 3) return
  const source = new Uint8ClampedArray(pixels)
  const strength = clamp(amount, 0, 2) * 0.65
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const pixel = y * width + x
      const index = pixel * 4
      for (let channel = 0; channel < 3; channel += 1) {
        const neighbors = (
          source[index - width * 4 + channel]
          + source[index + width * 4 + channel]
          + source[index - 4 + channel]
          + source[index + 4 + channel]
        ) / 4
        pixels[index + channel] = clamp(
          source[index + channel] + (source[index + channel] - neighbors) * strength,
          0,
          255,
        )
      }
    }
  }
}

export function applyImageFilter(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  filter: ImageFilter,
): void {
  let selectedFilter = filter
  if (filter === 'Auto') {
    let saturation = 0
    let samples = 0
    for (let index = 0; index < pixels.length; index += 4 * 16) {
      const maximum = Math.max(pixels[index], pixels[index + 1], pixels[index + 2])
      const minimum = Math.min(pixels[index], pixels[index + 1], pixels[index + 2])
      saturation += maximum === 0 ? 0 : (maximum - minimum) / maximum
      samples += 1
    }
    selectedFilter = saturation / Math.max(1, samples) < 0.14 ? 'Blanco y negro' : 'Color'
  }

  if (selectedFilter === 'Blanco y negro') {
    applyAdaptiveBlackWhite(pixels, width, height)
  } else if (selectedFilter === 'Grises') {
    for (let index = 0; index < pixels.length; index += 4) {
      const gray = luminance(pixels[index], pixels[index + 1], pixels[index + 2])
      pixels[index] = gray
      pixels[index + 1] = gray
      pixels[index + 2] = gray
    }
  } else if (selectedFilter === 'Color') {
    applyColorEnhancement(pixels)
    applySharpening(pixels, width, height, 0.6)
  } else if (selectedFilter === 'Sin sombras') {
    applyShadowRemoval(pixels, width, height)
  }
}

export function applyImageAdjustments(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  brightness: number,
  contrast: number,
  saturation: number,
  sharpness: number,
): void {
  const contrastFactor = (259 * (contrast + 255)) / (255 * (259 - contrast))
  for (let index = 0; index < pixels.length; index += 4) {
    let red = contrastFactor * (pixels[index] - 128) + 128 + brightness
    let green = contrastFactor * (pixels[index + 1] - 128) + 128 + brightness
    let blue = contrastFactor * (pixels[index + 2] - 128) + 128 + brightness
    const gray = luminance(red, green, blue)
    red = gray + (red - gray) * saturation
    green = gray + (green - gray) * saturation
    blue = gray + (blue - gray) * saturation
    pixels[index] = clamp(red, 0, 255)
    pixels[index + 1] = clamp(green, 0, 255)
    pixels[index + 2] = clamp(blue, 0, 255)
  }
  applySharpening(pixels, width, height, sharpness)
}
