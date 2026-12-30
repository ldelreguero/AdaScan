import {
  useEffect, useRef, useState, type ChangeEvent, type DragEvent, type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  Archive, Camera, ChevronLeft, ChevronRight, FilePlus2, Files, FolderInput, Home, ImagePlus,
  Languages, Moon, ScanLine, Share2, Sun, Trash2,
  Upload, Download, RotateCw, RotateCcw, Copy,
} from 'lucide-react'
import { db, type ScanDocument } from './db'
import { normalizeSearch } from './lib/search'
import { parsePageRange } from './lib/pdfRange'
import { validateDocumentFile, validateImageFiles } from './lib/fileValidation'

type Section = 'inicio' | 'escanear' | 'editar' | 'exportar' | 'documentos' | 'herramientas'
type FilterName = 'Auto' | 'Blanco y negro' | 'Grises' | 'Color' | 'Sin sombras'

interface PageItem {
  id: string
  name: string
  blob: Blob
  url: string
  ocrText: string
  searchablePdf?: Uint8Array
  baseBlob: Blob
}

interface DetectedCorner { x: number; y: number }
interface DetectedDocument {
  corners: DetectedCorner[]
  confidence: number
}
interface CvWorkerResponse {
  ok: boolean
  detection?: DetectedDocument | null
  blob?: Blob
  error?: string
}

const MIN_AUTO_CORRECTION_CONFIDENCE = 0.35

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function createCvWorker(): Worker {
  return new Worker(new URL('./workers/cv.worker.ts', import.meta.url), { type: 'module' })
}

async function detectCornersFromBlob(blob: Blob): Promise<DetectedDocument | null> {
  const bitmap = await createBitmapFromBlob(blob)
  const worker = createCvWorker()
  const isMobile = navigator.maxTouchPoints > 0 || window.matchMedia('(max-width: 767px)').matches
  const maxDimension = isMobile ? 480 : 720
  return await new Promise((resolve, reject) => {
    let settled = false
    const timeout = window.setTimeout(() => fail(new Error('La detección de bordes tardó demasiado.')), 20000)
    const finish = () => {
      settled = true
      window.clearTimeout(timeout)
      worker.terminate()
    }
    const fail = (error: Error) => {
      if (settled) return
      finish()
      reject(error)
    }

    worker.onmessage = (event: MessageEvent<CvWorkerResponse>) => {
      if (settled) return
      if (!event.data.ok) {
        fail(new Error(event.data.error ?? 'No se pudieron detectar los bordes.'))
        return
      }
      finish()
      resolve(event.data.detection ?? null)
    }
    worker.onerror = () => fail(new Error('No se pudo iniciar el detector de esquinas.'))
    try {
      worker.postMessage({ type: 'detect', bitmap, maxDimension }, [bitmap])
    } catch (error) {
      fail(error instanceof Error ? error : new Error('No se pudo enviar la imagen al detector.'))
    }
  })
}

async function correctPerspectiveBlob(blob: Blob, corners: DetectedCorner[]): Promise<Blob> {
  const bitmap = await createBitmapFromBlob(blob)
  const worker = createCvWorker()
  const isMobile = navigator.maxTouchPoints > 0 || window.matchMedia('(max-width: 767px)').matches
  const maxDimension = isMobile ? 1600 : 2400
  return await new Promise((resolve, reject) => {
    let settled = false
    const timeout = window.setTimeout(() => fail(new Error('La corrección de perspectiva tardó demasiado.')), 20000)
    const finish = () => {
      settled = true
      window.clearTimeout(timeout)
      worker.terminate()
    }
    const fail = (error: Error) => {
      if (settled) return
      finish()
      reject(error)
    }

    worker.onmessage = (event: MessageEvent<CvWorkerResponse>) => {
      if (settled) return
      if (!event.data.ok || !event.data.blob) {
        fail(new Error(event.data.error ?? 'No se pudo corregir la perspectiva.'))
        return
      }
      finish()
      resolve(event.data.blob)
    }
    worker.onerror = () => fail(new Error('No se pudo iniciar la corrección de perspectiva.'))
    try {
      worker.postMessage({ type: 'warp', bitmap, corners, maxDimension }, [bitmap])
    } catch (error) {
      fail(error instanceof Error ? error : new Error('No se pudo enviar la imagen para corregir.'))
    }
  })
}

async function enhanceImageWithoutPerspective(blob: Blob): Promise<Blob> {
  const bitmap = await createBitmapFromBlob(blob)
  const worker = new Worker(new URL('./workers/image.worker.ts', import.meta.url), { type: 'module' })
  return await new Promise((resolve, reject) => {
    let settled = false
    const timeout = window.setTimeout(() => fail(new Error('La mejora automática tardó demasiado.')), 20000)
    const finish = () => {
      settled = true
      window.clearTimeout(timeout)
      worker.terminate()
    }
    const fail = (error: Error) => {
      if (settled) return
      finish()
      reject(error)
    }

    worker.onmessage = (event: MessageEvent<CvWorkerResponse>) => {
      if (settled) return
      if (!event.data.ok || !event.data.blob) {
        fail(new Error(event.data.error ?? 'No se pudo mejorar la imagen.'))
        return
      }
      finish()
      resolve(event.data.blob)
    }
    worker.onerror = () => fail(new Error('No se pudo iniciar la mejora automática.'))
    try {
      worker.postMessage({ type: 'filter', bitmap, filter: 'Auto' }, [bitmap])
    } catch (error) {
      fail(error instanceof Error ? error : new Error('No se pudo enviar la imagen para mejorar.'))
    }
  })
}

async function improveImageAutomatically(blob: Blob): Promise<{
  blob: Blob
  corrected: boolean
  note?: string
}> {
  let detection: DetectedDocument | null
  try {
    detection = await detectCornersFromBlob(blob)
  } catch (error) {
    return {
      blob: await enhanceImageWithoutPerspective(blob),
      corrected: false,
      note: error instanceof Error ? error.message : 'Falló la detección de bordes.',
    }
  }

  if (!detection || detection.confidence < MIN_AUTO_CORRECTION_CONFIDENCE) {
    return { blob: await enhanceImageWithoutPerspective(blob), corrected: false }
  }

  try {
    return {
      blob: await correctPerspectiveBlob(blob, detection.corners),
      corrected: true,
    }
  } catch (error) {
    return {
      blob: await enhanceImageWithoutPerspective(blob),
      corrected: false,
      note: error instanceof Error ? error.message : 'Falló la corrección de perspectiva.',
    }
  }
}

function downloadBlobDirectly(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
}

async function saveBlob(blob: Blob, filename: string) {
  if ('showSaveFilePicker' in window) {
    try {
      const handle = await (window as unknown as {
        showSaveFilePicker: (options: {
          suggestedName: string
          types: Array<{ description: string; accept: Record<string, string[]> }>
          startIn: string
        }) => Promise<{ createWritable: () => Promise<{
          write: (data: Blob) => Promise<void>
          close: () => Promise<void>
        }> }>
      }).showSaveFilePicker({
        suggestedName: filename,
        types: [{ description: 'Documento', accept: { [blob.type]: [`.${filename.split('.').pop()}`] } }],
        startIn: 'desktop',
      })
      const writable = await handle.createWritable()
      await writable.write(blob)
      await writable.close()
      return
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
    }
  }

  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
}

async function rotateBlob(blob: Blob, degrees: 90 | 270 | 180): Promise<Blob> {
  const bitmap = await createBitmapFromBlob(blob)
  const canvas = document.createElement('canvas')
  canvas.width = degrees === 180 ? bitmap.width : bitmap.height
  canvas.height = degrees === 180 ? bitmap.height : bitmap.width
  const context = canvas.getContext('2d')
  if (!context) throw new Error('No se pudo preparar la rotación')
  context.translate(canvas.width / 2, canvas.height / 2)
  context.rotate(degrees === 90 ? Math.PI / 2 : degrees === 270 ? -Math.PI / 2 : Math.PI)
  context.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2)
  bitmap.close()
  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((value) => value ? resolve(value) : reject(new Error('No se pudo girar')), 'image/jpeg', 0.92),
  )
}

async function createBitmapFromBlob(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob)
  } catch (error) {
    if (blob.type !== 'image/svg+xml') throw error
    const url = URL.createObjectURL(blob)
    const image = new Image()
    try {
      image.src = url
      await image.decode()
      return await createImageBitmap(image)
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}

function App() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const documentRef = useRef<HTMLInputElement>(null)
  const pdfToolRef = useRef<HTMLInputElement>(null)
  const imagePreviewRef = useRef<HTMLImageElement>(null)
  const [section, setSection] = useState<Section>('inicio')
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [pages, setPages] = useState<PageItem[]>([])
  const [documents, setDocuments] = useState<ScanDocument[]>([])
  const [search, setSearch] = useState('')
  const [language, setLanguage] = useState('spa')
  const [filter, setFilter] = useState<FilterName>('Auto')
  const [message, setMessage] = useState('')
  const [isImprovingCapture, setIsImprovingCapture] = useState(false)
  const [ocrStatus, setOcrStatus] = useState('')
  const [isDragOver, setIsDragOver] = useState(false)
  const [filename, setFilename] = useState(`documento-${new Date().toISOString().slice(0, 10)}.pdf`)
  const [exportFormat, setExportFormat] = useState<'PDF' | 'DOCX'>('PDF')
  const [pdfSize, setPdfSize] = useState<'A4' | 'Oficio'>('A4')
  const [showIntro, setShowIntro] = useState(() => localStorage.getItem('ada-scan-intro') !== 'seen')
  const [pdfTool, setPdfTool] = useState('Unir')
  const [pdfFiles, setPdfFiles] = useState<File[]>([])
  const [pageRange, setPageRange] = useState('')
  const [pdfRotation, setPdfRotation] = useState<90 | 270 | 180>(90)
  const [activePageIndex, setActivePageIndex] = useState(0)
  const [brightness, setBrightness] = useState(0)
  const [contrast, setContrast] = useState(0)
  const [saturation, setSaturation] = useState(1)
  const [sharpness, setSharpness] = useState(0)
  const [cropLeft, setCropLeft] = useState(0)
  const [cropTop, setCropTop] = useState(0)
  const [cropRight, setCropRight] = useState(100)
  const [cropBottom, setCropBottom] = useState(100)
  const [detectedCorners, setDetectedCorners] = useState<DetectedCorner[] | null>(null)
  const cropDragRef = useRef<{ handle: string; rect: DOMRect } | null>(null)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('ada-scan-theme')
    if (saved === 'light' || saved === 'dark') return saved
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  })

  useEffect(() => {
    void db.documentos.toArray().then(setDocuments)
    return () => stream?.getTracks().forEach((track) => track.stop())
  }, [])

  useEffect(() => {
    if (!stream || section !== 'escanear') return
    const video = videoRef.current
    if (!video) return

    video.srcObject = stream
    const playPromise = video.play()
    if (playPromise) void playPromise.catch(() => undefined)

    return () => {
      if (video.srcObject === stream) video.srcObject = null
    }
  }, [stream, section])

  useEffect(() => {
    localStorage.setItem('ada-scan-theme', theme)
    document.documentElement.style.colorScheme = theme
  }, [theme])

  useEffect(() => {
    setCropLeft(0)
    setCropTop(0)
    setCropRight(100)
    setCropBottom(100)
    setDetectedCorners(null)
  }, [activePageIndex])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void db.paginas.where('ocrStatus').equals('pending').toArray().then(async (pending) => {
        if (!pending.length) return
        try {
          const { createWorker } = await import('tesseract.js')
          const worker = await createWorker(language, 1, {
            langPath: `${import.meta.env.BASE_URL}tessdata`,
            workerPath: `${import.meta.env.BASE_URL}tesseract/worker.min.js`,
            corePath: `${import.meta.env.BASE_URL}tesseract`,
            workerBlobURL: false,
            gzip: false,
            errorHandler: (error: unknown) => {
              setOcrStatus(error instanceof Error ? `Error OCR: ${error.message}` : 'Error OCR')
            },
          })
          for (const page of pending) {
            const url = URL.createObjectURL(page.blob)
            const result = await worker.recognize(url, {}, { pdf: true })
            URL.revokeObjectURL(url)
            await db.paginas.update(page.id!, {
              ocrText: result.data.text,
              ocrStatus: 'done',
              searchablePdf: result.data.pdf
                ? new Blob([new Uint8Array(result.data.pdf).slice().buffer], { type: 'application/pdf' })
                : undefined,
            })
          }
          await worker.terminate()
          setOcrStatus('OCR diferido completado.')
        } catch (error) {
          setOcrStatus(error instanceof Error ? error.message : 'No pude completar el OCR diferido.')
        }
      })
    }, 1500)
    return () => window.clearTimeout(timer)
  }, [language])

  function startIntro() {
    localStorage.setItem('ada-scan-intro', 'seen')
    setShowIntro(false)
  }

  async function startCamera() {
    setSection('escanear')
    try {
      setMessage('Solicitando permiso para usar la cámara.')
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } },
        audio: false,
      })
      setStream(media)
      setMessage('Cámara activa.')
    } catch (error) {
      setSection('escanear')
      setMessage(error instanceof Error
        ? 'Necesito permiso para usar la cámara. También podés subir una imagen.'
        : 'Necesito permiso para usar la cámara. También podés subir una imagen.')
    }
  }

  function stopCamera() {
    stream?.getTracks().forEach((track) => track.stop())
    if (videoRef.current) videoRef.current.srcObject = null
    setStream(null)
  }

  async function capturePhoto() {
    const video = videoRef.current
    if (!video || isImprovingCapture) return
    setMessage('')
    setIsImprovingCapture(true)
    try {
      if (video.readyState < 2) {
        await new Promise<void>((resolve, reject) => {
          const timeout = window.setTimeout(() => {
            cleanup()
            reject(new Error('La cámara no entregó un fotograma a tiempo.'))
          }, 10000)
          const cleanup = () => {
            window.clearTimeout(timeout)
            video.removeEventListener('loadeddata', handleReady)
            video.removeEventListener('error', handleError)
          }
          const handleReady = () => {
            cleanup()
            resolve()
          }
          const handleError = () => {
            cleanup()
            reject(new Error('No se pudo leer el fotograma de la cámara.'))
          }
          video.addEventListener('loadeddata', handleReady, { once: true })
          video.addEventListener('error', handleError, { once: true })
        })
      }
      if (!video.videoWidth || !video.videoHeight) throw new Error('La cámara no entregó una imagen válida.')
      const canvas = document.createElement('canvas')
      const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight))
      canvas.width = Math.round(video.videoWidth * scale)
      canvas.height = Math.round(video.videoHeight * scale)
      const context = canvas.getContext('2d')
      if (!context) throw new Error('No se pudo preparar la captura.')
      context.drawImage(video, 0, 0, canvas.width, canvas.height)
      const originalBlob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((value) => value ? resolve(value) : reject(new Error('No se pudo capturar')), 'image/jpeg', 0.92),
      )

      try {
        const result = await improveImageAutomatically(originalBlob)
        addBlobs([result.blob])
        setMessage(result.corrected
          ? 'Captura mejorada automáticamente con la perspectiva corregida.'
          : 'No encontré bordes confiables; apliqué mejora automática sin conservar la captura original.')
        if (result.note) setMessage(`Apliqué una mejora automática sin corregir la perspectiva. ${result.note}`)
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'Error desconocido.'
        setMessage(`No pude mejorar la captura y no guardé la original. ${detail}`)
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No pude capturar la imagen.')
    } finally {
      setIsImprovingCapture(false)
    }
  }

  function addBlobs(blobs: Blob[]) {
    const items = blobs.flatMap((blob, index) => blob.type.startsWith('image/') ? [{
      id: crypto.randomUUID(),
      name: `Página ${pages.length + index + 1}`,
      blob,
      url: URL.createObjectURL(blob),
      ocrText: '',
      baseBlob: blob,
    }] : [])
    if (!items.length) return
    setPages((current) => [...current, ...items])
    setActivePageIndex(pages.length + items.length - 1)
    setSection('editar')
  }

  async function addImagesAutomatically(images: Blob[]) {
    if (!images.length) return
    if (isImprovingCapture) {
      setMessage('Esperá a que termine el análisis de la captura actual.')
      return
    }

    setIsImprovingCapture(true)
    setMessage('Analizando contraste y corrigiendo automáticamente las imágenes.')
    const processed: Blob[] = []
    let correctedCount = 0
    let fallbackCount = 0
    let skippedCount = 0
    let firstError = ''
    try {
      for (const original of images) {
        try {
          const result = await improveImageAutomatically(original)
          processed.push(result.blob)
          if (result.corrected) correctedCount += 1
          else fallbackCount += 1
          if (result.note && !firstError) firstError = result.note
        } catch (error) {
          skippedCount += 1
          if (!firstError) firstError = error instanceof Error ? error.message : 'Error desconocido.'
        }
      }

      addBlobs(processed)
      const summary = `Análisis automático finalizado: ${correctedCount} con perspectiva corregida; ${fallbackCount} con mejora automática sin conservar el original; ${skippedCount} omitida${skippedCount === 1 ? '' : 's'} por error.`
      setMessage(firstError ? `${summary} ${firstError}` : summary)
    } finally {
      setIsImprovingCapture(false)
    }
  }

  function onFiles(event: ChangeEvent<HTMLInputElement>) {
    if (!event.target.files) return
    const files = Array.from(event.target.files)
    const validationError = validateImageFiles(files)
    if (validationError) {
      setMessage(validationError)
      event.target.value = ''
      return
    }
    event.target.value = ''
    void addImagesAutomatically(files)
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    if (!Array.from(event.dataTransfer.types).includes('Files')) return
    event.preventDefault()
    setIsDragOver(false)
    const files = Array.from(event.dataTransfer.files)
    const validationError = validateImageFiles(files)
    if (validationError) {
      setMessage(validationError)
      return
    }
    void addImagesAutomatically(files)
  }

  function onDragOver(event: DragEvent<HTMLElement>) {
    if (!Array.from(event.dataTransfer.types).includes('Files')) return
    event.preventDefault()
    setIsDragOver(true)
  }

  function onDragLeave(event: DragEvent<HTMLElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
    setIsDragOver(false)
  }

  function removePage(id: string) {
    const removedIndex = pages.findIndex((page) => page.id === id)
    setPages((current) => current.filter((page) => page.id !== id))
    if (removedIndex >= 0) {
      setActivePageIndex((current) => {
        if (current < removedIndex) return current
        return Math.max(0, current - 1)
      })
    }
  }

  function duplicatePage(id: string) {
    setPages((current) => {
      const index = current.findIndex((item) => item.id === id)
      if (index < 0) return current
      const page = current[index]
      const copy = { ...page, id: crypto.randomUUID(), url: URL.createObjectURL(page.blob) }
      const next = [...current]
      next.splice(index + 1, 0, copy)
      return next
    })
  }

  function reorderPage(fromIndex: number, toIndex: number) {
    setPages((current) => {
      if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0
        || fromIndex >= current.length || toIndex >= current.length) return current
      const next = [...current]
      const [moved] = next.splice(fromIndex, 1)
      next.splice(toIndex, 0, moved)
      return next
    })
    setActivePageIndex((current) => {
      if (current === fromIndex) return toIndex
      if (fromIndex < current && current <= toIndex) return current - 1
      if (toIndex <= current && current < fromIndex) return current + 1
      return current
    })
  }

  function beginCropDrag(handle: string, event: ReactPointerEvent<SVGCircleElement>) {
    event.preventDefault()
    const svg = event.currentTarget.ownerSVGElement
    if (!svg) return
    svg.setPointerCapture(event.pointerId)
    cropDragRef.current = { handle, rect: svg.getBoundingClientRect() }
  }

  function updateCropDrag(event: ReactPointerEvent<SVGSVGElement>) {
    const drag = cropDragRef.current
    if (!drag) return
    const x = clamp((event.clientX - drag.rect.left) / drag.rect.width * 100, 0, 100)
    const y = clamp((event.clientY - drag.rect.top) / drag.rect.height * 100, 0, 100)
    const minSize = 5
    if (drag.handle.includes('w')) setCropLeft(Math.min(x, cropRight - minSize))
    if (drag.handle.includes('e')) setCropRight(Math.max(x, cropLeft + minSize))
    if (drag.handle.includes('n')) setCropTop(Math.min(y, cropBottom - minSize))
    if (drag.handle.includes('s')) setCropBottom(Math.max(y, cropTop + minSize))
  }

  function endCropDrag() {
    cropDragRef.current = null
  }

  async function applyFilter() {
    if (!pages.length) return
    setMessage(`Aplicando filtro ${filter.toLowerCase()}.`)
    const updated = await Promise.all(pages.map(async (page) => {
      const bitmap = await createBitmapFromBlob(page.blob)
      const worker = new Worker(new URL('./workers/image.worker.ts', import.meta.url), { type: 'module' })
      const blob = await new Promise<Blob>((resolve, reject) => {
        worker.onmessage = (event: MessageEvent<{ ok: boolean; blob?: Blob; error?: string }>) => {
          worker.terminate()
          if (event.data.ok && event.data.blob) resolve(event.data.blob)
          else reject(new Error(event.data.error ?? 'No se pudo aplicar el filtro'))
        }
        worker.postMessage({ type: 'filter', bitmap, filter }, [bitmap])
      })
      return { ...page, blob, url: URL.createObjectURL(blob), ocrText: '' }
    }))
    setPages(updated)
    setMessage('Filtro aplicado.')
  }

  async function applyAdjustments() {
    if (!pages.length) return
    setMessage('Aplicando ajustes.')
    const updated = await Promise.all(pages.map(async (page) => {
      const bitmap = await createBitmapFromBlob(page.blob)
      const worker = new Worker(new URL('./workers/image.worker.ts', import.meta.url), { type: 'module' })
      const blob = await new Promise<Blob>((resolve, reject) => {
        worker.onmessage = (event: MessageEvent<{ ok: boolean; blob?: Blob; error?: string }>) => {
          worker.terminate()
          if (event.data.ok && event.data.blob) resolve(event.data.blob)
          else reject(new Error(event.data.error ?? 'No se pudo ajustar'))
        }
        worker.postMessage({
          type: 'adjust',
          bitmap,
          brightness,
          contrast,
          saturation,
          sharpness,
        }, [bitmap])
      })
      return { ...page, blob, url: URL.createObjectURL(blob), ocrText: '' }
    }))
    setPages(updated)
    setMessage('Ajustes aplicados.')
  }

  function resetImageChanges() {
    setPages((current) => current.map((page) => ({
      ...page,
      blob: page.baseBlob,
      url: URL.createObjectURL(page.baseBlob),
      ocrText: '',
    })))
    setFilter('Auto')
    setBrightness(0)
    setContrast(0)
    setSaturation(1)
    setSharpness(0)
    setCropLeft(0)
    setCropTop(0)
    setCropRight(100)
    setCropBottom(100)
    setDetectedCorners(null)
    setMessage('Filtros y ajustes restablecidos.')
  }

  async function applyCrop() {
    if (!pages.length) return
    const page = pages[activePageIndex]
    if (!page) return
    const updated = await Promise.all(pages.map(async (item) => {
      if (item.id !== page.id) return item
      const bitmap = await createBitmapFromBlob(page.blob)
      const left = clamp(cropLeft, 0, 95)
      const top = clamp(cropTop, 0, 95)
      const right = clamp(cropRight, left + 5, 100)
      const bottom = clamp(cropBottom, top + 5, 100)
      const sx = Math.round(bitmap.width * left / 100)
      const sy = Math.round(bitmap.height * top / 100)
      const sw = Math.max(1, Math.round(bitmap.width * (right - left) / 100))
      const sh = Math.max(1, Math.round(bitmap.height * (bottom - top) / 100))
      if (sw >= bitmap.width && sh >= bitmap.height) {
        bitmap.close()
        return page
      }
      const canvas = document.createElement('canvas')
      canvas.width = sw
      canvas.height = sh
      const context = canvas.getContext('2d')
      if (!context) throw new Error('No se pudo preparar el recorte')
      context.drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh)
      bitmap.close()
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((value) => value ? resolve(value) : reject(new Error('No se pudo recortar')), 'image/jpeg', 0.92),
      )
      return { ...page, blob, url: URL.createObjectURL(blob), ocrText: '' }
    }))
    setPages(updated)
    setCropLeft(0)
    setCropTop(0)
    setCropRight(100)
    setCropBottom(100)
    setMessage('Página recortada.')
  }

  async function detectDocumentBounds() {
    const page = pages[activePageIndex]
    if (!page) return
    setDetectedCorners(null)
    setMessage('Detectando cuatro esquinas...')
    try {
      const detection = await detectCornersFromBlob(page.blob)
      if (!detection) {
        setMessage('No encontré cuatro esquinas. Podés ajustar el recorte manual o usar la imagen como está.')
        return
      }
      setDetectedCorners(detection.corners)
      setMessage(`Cuatro esquinas detectadas (${Math.round(detection.confidence * 100)}% de confianza). Revisá el contorno y aplicá la perspectiva.`)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No pude detectar los bordes.')
    }
  }

  async function applyPerspective() {
    const page = pages[activePageIndex]
    if (!page || !detectedCorners) return
    await applyDetectedPerspective(detectedCorners)
  }

  async function applyDetectedPerspective(corners: DetectedCorner[]) {
    const page = pages[activePageIndex]
    if (!page) return
    setMessage('Corrigiendo perspectiva.')
    try {
      const blob = await correctPerspectiveBlob(page.blob, corners)
      setPages((current) => current.map((item, index) =>
        index === activePageIndex ? { ...item, blob, url: URL.createObjectURL(blob), ocrText: '' } : item,
      ))
      setDetectedCorners(null)
      setMessage('Perspectiva corregida.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No pude corregir la perspectiva.')
    }
  }

  function usePageAsIs() {
    setCropLeft(0)
    setCropTop(0)
    setCropRight(100)
    setCropBottom(100)
    setDetectedCorners(null)
    setMessage('Se usará la página como está.')
  }

  async function rotateSelected(degrees: 90 | 270 | 180) {
    if (!pages.length) return
    const index = activePageIndex
    const page = pages[index]
    const blob = await rotateBlob(page.blob, degrees)
    setPages((current) => current.map((item, itemIndex) =>
      itemIndex === index ? { ...item, blob, url: URL.createObjectURL(blob), ocrText: '' } : item,
    ))
  }

  async function runOcr() {
    if (!pages.length) {
      setOcrStatus('Agregá al menos una página para reconocer.')
      return
    }
    setOcrStatus(`Preparando OCR en ${language === 'spa' ? 'español' : language === 'eng' ? 'inglés' : 'portugués'}...`)
    try {
      for (const page of pages) {
        if (!page.blob.type.startsWith('image/')) {
          throw new Error('La página no contiene una imagen válida.')
        }
      }
      const { createWorker } = await import('tesseract.js')
      let worker
      try {
        worker = await createWorker(language, 1, {
          langPath: `${import.meta.env.BASE_URL}tessdata`,
          workerPath: `${import.meta.env.BASE_URL}tesseract/worker.min.js`,
          corePath: `${import.meta.env.BASE_URL}tesseract`,
          workerBlobURL: false,
          gzip: false,
          errorHandler: (error: unknown) => {
            setOcrStatus(error instanceof Error ? `Error OCR: ${error.message}` : 'Error OCR')
          },
          logger: (progress: { status: string; progress: number }) => {
            if (progress.status === 'recognizing text') {
              setOcrStatus(`OCR: ${Math.round(progress.progress * 100)}%`)
            }
          },
        })
      } catch {
        setOcrStatus('Reintentando OCR...')
        worker = await createWorker(language, 1, {
          langPath: `${import.meta.env.BASE_URL}tessdata`,
          workerPath: `${import.meta.env.BASE_URL}tesseract/worker.min.js`,
          corePath: `${import.meta.env.BASE_URL}tesseract`,
          workerBlobURL: false,
          gzip: false,
          logger: (progress: { status: string; progress: number }) => {
            if (progress.status === 'recognizing text') {
              setOcrStatus(`OCR: ${Math.round(progress.progress * 100)}%`)
            }
          },
        })
      }
      for (let index = 0; index < pages.length; index += 1) {
        setOcrStatus(`Procesando página ${index + 1} de ${pages.length}.`)
        const result = await worker.recognize(pages[index].url, {}, { pdf: true })
        setPages((current) => current.map((item, itemIndex) =>
          itemIndex === index ? {
            ...item,
            ocrText: result.data.text,
            searchablePdf: result.data.pdf ? new Uint8Array(result.data.pdf) : undefined,
          } : item,
        ))
      }
      await worker.terminate()
      setOcrStatus('Reconocimiento completado.')
    } catch (error) {
      setOcrStatus(error instanceof Error ? error.message : 'No pude reconocer el texto.')
    }
  }

  async function createPdfBlob(): Promise<Blob | null> {
    if (!pages.length) return null
    setMessage('Generando PDF.')
    const pdfLib = await import('@pdfme/pdf-lib')
    const { PDFDocument } = pdfLib
    const pdf = await PDFDocument.create()
    for (const page of pages) {
      if (page.searchablePdf) {
        const searchable = await PDFDocument.load(page.searchablePdf)
        const [copied] = await pdf.copyPages(searchable, [0])
        pdf.addPage(copied)
        continue
      }
      const bytes = await page.blob.arrayBuffer()
      const image = page.blob.type === 'image/png'
        ? await pdf.embedPng(bytes)
        : await pdf.embedJpg(bytes)
      const size = image.scale(1)
      const pageSize = pdfSize === 'A4'
        ? [595.28, 841.89]
        : [612, 1008]
      const imageScale = Math.min(
        (pageSize[0] - 36) / size.width,
        (pageSize[1] - 36) / size.height,
      )
      const width = size.width * imageScale
      const height = size.height * imageScale
      const pdfPage = pdf.addPage([pageSize[0], pageSize[1]])
      pdfPage.drawImage(image, {
        x: (pageSize[0] - width) / 2,
        y: (pageSize[1] - height) / 2,
        width,
        height,
      })
      if (page.ocrText) {
        const pdfLib = await import('@pdfme/pdf-lib')
        const font = await pdf.embedFont(pdfLib.StandardFonts.Helvetica)
        const lines = page.ocrText.split('\n')
        let y = size.height - 18
        for (const line of lines) {
          if (!line) continue
          for (let index = 0; index < line.length; index += 100) {
            pdfPage.drawText(line.slice(index, index + 100), {
              x: 18,
              y,
              size: 1,
              font,
              opacity: 0,
            })
            y -= 2
            if (y < 10) break
          }
          if (y < 10) break
        }
      }
    }
    pdf.setTitle(filename.replace(/\.[^.]+$/, '') || 'Documento Ada Scan')
    pdf.setCreationDate(new Date())
    pdf.setModificationDate(new Date())
    const bytes = await pdf.save({ useObjectStreams: false })
    return new Blob([bytes], { type: 'application/pdf' })
  }

  async function exportPdf() {
    const blob = await createPdfBlob()
    if (!blob) return
    await saveBlob(blob, filename.endsWith('.pdf') ? filename : `${filename}.pdf`)
    setMessage('PDF generado.')
  }

  async function exportDocx() {
    if (!pages.length) return
    const { Document, Packer, Paragraph, TextRun, ImageRun } = await import('docx')
    const children = []
    for (let index = 0; index < pages.length; index += 1) {
      const page = pages[index]
      children.push(new Paragraph({
        children: [new TextRun({ text: `Página ${index + 1}`, bold: true, size: 32 })],
      }))
      for (const line of page.ocrText.split('\n').filter(Boolean)) {
        children.push(new Paragraph({
          children: [new TextRun({ text: line, size: 24 })],
        }))
      }
      const bytes = new Uint8Array(await page.blob.arrayBuffer())
      children.push(new Paragraph({
        children: [new ImageRun({
          data: bytes,
          type: page.blob.type === 'image/png' ? 'png' : 'jpg',
          transformation: { width: 320, height: 440 },
        })],
      }))
    }
    const document = new Document({ sections: [{ children }] })
    const blob = await Packer.toBlob(document)
    downloadBlobDirectly(blob, `${filename.replace(/\.[^.]+$/, '') || 'documento'}.docx`)
    setMessage('DOCX generado.')
  }

  async function shareExport() {
    const blob = await createPdfBlob()
    if (!blob) return
    const file = new File([blob], filename.endsWith('.pdf') ? filename : `${filename}.pdf`, { type: 'application/pdf' })
    if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
      try {
        await navigator.share({ files: [file], title: 'Ada Scan', text: 'Documento exportado desde Ada Scan.' })
        setMessage('Archivo compartido.')
        return
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
    }
    await saveBlob(blob, file.name)
    setMessage('El archivo se descargó. En este navegador podés compartirlo desde Descargas.')
  }

  async function saveDocument() {
    if (!pages.length) return
    const now = Date.now()
    const documentId = await db.documentos.add({
      name: filename.replace(/\.[^.]+$/, '') || `Documento ${new Date().toLocaleDateString('es')}`,
      createdAt: now,
      updatedAt: now,
      folder: 'General',
      tags: [],
      ocrText: pages.map((page) => page.ocrText).join('\n'),
      thumbnail: pages[0].blob,
    })
    await db.paginas.bulkAdd(pages.map((page, position) => ({
      documentId,
      position,
      blob: page.blob,
      ocrText: page.ocrText,
      ocrStatus: page.ocrText ? 'done' : 'pending',
      searchablePdf: page.searchablePdf
        ? new Blob([page.searchablePdf.slice().buffer], { type: 'application/pdf' })
        : undefined,
    })))
    setDocuments(await db.documentos.toArray())
    setMessage('Documento guardado en la biblioteca local.')
  }

  async function importDocument(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    const validationError = validateDocumentFile(file)
    if (validationError) {
      setMessage(validationError)
      event.target.value = ''
      return
    }
    const extension = file.name.split('.').pop()?.toLowerCase()
    setMessage(`Importando ${file.name}.`)
    try {
      let extractedText = ''
      const ocrPages: Array<{ blob: Blob; text: string; searchablePdf: Blob }> = []
      if (extension === 'pdf') {
        const pdfjs = await import('pdfjs-dist')
        const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise
        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
          const page = await pdf.getPage(pageNumber)
          const content = await page.getTextContent()
          extractedText += content.items.map((item) => 'str' in item ? item.str : '').join(' ') + '\n'
        }
        if (extractedText.trim().length < 50 && window.confirm('Este PDF parece escaneado. ¿Querés reconocer su texto?')) {
          const { createWorker } = await import('tesseract.js')
          const worker = await createWorker(language, 1, {
            langPath: `${import.meta.env.BASE_URL}tessdata`,
            gzip: false,
          })
          extractedText = ''
          for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
            setMessage(`Procesando página ${pageNumber} de ${pdf.numPages}.`)
            const page = await pdf.getPage(pageNumber)
            const viewport = page.getViewport({ scale: 1.5 })
            const canvas = document.createElement('canvas')
            canvas.width = viewport.width
            canvas.height = viewport.height
            const context = canvas.getContext('2d')
            if (!context) throw new Error('No se pudo preparar el renderizado')
            await page.render({ canvas, canvasContext: context, viewport }).promise
            const result = await worker.recognize(canvas, {}, { pdf: true })
            extractedText += `Página ${pageNumber}\n${result.data.text}\n\n`
            const pageBlob = await new Promise<Blob>((resolve, reject) =>
              canvas.toBlob((value) => value ? resolve(value) : reject(new Error('No se pudo guardar la página')), 'image/jpeg', 0.92),
            )
            ocrPages.push({
              blob: pageBlob,
              text: result.data.text,
              searchablePdf: result.data.pdf
                ? new Blob([new Uint8Array(result.data.pdf).slice().buffer], { type: 'application/pdf' })
                : new Blob(),
            })
          }
          await worker.terminate()
        } else if (extractedText.trim().length < 50) {
          setMessage('Este PDF parece escaneado. ¿Querés reconocer su texto?')
        }
      } else if (extension === 'docx') {
        const mammoth = await import('mammoth')
        extractedText = (await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value
      } else if (extension === 'xlsx' || extension === 'xls') {
        const XLSX = await import('xlsx')
        const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' })
        extractedText = workbook.SheetNames.map((sheetName) => XLSX.utils.sheet_to_csv(workbook.Sheets[sheetName])).join('\n\n')
      } else {
        throw new Error('Formato no admitido')
      }
      const now = Date.now()
      const documentId = await db.documentos.add({
        name: file.name,
        createdAt: now,
        updatedAt: now,
        folder: 'Importados',
        tags: [extension ?? 'archivo'],
        ocrText: extractedText,
      })
      await db.archivos.add({
        documentId,
        name: file.name,
        type: file.type || `application/${extension}`,
        blob: file,
      })
      if (ocrPages.length) {
        await db.paginas.bulkAdd(ocrPages.map((page, position) => ({
          documentId,
          position,
          blob: page.blob,
          ocrText: page.text,
          ocrStatus: 'done',
          searchablePdf: page.searchablePdf.size ? page.searchablePdf : undefined,
        })))
      }
      setDocuments(await db.documentos.toArray())
      setSection('documentos')
    } catch (error) {
      setMessage(error instanceof Error ? `No pude importar: ${error.message}` : 'No pude importar el archivo.')
    }
  }

  async function renameDocument(document: ScanDocument) {
    const name = window.prompt('Nuevo nombre', document.name)
    if (!name?.trim()) return
    await db.documentos.update(document.id!, { name: name.trim(), updatedAt: Date.now() })
    setDocuments(await db.documentos.toArray())
  }

  async function deleteDocument(document: ScanDocument) {
    if (!window.confirm('¿Eliminar este documento? No se puede deshacer.')) return
    await db.transaction('rw', db.documentos, db.paginas, db.archivos, async () => {
      await db.documentos.delete(document.id!)
      await db.paginas.where('documentId').equals(document.id!).delete()
      await db.archivos.where('documentId').equals(document.id!).delete()
    })
    setDocuments(await db.documentos.toArray())
  }

  async function openDocument(document: ScanDocument) {
    const storedPages = await db.paginas.where('documentId').equals(document.id!).sortBy('position')
    const loadedPages = await Promise.all(storedPages.map(async (page) => ({
      id: crypto.randomUUID(),
      name: `Página ${page.position + 1}`,
      blob: page.blob,
      url: URL.createObjectURL(page.blob),
      ocrText: page.ocrText,
      baseBlob: page.blob,
      searchablePdf: page.searchablePdf
        ? new Uint8Array(await page.searchablePdf.arrayBuffer())
        : undefined,
    })))
    setPages(loadedPages)
    setActivePageIndex(0)
    setFilename(document.name)
    setSection('editar')
  }

  async function exportSelectedFormat() {
    if (exportFormat === 'DOCX') await exportDocx()
    else await exportPdf()
  }

  async function applyPdfTool() {
    if (pdfTool === 'Unir' && pdfFiles.length < 2) {
      setMessage('Seleccioná al menos 2 PDFs para unir.')
      return
    }
    if (pdfTool !== 'Unir' && pdfFiles.length !== 1) {
      setMessage('Seleccioná un PDF para esta operación.')
      return
    }
    if (pdfFiles.reduce((count, file) => count + file.size, 0) > 100 * 1024 * 1024) {
      setMessage('El archivo supera el límite seguro de procesamiento.')
      return
    }

    try {
      const { PDFDocument, degrees } = await import('@pdfme/pdf-lib')
      if (pdfTool === 'Unir') {
        const merged = await PDFDocument.create()
        let totalPages = 0
        for (const file of pdfFiles) {
          const source = await PDFDocument.load(await file.arrayBuffer())
          if (source.getPageCount() + totalPages > 50) {
            setMessage('Podés unir hasta 50 páginas por vez.')
            return
          }
          const copied = await merged.copyPages(source, source.getPageIndices())
          copied.forEach((page) => merged.addPage(page))
          totalPages += source.getPageCount()
        }
        await saveBlob(new Blob([await merged.save()], { type: 'application/pdf' }), 'documento-unido.pdf')
        setMessage('PDF unido.')
        return
      }

      const source = await PDFDocument.load(await pdfFiles[0].arrayBuffer())
      if (source.getPageCount() > 50) {
        setMessage('Esta operación admite hasta 50 páginas por vez.')
        return
      }
      const indices = parsePageRange(pageRange, source.getPageCount())
      if (pdfTool === 'Rotar') {
        const result = await PDFDocument.create()
        const copied = await result.copyPages(source, source.getPageIndices())
        copied.forEach((page, index) => {
          if (indices.length === 0 || indices.includes(index)) {
            page.setRotation(degrees(pdfRotation))
          }
          result.addPage(page)
        })
        await saveBlob(new Blob([await result.save()], { type: 'application/pdf' }), 'documento-rotado.pdf')
        setMessage('Páginas rotadas.')
      } else if (pdfTool === 'Dividir') {
        if (!indices.length) {
          setMessage('Indicá un rango de páginas, por ejemplo 1-5.')
          return
        }
        const ranges = pageRange.split(',').map((range) => range.trim()).filter(Boolean)
        const splitRanges = ranges.length ? ranges : [pageRange]
        let rangeIndex = 0
        for (const range of splitRanges) {
          const rangeIndices = parsePageRange(range, source.getPageCount())
          if (!rangeIndices.length) continue
          const result = await PDFDocument.create()
          const pages = await result.copyPages(source, rangeIndices)
          pages.forEach((page) => result.addPage(page))
          await saveBlob(new Blob([await result.save()], { type: 'application/pdf' }), `pdf-rango-${rangeIndex + 1}.pdf`)
          rangeIndex += 1
        }
        setMessage(`PDF dividido en ${rangeIndex} archivo(s).`)
      } else if (pdfTool === 'Extraer páginas' || pdfTool === 'Eliminar páginas') {
        if (!indices.length) {
          setMessage('Indicá un rango de páginas.')
          return
        }
        const result = await PDFDocument.create()
        const keep = pdfTool === 'Extraer páginas'
          ? indices
          : source.getPageIndices().filter((index) => !indices.includes(index))
        const copied = await result.copyPages(source, keep)
        copied.forEach((page) => result.addPage(page))
        await saveBlob(new Blob([await result.save()], { type: 'application/pdf' }), 'documento-procesado.pdf')
        setMessage(pdfTool === 'Extraer páginas' ? 'Páginas extraídas.' : 'Páginas eliminadas.')
      }
    } catch (error) {
      setMessage(error instanceof Error ? `No pude procesar el PDF: ${error.message}` : 'No pude procesar el PDF.')
    }
  }

  const filteredDocuments = documents.filter((document) => {
    const query = normalizeSearch(search)
    if (!query) return true
    return normalizeSearch(`${document.name} ${document.folder} ${document.tags.join(' ')} ${document.ocrText}`).includes(query)
  })

  if (showIntro) {
    return (
      <main className="ada-intro">
        <div className="ada-intro-card">
          <div className="ada-intro-icon" aria-hidden="true"><ScanLine size={30} /></div>
          <h1 className="mb-4 text-5xl font-bold tracking-tight sm:text-6xl">Ada Scan</h1>
          <p className="mb-3 text-xl font-semibold">Tus documentos se procesan en tu equipo.</p>
          <p className="mx-auto mb-8 max-w-md text-slate-200">
            Soy Ada. Escaneo y ordeno tus documentos de tu oficina. Sin cuenta y sin publicidad.
          </p>
          <button type="button" className="mx-auto mb-5 min-h-14 w-full max-w-xs rounded-xl bg-white px-5 font-semibold text-[#1E2340] shadow-lg transition hover:bg-[#ECE7F6]" onClick={startIntro}>
            Empezar
          </button>
          <p className="mx-auto max-w-sm text-sm leading-relaxed text-slate-300">Lo que compartas o exportes sale de la app: revisalo antes.</p>
        </div>
      </main>
    )
  }

  const navItems: Array<{ id: Section; label: string; icon: typeof Home }> = [
    { id: 'inicio', label: 'Inicio', icon: Home },
    { id: 'documentos', label: 'Documentos', icon: Files },
    { id: 'herramientas', label: 'Herramientas', icon: Archive },
  ]
  const cropHandles = [
    { id: 'nw', x: cropLeft, y: cropTop },
    { id: 'ne', x: cropRight, y: cropTop },
    { id: 'se', x: cropRight, y: cropBottom },
    { id: 'sw', x: cropLeft, y: cropBottom },
  ]

  return (
    <div className={`ada-app ${theme}`}>
      <div className={`ada-shell ${section === 'escanear' ? 'ada-shell-scanner' : ''}`}>
        {isImprovingCapture && (
          <div
            className="fixed inset-0 z-50 grid place-items-center bg-slate-950/60 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="capture-progress-title"
            aria-busy="true"
          >
            <div className="ada-panel flex max-w-sm items-center gap-4 p-5 shadow-xl">
              <span
                className="h-8 w-8 shrink-0 animate-spin rounded-full border-4 border-[#5B3E96] border-t-transparent"
                aria-hidden="true"
              />
              <div>
                <h2 id="capture-progress-title" className="font-bold">Mejorando captura</h2>
                <p className="mt-1 text-sm text-slate-600">Analizando contraste, detectando bordes y corrigiendo perspectiva.</p>
              </div>
            </div>
          </div>
        )}
        {section === 'inicio' && (
          <main className="px-4 py-6">
            <header className="mb-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-[#5B3E96]">Ada Scan</p>
                  <h1 className="text-3xl font-bold">Inicio</h1>
                </div>
                <button
                  type="button"
                  className="ada-theme-button"
                  onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')}
                  aria-label={theme === 'dark' ? 'Activar modo claro' : 'Activar modo oscuro'}
                  title={theme === 'dark' ? 'Modo claro' : 'Modo oscuro'}
                >
                  {theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
                </button>
              </div>
            </header>
            <div className="ada-panel mb-4 p-4">
              <label className="mb-3 block">
                <span className="sr-only">Buscar documentos</span>
                <input className="ada-input" placeholder="Buscá por nombre, etiqueta o texto" value={search} onChange={(event) => setSearch(event.target.value)} />
              </label>
              <button type="button" className="ada-primary mb-2 min-h-12 w-full" onClick={startCamera}>
                <ScanLine className="mr-2 inline" size={18} /> Escanear documento
              </button>
              <button type="button" className="ada-secondary min-h-12 w-full" onClick={() => fileRef.current?.click()}>
                <Upload className="mr-2 inline" size={18} /> Subir archivo
              </button>
              <input ref={fileRef} className="hidden" type="file" accept="image/*" multiple onChange={onFiles} />
            </div>
            <section>
              <h2 className="mb-3 font-bold">Recientes</h2>
              {filteredDocuments.length ? filteredDocuments.slice(0, 2).map((document) => (
                <button key={document.id} type="button" className="ada-panel mb-2 flex w-full items-center gap-3 p-3 text-left" onClick={() => setSection('documentos')}>
                  <div className="grid h-12 w-12 place-items-center rounded-lg bg-[#ECE7F6] text-[#5B3E96]"><Files size={20} /></div>
                  <div>
                    <strong>{document.name}</strong>
                    <p className="text-sm text-slate-600">Documento · {new Date(document.updatedAt).toLocaleDateString('es')}</p>
                  </div>
                </button>
              )) : (
                <p className="ada-panel p-4 text-slate-600">Todavía no hay documentos. Escaneá uno o subí un archivo.</p>
              )}
            </section>
          </main>
        )}

        {section === 'escanear' && (
          <main className="px-4 py-6">
            <div className="mb-4 flex items-center gap-3">
              <button type="button" className="ada-secondary min-h-10 px-3" onClick={() => setSection('inicio')}>Atrás</button>
              <h1 className="text-2xl font-bold">Escanear documento</h1>
            </div>
            <div className="ada-panel overflow-hidden">
              <video ref={videoRef} className="mx-auto h-[62dvh] max-h-[680px] w-full object-contain bg-[#1E2340]" muted playsInline aria-label="Vista previa completa de la cámara" />
              <p className="px-3 pt-2 text-sm text-slate-600">La imagen se analizará automáticamente al capturarla o importarla. Si no se detecta la perspectiva, se aplicará una mejora automática sin guardar una copia original.</p>
              <p className="px-3 pt-2 text-sm text-slate-600">
                Si Android bloquea las capturas de pantalla, abrí el sitio en una pestaña normal del navegador.
                {' '}
                <a
                  className="font-semibold text-[#5B3E96] underline"
                  href="https://ldelreguero.github.io/AdaScan/"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Abrir Ada Scan en el navegador
                </a>
              </p>
              <div className="p-3">
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className="ada-primary min-h-11" onClick={stream ? capturePhoto : startCamera} disabled={isImprovingCapture}>
                    <Camera className="mr-2 inline" size={18} /> {stream ? 'Capturar' : 'Abrir cámara'}
                  </button>
                  <button type="button" className="ada-secondary min-h-11" onClick={() => fileRef.current?.click()} disabled={isImprovingCapture}>
                    <ImagePlus className="mr-2 inline" size={18} /> Desde galería
                  </button>
                </div>
                {stream && <button type="button" className="ada-secondary mt-2 min-h-11 w-full" onClick={stopCamera}>Cerrar cámara</button>}
                <input ref={fileRef} className="hidden" type="file" accept="image/*" multiple disabled={isImprovingCapture} onChange={onFiles} />
              </div>
            </div>
            {message && <p className="ada-status mt-4" role="status">{message}</p>}
          </main>
        )}

        {section === 'editar' && (
          <main
            className="relative px-4 py-6"
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
          >
            {isDragOver && (
              <div className="pointer-events-none absolute inset-3 z-20 grid place-items-center rounded-2xl border-2 border-dashed border-[#5B3E96] bg-[#ECE7F6]/90 p-8 text-center text-lg font-semibold text-[#1E2340]">
                Soltá las imágenes para agregarlas como páginas.
              </div>
            )}
            <div className="mb-4 flex items-center justify-between gap-2">
              <button type="button" className="ada-secondary min-h-10 px-3" onClick={() => setSection('escanear')}>Atrás</button>
              <h1 className="text-xl font-bold sm:text-2xl">Editar página</h1>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  className="ada-secondary grid h-10 w-10 place-items-center"
                  aria-label="Página anterior"
                  onClick={() => setActivePageIndex((index) => Math.max(0, index - 1))}
                  disabled={activePageIndex <= 0}
                >
                  <ChevronLeft size={20} aria-hidden="true" />
                </button>
                <span className="min-w-[4.5rem] text-center text-xs text-slate-600 sm:text-sm" aria-live="polite">
                  {pages.length ? `Página ${activePageIndex + 1} de ${pages.length}` : 'Sin páginas'}
                </span>
                <button
                  type="button"
                  className="ada-secondary grid h-10 w-10 place-items-center"
                  aria-label="Página siguiente"
                  onClick={() => setActivePageIndex((index) => Math.min(pages.length - 1, index + 1))}
                  disabled={activePageIndex >= pages.length - 1}
                >
                  <ChevronRight size={20} aria-hidden="true" />
                </button>
              </div>
            </div>
            {pages[activePageIndex] ? (
              <div className="ada-panel mb-4 p-3 text-center">
                <div className="relative inline-block max-w-full">
                  <img
                    ref={imagePreviewRef}
                    src={pages[activePageIndex].url}
                    alt={`Vista previa de la página ${activePageIndex + 1}`}
                    className="block max-h-[480px] max-w-full rounded-lg object-contain"
                  />
                  <svg
                    className="absolute inset-0 h-full w-full touch-none overflow-visible"
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    aria-label="Controles para ajustar el recorte"
                    onPointerMove={updateCropDrag}
                    onPointerUp={endCropDrag}
                    onPointerCancel={endCropDrag}
                    onLostPointerCapture={endCropDrag}
                  >
                    {detectedCorners && imagePreviewRef.current && (
                      <polygon
                        points={detectedCorners.map((corner) => (
                          `${corner.x / imagePreviewRef.current!.naturalWidth * 100},${corner.y / imagePreviewRef.current!.naturalHeight * 100}`
                        )).join(' ')}
                        fill="rgba(236,231,246,0.12)"
                        stroke="#5B3E96"
                        strokeWidth="0.8"
                        strokeDasharray="2 1"
                      />
                    )}
                    <rect
                      x={cropLeft}
                      y={cropTop}
                      width={cropRight - cropLeft}
                      height={cropBottom - cropTop}
                      fill="rgba(91,62,150,0.08)"
                      stroke="#5B3E96"
                      strokeWidth="0.8"
                      pointerEvents="none"
                    />
                    {cropHandles.map((handle) => (
                      <g key={handle.id}>
                        <circle
                          cx={handle.x}
                          cy={handle.y}
                          r="8"
                          fill="transparent"
                          pointerEvents="all"
                          className="touch-none cursor-move"
                          onPointerDown={(event) => beginCropDrag(handle.id, event)}
                        />
                        <circle
                          cx={handle.x}
                          cy={handle.y}
                          r="2"
                          fill="#5B3E96"
                          stroke="#fff"
                          strokeWidth="0.8"
                          pointerEvents="none"
                          aria-hidden="true"
                        />
                      </g>
                    ))}
                  </svg>
                </div>
              </div>
            ) : (
              <div className="ada-panel mb-4 p-8 text-center">
                <FilePlus2 className="mx-auto mb-2 text-[#5B3E96]" />
                {isDragOver ? 'Soltá las imágenes aquí.' : 'Subí imágenes o arrastralas desde el PC.'}
              </div>
            )}
            <div className="ada-panel mb-4 p-4">
              <h2 className="mb-3 font-bold">Filtro</h2>
              <div className="flex flex-wrap gap-2">
                {(['Auto', 'Blanco y negro', 'Grises', 'Color', 'Sin sombras'] as FilterName[]).map((name) => (
                  <button key={name} type="button" className={`ada-chip ${filter === name ? 'active' : ''}`} onClick={() => setFilter(name)}>{name}</button>
                ))}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button type="button" className="ada-secondary min-h-11" onClick={applyFilter} disabled={!pages.length}>Aplicar</button>
                <button type="button" className="ada-secondary min-h-11" onClick={resetImageChanges} disabled={!pages.length}>Restablecer filtros</button>
                <button type="button" className="ada-secondary min-h-11" onClick={() => rotateSelected(270)} disabled={!pages.length}><RotateCcw className="mr-2 inline" size={17} /> Girar a la izquierda</button>
                <button type="button" className="ada-secondary min-h-11" onClick={() => rotateSelected(90)} disabled={!pages.length}><RotateCw className="mr-2 inline" size={17} /> Girar a la derecha</button>
              </div>
            </div>
            <div className="ada-panel mb-4 p-4">
              <h2 className="mb-3 font-bold">Recorte y ajustes</h2>
              <label className="block text-sm">Brillo <input className="w-full" type="range" min="-100" max="100" value={brightness} onChange={(event) => setBrightness(Number(event.target.value))} /></label>
              <label className="block text-sm">Contraste <input className="w-full" type="range" min="-100" max="100" value={contrast} onChange={(event) => setContrast(Number(event.target.value))} /></label>
              <label className="block text-sm">Saturación <input className="w-full" type="range" min="0" max="2" step="0.1" value={saturation} onChange={(event) => setSaturation(Number(event.target.value))} /></label>
              <label className="block text-sm">Nitidez <input className="w-full" type="range" min="0" max="2" step="0.1" value={sharpness} onChange={(event) => setSharpness(Number(event.target.value))} /></label>
              <button type="button" className="ada-secondary mt-2 min-h-11 w-full" onClick={applyAdjustments} disabled={!pages.length}>Aplicar ajustes</button>
              <p className="mt-3 text-sm text-slate-600">Arrastrá las esquinas de la vista previa para definir el área.</p>
              <button type="button" className="ada-secondary mt-2 min-h-11 w-full" onClick={applyCrop} disabled={!pages.length}>Aplicar recorte</button>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button type="button" className="ada-secondary min-h-11" onClick={detectDocumentBounds}>Detectar bordes</button>
                <button type="button" className="ada-secondary min-h-11" onClick={usePageAsIs}>Usar como está</button>
                {detectedCorners && (
                  <button type="button" className="ada-primary col-span-2 min-h-11" onClick={applyPerspective}>Aplicar corrección de perspectiva</button>
                )}
              </div>
              {message && <p className="ada-status mt-3" role="status">{message}</p>}
            </div>
            {pages.length > 1 && (
              <div className="ada-panel mb-4 p-4">
                <h2 className="mb-3 font-bold">Páginas</h2>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {pages.map((page, index) => (
                    <article
                      key={page.id}
                      draggable
                      className={`rounded-xl border p-2 ${activePageIndex === index ? 'border-[#5B3E96] bg-[#ECE7F6]' : 'border-slate-200'}`}
                      onClick={() => setActivePageIndex(index)}
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = 'move'
                        event.dataTransfer.setData('text/plain', String(index))
                      }}
                      onDragOver={(event) => {
                        if (!Array.from(event.dataTransfer.types).includes('Files')) event.preventDefault()
                      }}
                      onDrop={(event) => {
                        if (Array.from(event.dataTransfer.types).includes('Files')) return
                        event.preventDefault()
                        event.stopPropagation()
                        const fromIndex = Number(event.dataTransfer.getData('text/plain'))
                        if (Number.isInteger(fromIndex)) reorderPage(fromIndex, index)
                      }}
                    >
                      <img src={page.url} alt={`Página ${index + 1}`} className="mb-2 aspect-[3/4] w-full rounded-md object-cover" />
                      <div className="grid grid-cols-2 gap-1">
                        <button type="button" aria-label="Duplicar página" onClick={() => duplicatePage(page.id)}><Copy size={16} /></button>
                        <button type="button" aria-label="Eliminar página" onClick={() => removePage(page.id)}><Trash2 size={16} /></button>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="ada-secondary min-h-12" onClick={() => setSection('escanear')}><ImagePlus className="mr-2 inline" size={18} /> Agregar página</button>
              <button type="button" className="ada-primary min-h-12" onClick={() => setSection('exportar')} disabled={!pages.length}>Continuar</button>
            </div>
          </main>
        )}

        {section === 'exportar' && (
          <main className="px-4 py-6">
            <div className="mb-4 flex items-center gap-3">
              <button type="button" className="ada-secondary min-h-10 px-3" onClick={() => setSection('editar')}>Atrás</button>
              <h1 className="text-2xl font-bold">Exportar documento</h1>
            </div>
            <div className="ada-panel p-4">
              <label className="mb-4 block">
                Nombre del archivo
                <input className="ada-input mt-1" value={filename} onChange={(event) => setFilename(event.target.value)} />
              </label>
              <fieldset className="mb-4">
                <legend className="mb-2 font-bold">Formato</legend>
                <div className="grid grid-cols-2 gap-2">
                  {(['PDF', 'DOCX'] as const).map((format) => (
                    <button
                      key={format}
                      type="button"
                      className={`ada-chip ${exportFormat === format ? 'active' : ''}`}
                      onClick={() => setExportFormat(format)}
                    >
                      {format}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset className="mb-4">
                <legend className="mb-2 font-bold">Tamaño de página</legend>
                <div className="grid grid-cols-2 gap-2">
                  {(['A4', 'Oficio'] as const).map((size) => (
                    <button
                      key={size}
                      type="button"
                      className={`ada-chip ${pdfSize === size ? 'active' : ''}`}
                      onClick={() => setPdfSize(size)}
                    >
                      {size}
                    </button>
                  ))}
                </div>
              </fieldset>
              <label className="mb-4 block">
                <Languages className="mr-2 inline" size={17} /> Idioma del texto
                <select className="ada-input mt-1" value={language} onChange={(event) => setLanguage(event.target.value)}>
                  <option value="spa">Español</option>
                  <option value="eng">Inglés</option>
                  <option value="por">Portugués</option>
                </select>
              </label>
              <button type="button" className="ada-secondary mb-2 min-h-11 w-full" onClick={runOcr} disabled={!pages.length}>Reconocer texto</button>
              {ocrStatus && <p className="ada-status mb-3" role="status">{ocrStatus}</p>}
              <button type="button" className="ada-primary mb-2 min-h-12 w-full" onClick={exportSelectedFormat} disabled={!pages.length}><Download className="mr-2 inline" size={18} /> Guardar</button>
              <button type="button" className="ada-secondary mb-2 min-h-12 w-full" onClick={saveDocument} disabled={!pages.length}><Files className="mr-2 inline" size={18} /> Guardar en biblioteca</button>
              <button type="button" className="ada-secondary min-h-12 w-full" onClick={shareExport} disabled={!pages.length}><Share2 className="mr-2 inline" size={18} /> Compartir</button>
              <p className="mt-3 text-sm text-slate-600">Al compartir, el archivo sale de este equipo.</p>
            </div>
          </main>
        )}

        {section === 'documentos' && (
          <main className="px-4 py-6">
            <h1 className="mb-4 text-2xl font-bold">Documentos</h1>
            <input className="ada-input mb-4" placeholder="Buscá por nombre, etiqueta o texto" value={search} onChange={(event) => setSearch(event.target.value)} />
            <div className="grid grid-cols-2 gap-2 mb-4">
              <button type="button" className="ada-secondary min-h-11" onClick={() => documentRef.current?.click()}><FilePlus2 className="mr-2 inline" size={17} /> Importar documento</button>
            </div>
            <input ref={documentRef} className="hidden" type="file" accept=".pdf,.docx,.xlsx,.xls" onChange={importDocument} />
            {filteredDocuments.length ? filteredDocuments.map((document) => (
              <article key={document.id} className="ada-panel mb-2 p-4">
                <strong>{document.name}</strong>
                <p className="text-sm text-slate-600">{document.folder} · {new Date(document.updatedAt).toLocaleString('es')}</p>
                {document.thumbnail && (
                  <img
                    src={URL.createObjectURL(document.thumbnail)}
                    alt={`Miniatura de ${document.name}`}
                    className="my-3 h-32 w-full rounded-lg object-cover"
                  />
                )}
                {document.tags.length > 0 && <p className="text-sm text-[#5B3E96]">{document.tags.join(' · ')}</p>}
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <button type="button" className="ada-primary min-h-10" onClick={() => openDocument(document)}>Abrir</button>
                  <button type="button" className="ada-secondary min-h-10" onClick={() => renameDocument(document)}>Renombrar</button>
                  <button type="button" className="ada-danger min-h-10" onClick={() => deleteDocument(document)}>Eliminar</button>
                </div>
              </article>
            )) : (
              <p className="ada-panel p-4 text-slate-600">Todavía no hay documentos. Escaneá uno o subí un archivo.</p>
            )}
          </main>
        )}

        {section === 'herramientas' && (
          <main className="px-4 py-6">
            <h1 className="mb-4 text-2xl font-bold">Herramientas PDF</h1>
            <div className="ada-panel mb-4 p-4">
              <div className="grid gap-2 sm:grid-cols-2">
                {['Unir', 'Dividir', 'Extraer páginas', 'Rotar', 'Eliminar páginas'].map((tool) => (
                  <button key={tool} type="button" className={`ada-chip text-left ${pdfTool === tool ? 'active' : ''}`} onClick={() => setPdfTool(tool)}>
                    <Archive className="mr-2 inline" size={17} /> {tool}
                  </button>
                ))}
              </div>
              <button type="button" className="ada-secondary mt-3 min-h-11 w-full" onClick={() => pdfToolRef.current?.click()}>
                <FolderInput className="mr-2 inline" size={17} /> Seleccionar PDF
              </button>
              <input
                ref={pdfToolRef}
                className="hidden"
                type="file"
                accept=".pdf,application/pdf"
                multiple={pdfTool === 'Unir'}
                onChange={(event) => setPdfFiles(event.target.files ? Array.from(event.target.files) : [])}
              />
              {pdfTool !== 'Unir' && (
                <label className="mt-3 block">
                  Rango de páginas
                  <input className="ada-input mt-1" placeholder="Ej.: 1-5, 8" value={pageRange} onChange={(event) => setPageRange(event.target.value)} />
                </label>
              )}
              {pdfTool === 'Rotar' && (
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <button type="button" className={`ada-chip ${pdfRotation === 270 ? 'active' : ''}`} onClick={() => setPdfRotation(270)}>
                    <RotateCcw className="mr-1 inline" size={16} /> Girar a la izquierda
                  </button>
                  <button type="button" className={`ada-chip ${pdfRotation === 90 ? 'active' : ''}`} onClick={() => setPdfRotation(90)}>
                    <RotateCw className="mr-1 inline" size={16} /> Girar a la derecha
                  </button>
                  <button type="button" className={`ada-chip ${pdfRotation === 180 ? 'active' : ''}`} onClick={() => setPdfRotation(180)}>
                    180°
                  </button>
                </div>
              )}
              {pdfFiles.length > 0 && <p className="mt-3 text-sm text-slate-600">{pdfFiles.map((file) => file.name).join(', ')}</p>}
              <button type="button" className="ada-primary mt-3 min-h-12 w-full" onClick={applyPdfTool}>
                Procesar PDF
                </button>
            </div>
            {pdfTool === 'Unir' && <p className="ada-status">Podés unir hasta 50 páginas por vez.</p>}
            {message && <p className="ada-status mt-4">{message}</p>}
          </main>
        )}

      </div>

      <div className="ada-bottom-stack">
        <nav className="ada-nav grid grid-cols-3" aria-label="Navegación principal">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" className={section === id ? 'active' : ''} onClick={() => setSection(id)} aria-label={label}>
              <Icon className="mx-auto mb-1" size={20} />
              {label}
            </button>
          ))}
        </nav>

        <footer className="ada-footer" aria-label="Créditos">
          <span>Lucas del Reguero Martinez</span>
          <a
            href="https://www.linkedin.com/in/lucas-del-reguero-martinez"
            target="_blank"
            rel="noreferrer"
          >
            LinkedIn
          </a>
          <a
            href="https://github.com/ldelreguero/AdaScan"
            target="_blank"
            rel="noreferrer"
          >
            GitHub
          </a>
        </footer>
      </div>
    </div>
  )
}

export default App
