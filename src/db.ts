import Dexie, { type EntityTable } from 'dexie'

export interface ScanDocument {
  id?: number
  name: string
  createdAt: number
  updatedAt: number
  folder: string
  tags: string[]
  ocrText: string
  thumbnail?: Blob
}

export interface ScanPage {
  id?: number
  documentId: number
  position: number
  blob: Blob
  ocrText: string
  ocrStatus: 'pending' | 'done' | 'modified'
  searchablePdf?: Blob
}

export interface ScanFile {
  id?: number
  documentId: number
  name: string
  type: string
  blob: Blob
}

export interface AppConfig {
  key: string
  value: unknown
}

export const db = new Dexie('AdaScanDB') as Dexie & {
  documentos: EntityTable<ScanDocument, 'id'>
  paginas: EntityTable<ScanPage, 'id'>
  archivos: EntityTable<ScanFile, 'id'>
  config: EntityTable<AppConfig, 'key'>
}

db.version(1).stores({
  documentos: '++id, name, createdAt, updatedAt, folder, *tags',
  paginas: '++id, documentId, position, ocrStatus',
  archivos: '++id, documentId',
  config: '&key',
})
