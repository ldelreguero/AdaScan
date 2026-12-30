import type { Corner } from './corners'

export interface LiveCornerTracker {
  current: Corner[] | null
  pending: Corner[] | null
  pendingCount: number
  lastStableAt: number
}

const INITIAL_CONFIRMATIONS = 2
const JUMP_CONFIRMATIONS = 3
const MATCH_DISTANCE = 0.055
const PENDING_DISTANCE = 0.045
const SMOOTHING_FACTOR = 0.25
const PENDING_SMOOTHING_FACTOR = 0.45
const STALE_AFTER_MS = 1800

export function createLiveCornerTracker(): LiveCornerTracker {
  return { current: null, pending: null, pendingCount: 0, lastStableAt: 0 }
}

export function mapCornersToObjectContain(
  corners: Corner[],
  frameWidth: number,
  frameHeight: number,
  boxWidth: number,
  boxHeight: number,
): Corner[] | null {
  if (frameWidth <= 0 || frameHeight <= 0 || boxWidth <= 0 || boxHeight <= 0) return null
  const scale = Math.min(boxWidth / frameWidth, boxHeight / frameHeight)
  const displayedWidth = frameWidth * scale
  const displayedHeight = frameHeight * scale
  const offsetX = (boxWidth - displayedWidth) / 2
  const offsetY = (boxHeight - displayedHeight) / 2

  return corners.map((corner) => ({
    x: Math.max(0, Math.min(1, (offsetX + corner.x * scale) / boxWidth)),
    y: Math.max(0, Math.min(1, (offsetY + corner.y * scale) / boxHeight)),
  }))
}

function alignCorners(candidate: Corner[], reference: Corner[]): Corner[] {
  let best = candidate
  let bestDistance = Number.POSITIVE_INFINITY
  for (const direction of [1, -1]) {
    for (let start = 0; start < candidate.length; start += 1) {
      const aligned = candidate.map((_, index) =>
        candidate[(start + direction * index + candidate.length * 2) % candidate.length],
      )
      const distance = meanDistance(aligned, reference)
      if (distance < bestDistance) {
        best = aligned
        bestDistance = distance
      }
    }
  }
  return best
}

function meanDistance(left: Corner[], right: Corner[]): number {
  return left.reduce((sum, corner, index) =>
    sum + Math.hypot(corner.x - right[index].x, corner.y - right[index].y), 0,
  ) / left.length
}

function blendCorners(previous: Corner[], next: Corner[], factor: number): Corner[] {
  return previous.map((corner, index) => ({
    x: corner.x + (next[index].x - corner.x) * factor,
    y: corner.y + (next[index].y - corner.y) * factor,
  }))
}

export function updateLiveCornerTracker(
  tracker: LiveCornerTracker,
  candidate: Corner[] | null,
  timestamp: number,
): Corner[] | null {
  if (!candidate || candidate.length !== 4) {
    tracker.pending = null
    tracker.pendingCount = 0
    if (tracker.current && timestamp - tracker.lastStableAt > STALE_AFTER_MS) {
      tracker.current = null
    }
    return tracker.current
  }

  if (!tracker.current) {
    const aligned = tracker.pending ? alignCorners(candidate, tracker.pending) : candidate
    if (tracker.pending && meanDistance(aligned, tracker.pending) <= PENDING_DISTANCE) {
      tracker.pending = blendCorners(tracker.pending, aligned, PENDING_SMOOTHING_FACTOR)
      tracker.pendingCount += 1
    } else {
      tracker.pending = aligned.map((corner) => ({ ...corner }))
      tracker.pendingCount = 1
    }
    if (tracker.pendingCount >= INITIAL_CONFIRMATIONS) {
      tracker.current = tracker.pending
      tracker.pending = null
      tracker.pendingCount = 0
      tracker.lastStableAt = timestamp
    }
    return tracker.current
  }

  const aligned = alignCorners(candidate, tracker.current)
  if (meanDistance(aligned, tracker.current) <= MATCH_DISTANCE) {
    tracker.current = blendCorners(tracker.current, aligned, SMOOTHING_FACTOR)
    tracker.pending = null
    tracker.pendingCount = 0
    tracker.lastStableAt = timestamp
    return tracker.current
  }

  const pending = tracker.pending ? alignCorners(candidate, tracker.pending) : candidate
  if (tracker.pending && meanDistance(pending, tracker.pending) <= PENDING_DISTANCE) {
    tracker.pending = blendCorners(tracker.pending, pending, PENDING_SMOOTHING_FACTOR)
    tracker.pendingCount += 1
  } else {
    tracker.pending = pending.map((corner) => ({ ...corner }))
    tracker.pendingCount = 1
  }
  if (tracker.pendingCount >= JUMP_CONFIRMATIONS) {
    tracker.current = tracker.pending
    tracker.pending = null
    tracker.pendingCount = 0
    tracker.lastStableAt = timestamp
  }
  return tracker.current
}
