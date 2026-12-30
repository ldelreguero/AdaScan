import { describe, expect, it } from 'vitest'
import {
  detectQuadrilateralCandidateFromEdges,
  detectQuadrilateralFromEdges,
} from './documentDetection'

function drawLine(
  edges: Uint8Array,
  width: number,
  start: readonly [number, number],
  end: readonly [number, number],
) {
  const steps = Math.max(Math.abs(end[0] - start[0]), Math.abs(end[1] - start[1]))
  for (let step = 0; step <= steps; step += 1) {
    const ratio = step / steps
    const x = Math.round(start[0] + (end[0] - start[0]) * ratio)
    const y = Math.round(start[1] + (end[1] - start[1]) * ratio)
    edges[y * width + x] = 1
  }
}

describe('detectQuadrilateralFromEdges', () => {
  it('finds four corners of a skewed document instead of an axis-aligned box', () => {
    const width = 200
    const height = 200
    const edges = new Uint8Array(width * height)
    const expected = [[25, 20], [170, 35], [160, 180], [15, 165]] as const
    for (let index = 0; index < expected.length; index += 1) {
      drawLine(edges, width, expected[index], expected[(index + 1) % expected.length])
    }

    const corners = detectQuadrilateralFromEdges(edges, width, height)

    expect(corners).not.toBeNull()
    expect(corners).toHaveLength(4)
    for (let index = 0; index < expected.length; index += 1) {
      expect(Math.abs(corners![index].x - expected[index][0])).toBeLessThan(2)
      expect(Math.abs(corners![index].y - expected[index][1])).toBeLessThan(2)
    }
    expect(detectQuadrilateralCandidateFromEdges(edges, width, height)?.confidence).toBeGreaterThan(0.7)
  })

  it('returns no candidate for an empty edge map', () => {
    expect(detectQuadrilateralFromEdges(new Uint8Array(100 * 100), 100, 100)).toBeNull()
  })
})
