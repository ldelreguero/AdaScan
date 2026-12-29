import { db, type ScanDocument } from '../db'

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  const chunkSize = 0x8000
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize))
  }
  return btoa(binary)
}

async function base64ToBlob(value: string, type: string): Promise<Blob> {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return new Blob([bytes], { type })
}

export async function exportBackup(): Promise<Blob> {
  const documentos = await db.documentos.toArray()
  const paginas = await db.paginas.toArray()
  const archivos = await db.archivos.toArray()
  const config = await db.config.toArray()

  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    documentos: await Promise.all(documentos.map(async (document) => ({
      ...document,
      thumbnail: document.thumbnail ? {
        type: document.thumbnail.type,
        base64: await blobToBase64(document.thumbnail),
      } : undefined,
    }))),
    paginas: await Promise.all(paginas.map(async (page) => ({
      ...page,
      blob: { type: page.blob.type, base64: await blobToBase64(page.blob) },
      searchablePdf: page.searchablePdf
        ? { type: page.searchablePdf.type, base64: await blobToBase64(page.searchablePdf) }
        : undefined,
    }))),
    archivos: await Promise.all(archivos.map(async (file) => ({
      ...file,
      blob: { type: file.blob.type, base64: await blobToBase64(file.blob) },
    }))),
    config,
  }

  return new Blob([JSON.stringify(payload)], { type: 'application/json' })
}

export async function importBackup(file: Blob): Promise<void> {
  const payload = JSON.parse(await file.text()) as {
    version: number
    documentos?: Array<ScanDocument & { thumbnail?: { type: string; base64: string } }>
    paginas?: Array<{ id?: number; documentId: number; position: number; blob: { type: string; base64: string }; searchablePdf?: { type: string; base64: string }; ocrText: string; ocrStatus: 'pending' | 'done' | 'modified' }>
    archivos?: Array<{ id?: number; documentId: number; name: string; type: string; blob: { type: string; base64: string } }>
    config?: Array<{ key: string; value: unknown }>
  }
  if (payload.version !== 1) {
    throw new Error(`Versión de backup no compatible: ${payload.version}`)
  }

  await db.transaction('rw', db.documentos, db.paginas, db.archivos, db.config, async () => {
    await db.documentos.clear()
    await db.paginas.clear()
    await db.archivos.clear()
    await db.config.clear()

    if (payload.documentos) {
      const documentos = await Promise.all(payload.documentos.map(async (document) => ({
        ...document,
        thumbnail: document.thumbnail
          ? await base64ToBlob(document.thumbnail.base64, document.thumbnail.type)
          : undefined,
      })))
      await db.documentos.bulkAdd(documentos)
    }
    if (payload.paginas) {
      const paginas = await Promise.all(payload.paginas.map(async (page) => ({
        ...page,
        blob: await base64ToBlob(page.blob.base64, page.blob.type),
        searchablePdf: page.searchablePdf
          ? await base64ToBlob(page.searchablePdf.base64, page.searchablePdf.type)
          : undefined,
      })))
      await db.paginas.bulkAdd(paginas)
    }
    if (payload.archivos) {
      const archivos = await Promise.all(payload.archivos.map(async (scanFile) => ({
        ...scanFile,
        blob: await base64ToBlob(scanFile.blob.base64, scanFile.blob.type),
      })))
      await db.archivos.bulkAdd(archivos)
    }
    if (payload.config) await db.config.bulkAdd(payload.config)
  })
}
