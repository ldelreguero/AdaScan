import { describe, expect, it } from 'vitest'
import { normalizeSearch } from './search'

describe('normalizeSearch', () => {
  it('normaliza acentos y mayúsculas', () => {
    expect(normalizeSearch('CAFÉ')).toBe('cafe')
  })

  it('elimina espacios exteriores', () => {
    expect(normalizeSearch('  factura española  ')).toBe('factura espanola')
  })
})
