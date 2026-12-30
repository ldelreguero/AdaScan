import { describe, expect, it } from 'vitest'
import { createAdaptiveEdgeMap } from './adaptiveEdges'
import { detectQuadrilateralCandidateFromEdges } from './documentDetection'

function createDocumentImage(
  width: number,
  height: number,
  background: number,
  paper: number,
): Uint8Array {
  const gray = new Uint8Array(width * height).fill(background)
  const corners = [[35, 30], [205, 43], [195, 265], [28, 250]] as const
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let inside = false
      for (let index = 0, previous = corners.length - 1; index < corners.length; previous = index, index += 1) {
        const [currentX, currentY] = corners[index]
        const [previousX, previousY] = corners[previous]
        if ((currentY > y) !== (previousY > y)
          && x < (previousX - currentX) * (y - currentY) / (previousY - currentY) + currentX) {
          inside = !inside
        }
      }
      if (inside) gray[y * width + x] = paper
    }
  }
  return gray
}

describe('createAdaptiveEdgeMap', () => {
  it('adapts its threshold to low- and high-contrast document edges', () => {
    const lowContrast = createAdaptiveEdgeMap(createDocumentImage(240, 300, 90, 104), 240, 300)
    const highContrast = createAdaptiveEdgeMap(createDocumentImage(240, 300, 20, 230), 240, 300)

    expect(lowContrast.edges.some(Boolean)).toBe(true)
    expect(highContrast.edges.some(Boolean)).toBe(true)
    expect(highContrast.threshold).toBeGreaterThan(lowContrast.threshold)
    expect(detectQuadrilateralCandidateFromEdges(lowContrast.edges, 240, 300)?.confidence).toBeGreaterThan(0.35)
    expect(detectQuadrilateralCandidateFromEdges(highContrast.edges, 240, 300)?.confidence).toBeGreaterThan(0.35)
  })

  it('returns an empty edge map when the image has no contrast', () => {
    const flat = createAdaptiveEdgeMap(new Uint8Array(100 * 100).fill(128), 100, 100)

    expect(flat.threshold).toBe(0)
    expect(flat.edges.some(Boolean)).toBe(false)
  })
})
