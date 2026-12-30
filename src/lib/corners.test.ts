import { describe, expect, it } from 'vitest'
import { orderQuadrilateral } from './corners'

describe('orderQuadrilateral', () => {
  it('orders a skewed quadrilateral clockwise from its upper-left corner', () => {
    const corners = [
      { x: 90, y: 30 },
      { x: 15, y: 15 },
      { x: 100, y: 160 },
      { x: 5, y: 140 },
    ]

    expect(orderQuadrilateral(corners)).toEqual([
      { x: 15, y: 15 },
      { x: 90, y: 30 },
      { x: 100, y: 160 },
      { x: 5, y: 140 },
    ])
  })

  it('rejects inputs that cannot describe a quadrilateral', () => {
    expect(() => orderQuadrilateral([{ x: 0, y: 0 }])).toThrow('cuatro')
  })
})
