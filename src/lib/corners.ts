export interface Corner {
  x: number
  y: number
}

export function orderQuadrilateral(corners: Corner[]): Corner[] {
  if (corners.length !== 4) throw new Error('Se requieren cuatro esquinas')
  const center = corners.reduce(
    (sum, point) => ({ x: sum.x + point.x / corners.length, y: sum.y + point.y / corners.length }),
    { x: 0, y: 0 },
  )
  const ordered = [...corners].sort(
    (left, right) =>
      Math.atan2(left.y - center.y, left.x - center.x)
      - Math.atan2(right.y - center.y, right.x - center.x),
  )
  const first = ordered.reduce(
    (bestIndex, point, index) =>
      point.x + point.y < ordered[bestIndex].x + ordered[bestIndex].y ? index : bestIndex,
    0,
  )
  return [...ordered.slice(first), ...ordered.slice(0, first)]
}
