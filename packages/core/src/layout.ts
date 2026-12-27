export type Placement = {
  binding: string
  row: number
  x: number
  style: 'cover' | 'newspaper' | 'spine' | 'flat'
  canvas?: { x: number; y: number; w: number; h: number; r: number }
}

export const BOOK_SPAN = 0.16

export function placeOnRow(
  list: Placement[],
  binding: string,
  row: number,
  x: number,
  rowCount: number,
): { ok: boolean; next: Placement[]; message?: string } {
  if (!list.some((item) => item.binding === binding)) {
    return { ok: false, next: list, message: '找不到这本书' }
  }
  if (row < 1 || row > rowCount) return { ok: false, next: list, message: '没有这一层' }
  const others = list.filter((item) => item.binding !== binding && item.row === row)
  const overlaps = (value: number) => others.some((item) => Math.abs(item.x - value) < BOOK_SPAN)
  let target = Math.min(1, Math.max(0, x))
  if (overlaps(target)) {
    let found: number | null = null
    for (let delta = 0; delta <= 1.001; delta += 0.02) {
      for (const candidate of [target - delta, target + delta]) {
        if (candidate < 0 || candidate > 1) continue
        if (!overlaps(candidate)) {
          found = Math.round(candidate * 1000) / 1000
          break
        }
      }
      if (found !== null) break
    }
    if (found === null) return { ok: false, next: list, message: '这一层没有空位，已回到原处' }
    target = found
  }
  const next = list.map((item) => (item.binding === binding ? { ...item, row, x: target } : { ...item }))
  return { ok: true, next }
}

export function placeOnCanvas(
  list: Placement[],
  binding: string,
  rect: { x: number; y: number; w: number; h: number; r: number },
  snap: boolean,
): { ok: boolean; next: Placement[]; message?: string } {
  const current = list.find((item) => item.binding === binding)
  if (!current) return { ok: false, next: list, message: '找不到这本书' }
  let nextRect = { ...rect }
  if (snap) {
    nextRect = {
      ...nextRect,
      x: Math.round(nextRect.x / 0.02) * 0.02,
      y: Math.round(nextRect.y / 0.02) * 0.02,
    }
  }
  if (nextRect.x < 0 || nextRect.y < 0 || nextRect.x + nextRect.w > 1 || nextRect.y + nextRect.h > 1) {
    return { ok: false, next: list, message: '放不下，已回到原处' }
  }
  const hit = list.some((item) => item.binding !== binding && item.canvas && rectsOverlap(item.canvas, nextRect))
  if (hit) return { ok: false, next: list, message: '位置重叠，已回到原处' }
  const next = list.map((item) => (item.binding === binding ? { ...item, canvas: nextRect } : { ...item }))
  return { ok: true, next }
}

function rectsOverlap(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

export function cloneLayout(list: Placement[]): Placement[] {
  return list.map((item) => ({ ...item, canvas: item.canvas ? { ...item.canvas } : undefined }))
}
