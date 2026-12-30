import type { ImageRequest, ImageResponse, ImageResult, ImageTask } from './imageWorkerProtocol'

const TIMEOUT_MS = 20000

let worker: Worker | null = null
let nextId = 1
let queue: Promise<unknown> = Promise.resolve()

function getWorker(): Worker {
  worker ??= new Worker(new URL('../workers/image.worker.ts', import.meta.url), { type: 'module' })
  return worker
}

function resetWorker() {
  worker?.terminate()
  worker = null
}

/** Los workers no pueden decodificar SVG, así que se rasteriza antes. */
async function toDecodable(blob: Blob): Promise<Blob> {
  if (blob.type !== 'image/svg+xml') return blob
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth || 1200
    canvas.height = image.naturalHeight || 1600
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((value) => value ? resolve(value) : reject(new Error('No se pudo leer la imagen')), 'image/png'))
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function execute(blob: Blob, task: ImageTask): Promise<ImageResult> {
  const source = await toDecodable(blob)
  const current = getWorker()
  const id = nextId++
  return await new Promise<ImageResult>((resolve, reject) => {
    const fail = (message: string) => {
      window.clearTimeout(timeout)
      resetWorker()
      reject(new Error(message))
    }
    const timeout = window.setTimeout(() => fail('El procesamiento de la imagen tardó demasiado.'), TIMEOUT_MS)
    current.onmessage = (event: MessageEvent<ImageResponse>) => {
      if (event.data.id !== id) return
      window.clearTimeout(timeout)
      if ('error' in event.data) reject(new Error(event.data.error))
      else resolve(event.data.result)
    }
    current.onerror = () => fail('No se pudo iniciar el procesamiento de imágenes.')
    const request: ImageRequest = { id, source, task }
    try {
      current.postMessage(request)
    } catch (error) {
      fail(error instanceof Error ? error.message : 'No se pudo enviar la imagen.')
    }
  })
}

/** Ejecuta las tareas de a una en un único worker reutilizable. */
export function runImageTask(blob: Blob, task: ImageTask): Promise<ImageResult> {
  const result = queue.then(() => execute(blob, task))
  queue = result.catch(() => undefined)
  return result
}

export async function runImageTaskForBlob(blob: Blob, task: ImageTask): Promise<Blob> {
  const result = await runImageTask(blob, task)
  if (!result.blob) throw new Error('No se pudo procesar la imagen.')
  return result.blob
}
