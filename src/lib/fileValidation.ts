export const IMAGE_MAX_BYTES = 25 * 1024 * 1024
export const DOCUMENT_MAX_BYTES = 100 * 1024 * 1024

export function validateImageFiles(files: File[]): string | null {
  for (const file of files) {
    if (!file.type.startsWith('image/')) return `${file.name}: tipo de archivo no admitido`
    if (file.size > IMAGE_MAX_BYTES) return `${file.name}: supera el límite de 25 MB`
  }
  return null
}

export function validateDocumentFile(file: File): string | null {
  if (file.size > DOCUMENT_MAX_BYTES) return `${file.name}: supera el límite de 100 MB`
  const extension = file.name.split('.').pop()?.toLowerCase()
  if (!extension || !['pdf', 'docx', 'xlsx', 'xls'].includes(extension)) {
    return `${file.name}: formato no admitido`
  }
  return null
}
