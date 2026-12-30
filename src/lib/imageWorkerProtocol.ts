import type { Corner } from './corners'
import type { QuadrilateralDetection } from './documentDetection'
import type { ImageFilter } from './imageProcessing'

export type ImageTask =
  | { type: 'auto' }
  | { type: 'detect' }
  | { type: 'warp'; corners: Corner[] }
  | { type: 'filter'; filter: ImageFilter }
  | { type: 'adjust'; brightness: number; contrast: number; saturation: number; sharpness: number }

export interface ImageRequest {
  id: number
  source: Blob
  task: ImageTask
}

export interface ImageResult {
  blob?: Blob
  detection?: QuadrilateralDetection | null
  corrected?: boolean
  note?: string
  /** Foto reducida sin modificar, para poder reajustar las esquinas. */
  original?: { blob: Blob; width: number; height: number }
}

export type ImageResponse =
  | { id: number; ok: true; result: ImageResult }
  | { id: number; ok: false; error: string }
