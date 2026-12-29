import { describe, expect, it } from 'vitest'
import { parsePageRange } from './pdfRange'

describe('parsePageRange', () => {
  it('expande rangos y páginas individuales', () => {
    expect(parsePageRange('1-3, 5', 10)).toEqual([0, 1, 2, 4])
  })

  it('rechaza páginas fuera de rango', () => {
    expect(parsePageRange('0, 4-20', 10)).toEqual([3, 4, 5, 6, 7, 8, 9])
  })
})
