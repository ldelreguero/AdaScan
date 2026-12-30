import { describe, expect, it } from 'vitest'
import { estimateAspectRatio, fitWithin, warpPerspective } from './perspective'

describe('perspective', () => {
  it('limits the longest side without upscaling', () => {
    expect(fitWithin(3000, 4000, 2000)).toEqual({ width: 1500, height: 2000 })
    expect(fitWithin(800, 600, 2000)).toEqual({ width: 800, height: 600 })
  })

  it('recovers the real aspect ratio of a tilted page', () => {
    const focal = 800, tilt = 0.7
    const project = (x: number, y: number) => {
      const z = 5 - y * Math.sin(tilt)
      return { x: 400 + focal * x / z, y: 500 + focal * y * Math.cos(tilt) / z }
    }
    const corners = [project(-1, -1.4), project(1, -1.4), project(1, 1.4), project(-1, 1.4)]
    expect(estimateAspectRatio(corners, 800, 1000)).toBeCloseTo(1 / 1.4, 2)
  })

  it('maps the selected region to the output', () => {
    const source = new Uint8ClampedArray(100 * 100 * 4)
    for (let y = 20; y < 80; y += 1) for (let x = 20; x < 80; x += 1) source.set([200, 100, 50, 255], (y * 100 + x) * 4)
    const out = warpPerspective(source, 100, 100, [{ x: 20, y: 20 }, { x: 79, y: 20 }, { x: 79, y: 79 }, { x: 20, y: 79 }])
    expect(out.width).toBe(59)
    expect([...out.data.slice(0, 4)]).toEqual([200, 100, 50, 255])
    expect([...out.data.slice(-4)]).toEqual([200, 100, 50, 255])
  })
})
