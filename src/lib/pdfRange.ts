export function parsePageRange(value: string, pageCount: number): number[] {
  const selected = new Set<number>()
  for (const part of value.split(',').map((item) => item.trim()).filter(Boolean)) {
    if (part.includes('-')) {
      const [startText, endText] = part.split('-', 2)
      const start = Number.parseInt(startText, 10)
      const end = Number.parseInt(endText, 10)
      if (Number.isInteger(start) && Number.isInteger(end)) {
        for (let page = Math.max(1, start); page <= Math.min(pageCount, end); page += 1) selected.add(page - 1)
      }
    } else {
      const page = Number.parseInt(part, 10)
      if (Number.isInteger(page) && page >= 1 && page <= pageCount) selected.add(page - 1)
    }
  }
  return [...selected].sort((left, right) => left - right)
}
