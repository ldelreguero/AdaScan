import { describe, expect, it } from 'vitest'
import { createGradientMap, removeText, toDocumentChannels } from './adaptiveEdges'

function image(width: number, height: number, at: (x: number, y: number) => number[]) {
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) pixels.set([...at(x, y), 255], (y * width + x) * 4)
  return toDocumentChannels(pixels, width, height)
}

describe('removeText', () => {
  it('erases thin dark strokes and keeps the page border and color', () => {
    const channels = removeText(image(80, 60, (x, y) => x < 30 ? [50, 50, 50] : y % 10 === 5 && x > 40 ? [20, 20, 20] : [230, 220, 180]), 3)
    const stroke = 25 * 80 + 60
    expect(channels.luma[stroke]).toBeGreaterThan(210)
    expect(channels.yellowBlue[stroke]).toBeGreaterThan(15)
    expect(channels.luma[25 * 80 + 26]).toBeLessThan(60)
    expect(channels.luma[25 * 80 + 33]).toBeGreaterThan(210)
  })
})

describe('createGradientMap', () => {
  it('adapts its threshold to contrast and keeps thin edges', () => {
    const low = createGradientMap(image(60, 60, (x) => x < 30 ? [100, 100, 100] : [130, 130, 130]))
    const high = createGradientMap(image(60, 60, (x) => x < 30 ? [20, 20, 20] : [230, 230, 230]))
    expect(high.threshold).toBeGreaterThan(low.threshold)
    expect(low.edges.slice(30 * 60, 31 * 60).reduce((a, b) => a + b, 0)).toBe(1)
  })

  it('returns no edges for a flat image', () => {
    expect(createGradientMap(image(40, 40, () => [128, 128, 128])).edges.some(Boolean)).toBe(false)
  })
})
