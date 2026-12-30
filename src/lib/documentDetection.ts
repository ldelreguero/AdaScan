import { orderQuadrilateral, type Corner } from './corners'

interface HoughLine {
  angle: number
  rho: number
  votes: number
}

interface LinePair {
  first: HoughLine
  second: HoughLine
  angle: number
}

export interface QuadrilateralDetection {
  corners: Corner[]
  confidence: number
}

function lineAngleDifference(left: number, right: number): number {
  const difference = Math.abs(left - right)
  return Math.min(difference, Math.PI - difference)
}

function alignLine(line: HoughLine, angle: number): HoughLine {
  let aligned = { ...line }
  while (aligned.angle - angle > Math.PI / 2) {
    aligned = { ...aligned, rho: -aligned.rho, angle: aligned.angle - Math.PI }
  }
  while (aligned.angle - angle < -Math.PI / 2) {
    aligned = { ...aligned, rho: -aligned.rho, angle: aligned.angle + Math.PI }
  }
  return aligned
}

function intersect(left: HoughLine, right: HoughLine): Corner | null {
  const leftX = Math.cos(left.angle)
  const leftY = Math.sin(left.angle)
  const rightX = Math.cos(right.angle)
  const rightY = Math.sin(right.angle)
  const determinant = leftX * rightY - rightX * leftY
  if (Math.abs(determinant) < 0.2) return null
  return {
    x: (left.rho * rightY - right.rho * leftY) / determinant,
    y: (right.rho * leftX - left.rho * rightX) / determinant,
  }
}

function areaOf(corners: Corner[]): number {
  return Math.abs(corners.reduce((sum, point, index) => {
    const next = corners[(index + 1) % corners.length]
    return sum + point.x * next.y - next.x * point.y
  }, 0)) / 2
}

function isConvex(corners: Corner[]): boolean {
  let sign = 0
  for (let index = 0; index < corners.length; index += 1) {
    const current = corners[index]
    const next = corners[(index + 1) % corners.length]
    const after = corners[(index + 2) % corners.length]
    const cross = (next.x - current.x) * (after.y - next.y) - (next.y - current.y) * (after.x - next.x)
    if (Math.abs(cross) < 1) return false
    const nextSign = Math.sign(cross)
    if (sign && nextSign !== sign) return false
    sign = nextSign
  }
  return true
}

function measureBoundarySupport(corners: Corner[], edges: Uint8Array, width: number, height: number): number[] {
  return corners.map((start, index) => {
    const end = corners[(index + 1) % corners.length]
    const dx = end.x - start.x
    const dy = end.y - start.y
    const length = Math.hypot(dx, dy)
    const normalX = -dy / length
    const normalY = dx / length
    const samples = Math.max(12, Math.ceil(length / 5))
    let supported = 0

    for (let sample = 1; sample < samples; sample += 1) {
      const ratio = sample / samples
      const x = start.x + dx * ratio
      const y = start.y + dy * ratio
      let found = false
      for (const offset of [-4, -2, 0, 2, 4]) {
        const px = Math.round(x + normalX * offset)
        const py = Math.round(y + normalY * offset)
        if (px >= 0 && px < width && py >= 0 && py < height && edges[py * width + px]) {
          found = true
          break
        }
      }
      if (found) supported += 1
    }

    return supported / (samples - 1)
  })
}

function strongestLines(edges: Uint8Array, width: number, height: number): HoughLine[] {
  const thetaCount = 180
  const diagonal = Math.ceil(Math.hypot(width, height))
  const rhoCount = diagonal * 2 + 1
  const accumulator = new Uint32Array(thetaCount * rhoCount)
  const cosines = new Float32Array(thetaCount)
  const sines = new Float32Array(thetaCount)
  for (let theta = 0; theta < thetaCount; theta += 1) {
    const angle = theta * Math.PI / thetaCount
    cosines[theta] = Math.cos(angle)
    sines[theta] = Math.sin(angle)
  }

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      if (!edges[y * width + x]) continue
      for (let theta = 0; theta < thetaCount; theta += 1) {
        const rho = Math.round(x * cosines[theta] + y * sines[theta]) + diagonal
        accumulator[theta * rhoCount + rho] += 1
      }
    }
  }

  const threshold = Math.max(20, Math.min(width, height) * 0.12)
  const peaks: HoughLine[] = []
  for (let theta = 0; theta < thetaCount; theta += 1) {
    const offset = theta * rhoCount
    for (let rho = 8; rho < rhoCount - 8; rho += 1) {
      const votes = accumulator[offset + rho]
      if (votes < threshold) continue
      let isPeak = true
      for (let nearbyTheta = Math.max(0, theta - 3); nearbyTheta <= Math.min(thetaCount - 1, theta + 3) && isPeak; nearbyTheta += 1) {
        const nearbyOffset = nearbyTheta * rhoCount
        for (let nearbyRho = rho - 8; nearbyRho <= rho + 8; nearbyRho += 1) {
          if (accumulator[nearbyOffset + nearbyRho] > votes) {
            isPeak = false
            break
          }
        }
      }
      if (isPeak) peaks.push({ angle: theta * Math.PI / thetaCount, rho: rho - diagonal, votes })
    }
  }

  peaks.sort((left, right) => right.votes - left.votes)
  const unique: HoughLine[] = []
  for (const candidate of peaks) {
    const duplicate = unique.some((line) => {
      const angleDifference = lineAngleDifference(line.angle, candidate.angle)
      const aligned = alignLine(candidate, line.angle)
      return angleDifference < 0.08 && Math.abs(line.rho - aligned.rho) < 14
    })
    if (!duplicate) unique.push(candidate)
    if (unique.length === 28) break
  }
  return unique
}

function makeLinePair(first: HoughLine, second: HoughLine): LinePair | null {
  if (lineAngleDifference(first.angle, second.angle) > 0.7) return null
  const aligned = alignLine(second, first.angle)
  if (Math.abs(first.rho - aligned.rho) < 20) return null
  const y = Math.sin(first.angle) + Math.sin(aligned.angle)
  const x = Math.cos(first.angle) + Math.cos(aligned.angle)
  const angle = Math.atan2(y, x)
  return { first, second: aligned, angle: (angle + Math.PI) % Math.PI }
}

function evaluateQuad(
  first: LinePair,
  second: LinePair,
  edges: Uint8Array,
  width: number,
  height: number,
): QuadrilateralDetection & { score: number } | null {
  if (lineAngleDifference(first.angle, second.angle) < 0.42) return null
  const rawCorners = [
    intersect(first.first, second.first),
    intersect(first.first, second.second),
    intersect(first.second, second.first),
    intersect(first.second, second.second),
  ]
  if (rawCorners.some((point) => !point)) return null
  const intersections = rawCorners.filter((point): point is Corner => point !== null)
  if (intersections.length !== 4) return null
  const corners = orderQuadrilateral(intersections)
  if (!isConvex(corners)) return null
  if (corners.some((point) => point.x < -width * 0.01 || point.x > width * 1.01
    || point.y < -height * 0.01 || point.y > height * 1.01)) return null
  const area = areaOf(corners)
  const areaRatio = area / (width * height)
  if (areaRatio < 0.08 || areaRatio > 0.98) return null
  const minSide = Math.min(width, height) * 0.12
  for (let index = 0; index < corners.length; index += 1) {
    const point = corners[index]
    const next = corners[(index + 1) % corners.length]
    if (Math.hypot(next.x - point.x, next.y - point.y) < minSide) return null
  }
  const sideSupport = measureBoundarySupport(corners, edges, width, height)
  const meanSupport = sideSupport.reduce((sum, support) => sum + support, 0) / sideSupport.length
  const weakestSide = Math.min(...sideSupport)
  const confidence = meanSupport * 0.65 + weakestSide * 0.35
  if (meanSupport < 0.28 || weakestSide < 0.12) return null
  const score = (
    first.first.votes + first.second.votes + second.first.votes + second.second.votes
  ) * Math.sqrt(areaRatio) * (0.25 + confidence)
  return { corners, confidence, score }
}

export function detectQuadrilateralCandidateFromEdges(
  edges: Uint8Array,
  width: number,
  height: number,
): QuadrilateralDetection | null {
  if (width < 3 || height < 3 || edges.length !== width * height) return null
  const lines = strongestLines(edges, width, height)
  let best: (QuadrilateralDetection & { score: number }) | null = null
  for (let first = 0; first < lines.length - 3; first += 1) {
    for (let second = first + 1; second < lines.length - 2; second += 1) {
      for (let third = second + 1; third < lines.length - 1; third += 1) {
        for (let fourth = third + 1; fourth < lines.length; fourth += 1) {
          const a = lines[first]
          const b = lines[second]
          const c = lines[third]
          const d = lines[fourth]
          const pairings = [
            [[a, b], [c, d]],
            [[a, c], [b, d]],
            [[a, d], [b, c]],
          ]
          for (const [firstPair, secondPair] of pairings) {
            const firstLinePair = makeLinePair(firstPair[0], firstPair[1])
            const secondLinePair = makeLinePair(secondPair[0], secondPair[1])
            if (!firstLinePair || !secondLinePair) continue
            const candidate = evaluateQuad(firstLinePair, secondLinePair, edges, width, height)
            if (candidate && (!best || candidate.score > best.score)) best = candidate
          }
        }
      }
    }
  }
  return best ? { corners: best.corners, confidence: best.confidence } : null
}

export function detectQuadrilateralFromEdges(
  edges: Uint8Array,
  width: number,
  height: number,
): Corner[] | null {
  return detectQuadrilateralCandidateFromEdges(edges, width, height)?.corners ?? null
}
