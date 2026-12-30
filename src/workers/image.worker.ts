import { applyImageAdjustments, applyImageFilter, type ImageFilter } from '../lib/imageProcessing'

type ImageRequest =
  | { type: 'filter'; bitmap: ImageBitmap; filter: ImageFilter }
  | { type: 'rotate'; bitmap: ImageBitmap; degrees: 90 | 270 }
  | { type: 'adjust'; bitmap: ImageBitmap; brightness: number; contrast: number; saturation: number; sharpness: number }

self.onmessage = async (event: MessageEvent<ImageRequest>) => {
  const request = event.data
  try {
    const canvas = new OffscreenCanvas(request.bitmap.width, request.bitmap.height)
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('No se pudo preparar el canvas')

    if (request.type === 'rotate') {
      const output = new OffscreenCanvas(request.bitmap.height, request.bitmap.width)
      const outputContext = output.getContext('2d')
      if (!outputContext) throw new Error('No se pudo preparar la rotación')
      outputContext.translate(output.width / 2, output.height / 2)
      outputContext.rotate(request.degrees === 90 ? Math.PI / 2 : -Math.PI / 2)
      outputContext.drawImage(request.bitmap, -request.bitmap.width / 2, -request.bitmap.height / 2)
      self.postMessage({ ok: true, blob: await output.convertToBlob({ type: 'image/jpeg', quality: 0.92 }) })
      return
    }

    context.drawImage(request.bitmap, 0, 0)
    const image = context.getImageData(0, 0, canvas.width, canvas.height)
    if (request.type === 'adjust') {
      applyImageAdjustments(
        image.data,
        canvas.width,
        canvas.height,
        request.brightness,
        request.contrast,
        request.saturation,
        request.sharpness,
      )
    } else {
      applyImageFilter(image.data, canvas.width, canvas.height, request.filter)
    }
    context.putImageData(image, 0, 0)
    self.postMessage({ ok: true, blob: await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 }) })
  } catch (error) {
    self.postMessage({ ok: false, error: error instanceof Error ? error.message : 'Error de procesamiento' })
  } finally {
    request.bitmap.close()
  }
}
