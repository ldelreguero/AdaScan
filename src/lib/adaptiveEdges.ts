export interface AdaptiveEdgeMap {
  edges: Uint8Array
  threshold: number
  contrast: number
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function createAdaptiveEdgeMap(
  gray: Uint8Array,
  width: number,
  height: number,
): AdaptiveEdgeMap {
  const edges = new Uint8Array(width * height)
  if (width < 3 || height < 3 || gray.length !== width * height) {
    return { edges, threshold: 0, contrast: 0 }
  }

  const smoothed = new Uint8Array(gray.length)
  smoothed.set(gray)
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const index = y * width + x
      smoothed[index] = Math.round((
        gray[index - width - 1] + gray[index - width] + gray[index - width + 1]
        + gray[index - 1] + gray[index] + gray[index + 1]
        + gray[index + width - 1] + gray[index + width] + gray[index + width + 1]
      ) / 9)
    }
  }

  const histogram = new Uint32Array(1444)
  const magnitudes = new Uint16Array(gray.length)
  let nonZeroCount = 0
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const index = y * width + x
      const gx =
        -smoothed[index - width - 1] + smoothed[index - width + 1]
        - 2 * smoothed[index - 1] + 2 * smoothed[index + 1]
        - smoothed[index + width - 1] + smoothed[index + width + 1]
      const gy =
        -smoothed[index - width - 1] - 2 * smoothed[index - width] - smoothed[index - width + 1]
        + smoothed[index + width - 1] + 2 * smoothed[index + width] + smoothed[index + width + 1]
      const magnitude = Math.min(1443, Math.round(Math.hypot(gx, gy)))
      magnitudes[index] = magnitude
      if (magnitude > 0) {
        histogram[magnitude] += 1
        nonZeroCount += 1
      }
    }
  }

  if (nonZeroCount === 0) return { edges, threshold: 0, contrast: 0 }

  const percentileRank = Math.ceil(nonZeroCount * 0.85)
  let cumulative = 0
  let contrast = 0
  for (let magnitude = 1; magnitude < histogram.length; magnitude += 1) {
    cumulative += histogram[magnitude]
    if (cumulative >= percentileRank) {
      contrast = magnitude
      break
    }
  }
  const threshold = Math.round(clamp(contrast * 0.35, 8, 180))
  for (let index = 0; index < magnitudes.length; index += 1) {
    edges[index] = magnitudes[index] >= threshold ? 1 : 0
  }
  return { edges, threshold, contrast }
}
