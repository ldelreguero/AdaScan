import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { Corner } from './lib/corners'

export interface CornerSource {
  blob: Blob
  url: string
  width: number
  height: number
  corners: Corner[] | null
}

interface Props {
  source: CornerSource
  hint: string
  busy: boolean
  onApply: (corners: Corner[]) => void
  onKeepOriginal: () => void
  onCancel: () => void
}

const LABELS = ['superior izquierda', 'superior derecha', 'inferior derecha', 'inferior izquierda']

function defaultCorners(width: number, height: number): Corner[] {
  const mx = width * 0.06, my = height * 0.06
  return [{ x: mx, y: my }, { x: width - mx, y: my }, { x: width - mx, y: height - my }, { x: mx, y: height - my }]
}

export default function CornerEditor({ source, hint, busy, onApply, onKeepOriginal, onCancel }: Props) {
  const { width, height } = source
  const clampPoint = (p: Corner): Corner => ({ x: Math.max(0, Math.min(width, p.x)), y: Math.max(0, Math.min(height, p.y)) })
  const [corners, setCorners] = useState<Corner[]>(() => (source.corners ?? defaultCorners(width, height)).map(clampPoint))
  const areaRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ index: number; dx: number; dy: number } | null>(null)

  const toImage = (event: PointerEvent): Corner => {
    const rect = areaRef.current!.getBoundingClientRect()
    return { x: (event.clientX - rect.left) / rect.width * width, y: (event.clientY - rect.top) / rect.height * height }
  }
  const move = (index: number, point: Corner) =>
    setCorners((current) => current.map((corner, i) => i === index ? clampPoint(point) : corner))

  const start = (index: number, event: PointerEvent<HTMLButtonElement>) => {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const point = toImage(event)
    dragRef.current = { index, dx: corners[index].x - point.x, dy: corners[index].y - point.y }
  }
  const drag = (event: PointerEvent<HTMLButtonElement>) => {
    const active = dragRef.current
    if (!active) return
    const point = toImage(event)
    move(active.index, { x: point.x + active.dx, y: point.y + active.dy })
  }
  const end = () => { dragRef.current = null }
  const nudge = (index: number, event: KeyboardEvent<HTMLButtonElement>) => {
    const step = Math.max(width, height) * (event.shiftKey ? 0.05 : 0.01)
    const delta: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    const d = delta[event.key]
    if (!d) return
    event.preventDefault()
    move(index, { x: corners[index].x + d[0], y: corners[index].y + d[1] })
  }

  return (
    <div className="ada-panel mb-4 p-3 text-center">
      <h2 className="font-bold">Ajustar esquinas</h2>
      <p className="mt-1 text-sm" role="status">{hint}</p>
      <div className="p-4">
        <div
          ref={areaRef}
          className="relative mx-auto touch-none select-none"
          style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, calc(60dvh * ${width / height}))` }}
        >
          <img src={source.url} alt="Foto original para ajustar las esquinas" draggable={false} className="block h-full w-full" />
          <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
            <polygon points={corners.map((c) => `${c.x},${c.y}`).join(' ')} fill="rgba(124,92,214,0.2)" stroke="#7c5cd6" strokeWidth="3" vectorEffect="non-scaling-stroke" />
          </svg>
          {corners.map((corner, index) => (
            <button
              key={index}
              type="button"
              aria-label={`Esquina ${LABELS[index]}`}
              className="absolute grid h-11 w-11 -translate-x-1/2 -translate-y-1/2 cursor-move touch-none place-items-center"
              style={{ left: `${corner.x / width * 100}%`, top: `${corner.y / height * 100}%` }}
              onPointerDown={(event) => start(index, event)}
              onPointerMove={drag}
              onPointerUp={end}
              onPointerCancel={end}
              onLostPointerCapture={end}
              onKeyDown={(event) => nudge(index, event)}
            >
              <span className="block h-5 w-5 rounded-full border-[3px] border-white bg-[#7c5cd6] shadow-md" />
            </button>
          ))}
        </div>
      </div>
      <button type="button" className="ada-primary min-h-11 w-full" disabled={busy} onClick={() => onApply(corners)}>
        {busy ? 'Corrigiendo…' : 'Aplicar corrección de perspectiva'}
      </button>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" className="ada-secondary min-h-11" disabled={busy} onClick={onKeepOriginal}>Usar foto completa</button>
        <button type="button" className="ada-secondary min-h-11" disabled={busy} onClick={onCancel}>Cancelar</button>
      </div>
    </div>
  )
}
