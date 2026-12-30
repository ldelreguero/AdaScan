import { describe, expect, it } from 'vitest'
import {
  createLiveCornerTracker,
  mapCornersToObjectContain,
  updateLiveCornerTracker,
} from './liveCorners'

const page = [
  { x: 0.2, y: 0.1 },
  { x: 0.8, y: 0.12 },
  { x: 0.78, y: 0.9 },
  { x: 0.22, y: 0.88 },
]

function offsetCorners(offset: number) {
  return page.map((corner) => ({ x: corner.x + offset, y: corner.y + offset }))
}

describe('mapCornersToObjectContain', () => {
  it('accounts for letterboxing when the camera frame is wider than its preview box', () => {
    expect(mapCornersToObjectContain([
      { x: 0, y: 0 },
      { x: 1600, y: 900 },
    ], 1600, 900, 600, 600)).toEqual([
      { x: 0, y: 0.21875 },
      { x: 1, y: 0.78125 },
    ])
  })

  it('returns null when the displayed frame has no measurable dimensions', () => {
    expect(mapCornersToObjectContain(page, 0, 900, 600, 600)).toBeNull()
  })
})

describe('updateLiveCornerTracker', () => {
  it('waits for consecutive detections and smooths small movement', () => {
    const tracker = createLiveCornerTracker()
    expect(updateLiveCornerTracker(tracker, page, 0)).toBeNull()

    const initial = updateLiveCornerTracker(tracker, offsetCorners(0.01), 700)
    expect(initial).not.toBeNull()

    const smoothed = updateLiveCornerTracker(tracker, offsetCorners(0.04), 1400)
    expect(smoothed?.[0].x).toBeCloseTo(initial![0].x + 0.0075)
  })

  it('ignores a single detection jump and adopts a new position after repeated confirmation', () => {
    const tracker = createLiveCornerTracker()
    updateLiveCornerTracker(tracker, page, 0)
    const initial = updateLiveCornerTracker(tracker, page, 700)
    const shifted = offsetCorners(0.2)

    expect(updateLiveCornerTracker(tracker, shifted, 1400)).toEqual(initial)
    expect(updateLiveCornerTracker(tracker, shifted, 2100)).toEqual(initial)
    expect(updateLiveCornerTracker(tracker, shifted, 2800)).toEqual(shifted)
  })

  it('keeps the last stable outline briefly but clears it after detections stop', () => {
    const tracker = createLiveCornerTracker()
    updateLiveCornerTracker(tracker, page, 0)
    updateLiveCornerTracker(tracker, page, 700)

    expect(updateLiveCornerTracker(tracker, null, 1700)).not.toBeNull()
    expect(updateLiveCornerTracker(tracker, null, 2601)).toBeNull()
  })
})
