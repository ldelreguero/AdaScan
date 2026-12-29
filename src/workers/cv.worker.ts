interface CvPoint { x: number; y: number }
type CvRequest =
  | { type: 'detect'; bitmap: ImageBitmap }
  | { type: 'warp'; bitmap: ImageBitmap; corners: CvPoint[] }

/* eslint-disable @typescript-eslint/no-explicit-any */
let cv: any = null

async function loadCv() {
  if (cv) return cv
  await import('@techstark/opencv-js')
  cv = (globalThis as any).cv
  if (!cv?.Mat) throw new Error('OpenCV.js no pudo iniciar')
  if (cv instanceof Promise) cv = await cv
  return cv
}

self.onmessage = async (event: MessageEvent<CvRequest>) => {
  try {
    const cvApi = await loadCv()
    const { bitmap } = event.data
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No se pudo preparar OpenCV')
    context.drawImage(bitmap, 0, 0)
    const src = cvApi.imread(canvas)
    const gray = new cvApi.Mat()
    const blurred = new cvApi.Mat()
    const edges = new cvApi.Mat()
    cvApi.cvtColor(src, gray, cvApi.COLOR_RGBA2GRAY)
    cvApi.GaussianBlur(gray, blurred, new cvApi.Size(5, 5), 0)
    cvApi.Canny(blurred, edges, 50, 150)
    cvApi.dilate(edges, edges, cvApi.Mat.ones(3, 3, cvApi.CV_8U))

    const contours = new cvApi.MatVector()
    const hierarchy = new cvApi.Mat()
    cvApi.findContours(edges, contours, hierarchy, cvApi.RETR_LIST, cvApi.CHAIN_APPROX_SIMPLE)

    let corners: CvPoint[] | null = null
    let largestArea = bitmap.width * bitmap.height * 0.2
    for (let index = 0; index < contours.size(); index += 1) {
      const contour = contours.get(index)
      const perimeter = cvApi.arcLength(contour, true)
      const approximation = new cvApi.Mat()
      cvApi.approxPolyDP(contour, approximation, 0.02 * perimeter, true)
      const area = cvApi.contourArea(approximation)
      if (approximation.rows === 4 && area > largestArea) {
        const points: CvPoint[] = []
        for (let pointIndex = 0; pointIndex < 4; pointIndex += 1) {
          const point = approximation.intPtr(pointIndex)
          points.push({ x: point[0], y: point[1] })
        }
        corners = points
        largestArea = area
      }
      approximation.delete()
      contour.delete()
    }

    if (event.data.type === 'detect') {
      self.postMessage({ ok: true, corners })
    } else {
      if (!corners && event.data.corners) corners = event.data.corners
      if (!corners) throw new Error('No se detectaron cuatro bordes')
      const ordered = [...corners].sort((a, b) => (a.x + a.y) - (b.x + b.y))
      const tl = ordered[0]
      const br = ordered[3]
      const remaining = [ordered[1], ordered[2]].sort((a, b) => a.y - b.y)
      const tr = remaining[0].x < remaining[1].x ? remaining[0] : remaining[1]
      const bl = remaining[0].x < remaining[1].x ? remaining[1] : remaining[0]
      const width = Math.round(Math.max(
        Math.hypot(br.x - bl.x, br.y - bl.y),
        Math.hypot(tr.x - tl.x, tr.y - tl.y),
      ))
      const height = Math.round(Math.max(
        Math.hypot(tr.x - br.x, tr.y - br.y),
        Math.hypot(tl.x - bl.x, tl.y - bl.y),
      ))
      if (width < 10 || height < 10) throw new Error('El documento detectado es demasiado pequeño')
      const source = cvApi.matFromArray(4, 1, cvApi.CV_32FC2, [
        tl.x, tl.y, tr.x, tr.y, br.x, br.y, bl.x, bl.y,
      ])
      const destination = cvApi.matFromArray(4, 1, cvApi.CV_32FC2, [
        0, 0, width, 0, width, height, 0, height,
      ])
      const matrix = cvApi.getPerspectiveTransform(source, destination)
      const warped = new cvApi.Mat()
      cvApi.warpPerspective(src, warped, matrix, new cvApi.Size(width, height))
      const outputCanvas = new OffscreenCanvas(width, height)
      cvApi.imshow(outputCanvas, warped)
      const blob = await outputCanvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 })
      matrix.delete()
      source.delete()
      destination.delete()
      warped.delete()
      self.postMessage({ ok: true, blob })
    }

    src.delete()
    gray.delete()
    blurred.delete()
    edges.delete()
    contours.delete()
    hierarchy.delete()
    bitmap.close()
  } catch (error) {
    self.postMessage({ ok: false, error: error instanceof Error ? error.message : 'Error OpenCV' })
  }
}
