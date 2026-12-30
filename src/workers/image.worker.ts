import { applyImageAdjustments, applyImageFilter } from '../lib/imageProcessing'
import { DETECTION_MAX_DIMENSION, detectDocument, type QuadrilateralDetection } from '../lib/documentDetection'
import { WORKING_MAX_DIMENSION, fitWithin, warpPerspective } from '../lib/perspective'
import type { ImageRequest, ImageResponse, ImageResult } from '../lib/imageWorkerProtocol'

function createContext(width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('No se pudo preparar el canvas')
  return { canvas, context }
}

function readPixels(source: CanvasImageSource, width: number, height: number): ImageData {
  const { context } = createContext(width, height)
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  // Fondo blanco para imágenes con transparencia.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, width, height)
  context.drawImage(source, 0, 0, width, height)
  return context.getImageData(0, 0, width, height)
}

function encode(image: ImageData, quality = 0.92): Promise<Blob> {
  const { canvas, context } = createContext(image.width, image.height)
  context.putImageData(image, 0, 0)
  return canvas.convertToBlob({ type: 'image/jpeg', quality })
}

function detect(bitmap: ImageBitmap, width: number, height: number): QuadrilateralDetection | null {
  const small = fitWithin(width, height, DETECTION_MAX_DIMENSION)
  const detection = detectDocument(readPixels(bitmap, small.width, small.height).data, small.width, small.height)
  if (!detection) return null
  const sx = width / small.width, sy = height / small.height
  return { ...detection, corners: detection.corners.map((p) => ({ x: p.x * sx, y: p.y * sy })) }
}

async function handle({ source, task }: ImageRequest): Promise<ImageResult> {
  const bitmap = await createImageBitmap(source)
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height, WORKING_MAX_DIMENSION)

    if (task.type === 'detect') return { detection: detect(bitmap, bitmap.width, bitmap.height) }

    if (task.type === 'warp') {
      const sx = width / bitmap.width, sy = height / bitmap.height
      const image = readPixels(bitmap, width, height)
      const out = warpPerspective(image.data, width, height, task.corners.map((p) => ({ x: p.x * sx, y: p.y * sy })))
      return { blob: await encode(new ImageData(out.data, out.width, out.height), 0.95), corrected: true }
    }

    if (task.type === 'auto') {
      let detection: QuadrilateralDetection | null = null
      let note: string | undefined
      try {
        detection = detect(bitmap, width, height)
      } catch (error) {
        note = `Falló la detección automática: ${error instanceof Error ? error.message : 'error desconocido.'}`
      }
      const image = readPixels(bitmap, width, height)
      const original = { blob: await encode(image), width, height }
      if (detection) {
        try {
          const out = warpPerspective(image.data, width, height, detection.corners)
          return { blob: await encode(new ImageData(out.data, out.width, out.height), 0.95), corrected: true, detection, original }
        } catch (error) {
          note = `Falló la corrección de perspectiva: ${error instanceof Error ? error.message : 'error desconocido.'}`
        }
      }
      return { blob: original.blob, corrected: false, detection, note, original }
    }

    const image = readPixels(bitmap, width, height)
    if (task.type === 'adjust') {
      applyImageAdjustments(image.data, width, height, task.brightness, task.contrast, task.saturation, task.sharpness)
    } else {
      applyImageFilter(image.data, width, height, task.filter)
    }
    return { blob: await encode(image) }
  } finally {
    bitmap.close()
  }
}

self.onmessage = async (event: MessageEvent<ImageRequest>) => {
  const { id } = event.data
  let response: ImageResponse
  try {
    response = { id, ok: true, result: await handle(event.data) }
  } catch (error) {
    response = { id, ok: false, error: error instanceof Error ? error.message : 'Error de procesamiento' }
  }
  self.postMessage(response)
}
