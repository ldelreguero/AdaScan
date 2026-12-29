type ImageRequest =
  | { type: 'filter'; bitmap: ImageBitmap; filter: 'Grises' | 'Blanco y negro' | 'Color' | 'Sin sombras' | 'Auto' }
  | { type: 'rotate'; bitmap: ImageBitmap; degrees: 90 | 270 }
  | { type: 'adjust'; bitmap: ImageBitmap; brightness: number; contrast: number; saturation: number; sharpness: number }

self.onmessage = (event: MessageEvent<ImageRequest>) => {
  try {
    const request = event.data
    const canvas = new OffscreenCanvas(request.bitmap.width, request.bitmap.height)
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('No se pudo preparar el canvas')
    context.drawImage(request.bitmap, 0, 0)

    if (request.type === 'adjust') {
      const image = context.getImageData(0, 0, canvas.width, canvas.height)
      const pixels = image.data
      const brightness = request.brightness
      const contrast = (259 * (request.contrast + 255)) / (255 * (259 - request.contrast))
      for (let index = 0; index < pixels.length; index += 4) {
        let red = contrast * (pixels[index] - 128) + 128 + brightness
        let green = contrast * (pixels[index + 1] - 128) + 128 + brightness
        let blue = contrast * (pixels[index + 2] - 128) + 128 + brightness
        const gray = red * 0.299 + green * 0.587 + blue * 0.114
        red = gray + (red - gray) * request.saturation
        green = gray + (green - gray) * request.saturation
        blue = gray + (blue - gray) * request.saturation
        pixels[index] = Math.max(0, Math.min(255, red))
        pixels[index + 1] = Math.max(0, Math.min(255, green))
        pixels[index + 2] = Math.max(0, Math.min(255, blue))
      }
      context.putImageData(image, 0, 0)
    } else if (request.type === 'filter' && request.filter !== 'Auto') {
      const image = context.getImageData(0, 0, canvas.width, canvas.height)
      const pixels = image.data
      for (let index = 0; index < pixels.length; index += 4) {
        const red = pixels[index]
        const green = pixels[index + 1]
        const blue = pixels[index + 2]
        if (request.filter === 'Grises') {
          const gray = Math.round(red * 0.299 + green * 0.587 + blue * 0.114)
          pixels[index] = gray
          pixels[index + 1] = gray
          pixels[index + 2] = gray
        } else if (request.filter === 'Blanco y negro') {
          const average = red * 0.299 + green * 0.587 + blue * 0.114
          const value = average > 155 ? 255 : 0
          pixels[index] = value
          pixels[index + 1] = value
          pixels[index + 2] = value
        } else if (request.filter === 'Color') {
          pixels[index] = Math.min(255, red * 1.08)
          pixels[index + 1] = Math.min(255, green * 1.05)
          pixels[index + 2] = Math.min(255, blue * 1.08)
        } else {
          const gray = Math.round((red + green + blue) / 3)
          pixels[index] = Math.min(255, gray * 1.18)
          pixels[index + 1] = Math.min(255, gray * 1.18)
          pixels[index + 2] = Math.min(255, gray * 1.18)
        }
      }
      context.putImageData(image, 0, 0)
    } else if (request.type === 'rotate') {
      const output = new OffscreenCanvas(request.bitmap.height, request.bitmap.width)
      const outputContext = output.getContext('2d')
      if (!outputContext) throw new Error('No se pudo preparar la rotación')
      outputContext.translate(output.width / 2, output.height / 2)
      outputContext.rotate(request.degrees === 90 ? Math.PI / 2 : -Math.PI / 2)
      outputContext.drawImage(request.bitmap, -request.bitmap.width / 2, -request.bitmap.height / 2)
      void output.convertToBlob({ type: 'image/jpeg', quality: 0.92 }).then((blob) =>
        self.postMessage({ ok: true, blob }),
      )
      return
    }

    void canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 }).then((blob) =>
      self.postMessage({ ok: true, blob }),
    )
  } catch (error) {
    self.postMessage({ ok: false, error: error instanceof Error ? error.message : 'Error de procesamiento' })
  }
}
