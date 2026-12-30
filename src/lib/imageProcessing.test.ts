import { describe, expect, it } from 'vitest'
import { applyImageAdjustments, applyImageFilter } from './imageProcessing'

describe('imageProcessing', () => {
  it('uses local thresholds to keep text readable under uneven lighting', () => {
    const width = 128
    const height = 32
    const pixels = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = (y * width + x) * 4
        const paper = x < width / 2 ? 240 : 100
        pixels[index] = paper
        pixels[index + 1] = paper
        pixels[index + 2] = paper
        pixels[index + 3] = 255
      }
    }
    for (const [x, y] of [[8, 8], [112, 8]]) {
      const index = (y * width + x) * 4
      pixels[index] = 25
      pixels[index + 1] = 25
      pixels[index + 2] = 25
    }

    applyImageFilter(pixels, width, height, 'Blanco y negro')

    expect(pixels[(8 * width + 8) * 4]).toBe(0)
    expect(pixels[(8 * width + 112) * 4]).toBe(0)
    expect(pixels[(16 * width + 8) * 4]).toBe(255)
    expect(pixels[(16 * width + 112) * 4]).toBe(255)
  })

  it('sharpens edges when the adjustment is enabled', () => {
    const pixels = new Uint8ClampedArray([
      0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255,
      0, 0, 0, 255, 120, 120, 120, 255, 255, 255, 255, 255,
      0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255,
    ])
    const center = 4 * 4

    applyImageAdjustments(pixels, 3, 3, 0, 0, 1, 1)

    expect(pixels[center]).not.toBe(120)
  })

  it('applies an automatic filter instead of leaving pixels unchanged', () => {
    const pixels = new Uint8ClampedArray([
      200, 80, 40, 255,
      120, 50, 25, 255,
      245, 220, 180, 255,
      50, 25, 10, 255,
    ])
    const before = [...pixels]

    applyImageFilter(pixels, 2, 2, 'Auto')

    expect([...pixels]).not.toEqual(before)
  })
})
