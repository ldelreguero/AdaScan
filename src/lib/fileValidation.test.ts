import { describe, expect, it } from 'vitest'
import { validateDocumentFile, validateImageFiles } from './fileValidation'

describe('fileValidation', () => {
  it('rechaza imágenes con extensión o MIME no válido', () => {
    const file = new File(['x'], 'not-image.txt', { type: 'text/plain' })
    expect(validateImageFiles([file])).toContain('tipo')
  })

  it('acepta un PDF válido dentro del límite', () => {
    const file = new File(['pdf'], 'documento.pdf', { type: 'application/pdf' })
    expect(validateDocumentFile(file)).toBeNull()
  })

  it('rechaza extensiones documentales no admitidas', () => {
    const file = new File(['exe'], 'archivo.exe', { type: 'application/octet-stream' })
    expect(validateDocumentFile(file)).toContain('formato')
  })
})
