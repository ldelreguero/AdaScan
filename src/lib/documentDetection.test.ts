import { describe, expect, it } from 'vitest'
import { detectDocument, plausibleQuadArea } from './documentDetection'

type RGB = [number, number, number]
type Pt = [number, number]
const W = 240, H = 320

function inside(x: number, y: number, poly: Pt[]) {
  let result = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) result = !result
  }
  return result
}

function render(background: (x: number, y: number) => RGB, poly: Pt[] | null, paper: RGB = [225, 225, 222], text = true) {
  const pixels = new Uint8ClampedArray(W * H * 4)
  let seed = 7
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      seed = (seed * 16807) % 2147483647
      const noise = (seed % 7) - 3
      let color = background(x, y)
      if (poly && inside(x, y, poly)) {
        const margin = inside(x - 22, y, poly) && inside(x + 22, y, poly) && inside(x, y - 24, poly) && inside(x, y + 24, poly)
        color = text && margin && y % 9 < 3 && x % 13 < 10 ? [40, 40, 40] : paper
      }
      pixels.set([color[0] + noise, color[1] + noise, color[2] + noise, 255], (y * W + x) * 4)
    }
  }
  return pixels
}

function expectCorners(pixels: Uint8ClampedArray, expected: Pt[]) {
  const detection = detectDocument(pixels, W, H)
  expect(detection).not.toBeNull()
  detection!.corners.forEach((corner, i) => {
    expect(Math.hypot(corner.x - expected[i][0], corner.y - expected[i][1])).toBeLessThan(3)
  })
}

const skewed: Pt[] = [[55, 45], [185, 55], [212, 275], [28, 265]]
const straight: Pt[] = [[40, 35], [200, 35], [200, 285], [40, 285]]

describe('detectDocument', () => {
  it('finds a page with text on a dark background', () => {
    expectCorners(render(() => [60, 60, 60], skewed), skewed)
    expectCorners(render(() => [60, 60, 60], straight), straight)
  })

  it('finds a page on a low-contrast background', () => {
    expectCorners(render(() => [195, 195, 195], skewed), skewed)
  })

  it('finds a page on a textured background', () => {
    expectCorners(render((x, y) => {
      const v = 120 + 30 * Math.sin((x * 0.8 + y * 0.6) / 4)
      return [v * 1.2, v, v * 0.8]
    }, skewed), skewed)
  })

  it('separates paper from a background with the same brightness but different color', () => {
    expectCorners(render(() => [230, 200, 140], skewed, [204, 204, 204]), skewed)
  })

  it('finds a page with one corner outside the photo', () => {
    const cut: Pt[] = [[50, 40], [200, 60], [255, 270], [30, 280]]
    expectCorners(render(() => [70, 70, 70], cut), cut)
  })

  it('returns nothing when there is no document', () => {
    expect(detectDocument(render(() => [128, 128, 128], null), W, H)).toBeNull()
    expect(detectDocument(render((x) => [60 + x / 2, 60 + x / 2, 60 + x / 2], null), W, H)).toBeNull()
    expect(detectDocument(render(() => [80, 80, 80], [[120, 30], [225, 290], [15, 290]]), W, H)).toBeNull()
  })

  it('does not crop an inner box of an already framed page', () => {
    const pixels = render(() => [250, 250, 250], null)
    for (let y = 80; y <= 240; y += 1) {
      for (let x = 30; x <= 210; x += 1) {
        if (x < 32 || x > 208 || y < 82 || y > 238) pixels.set([30, 30, 30, 255], (y * W + x) * 4)
      }
    }
    expect(detectDocument(pixels, W, H)).toBeNull()
  })
})

describe('plausibleQuadArea', () => {
  const quad = (points: Pt[]) => points.map(([x, y]) => ({ x, y }))
  it('accepts a reasonable page and rejects distorted shapes', () => {
    expect(plausibleQuadArea(quad(skewed), W, H)).toBeGreaterThan(0.3)
    expect(plausibleQuadArea(quad([[50, 50], [200, 200], [210, 280], [45, 110]]), W, H)).toBe(0)
    expect(plausibleQuadArea(quad([[10, 10], [50, 10], [50, 60], [10, 60]]), W, H)).toBe(0)
  })
})
