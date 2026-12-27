export type LegacyFile = {
  version: number
  source: string
  state: Record<string, unknown>
}

export type LegacyApplied = {
  progress: Record<string, { pct: number; time: number }>
  favorites: string[]
  pins: string[]
  groups: Record<string, string>
  shelves: string[]
  feedback: Record<string, string>
  suspended: { id: string; reason: string }[]
}

export function importLegacy(
  raw: unknown,
  opts: { expectedSource: string; knownIds: Set<string> },
): { ok: true; applied: LegacyApplied } | { ok: false; message: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, message: '记录不是对象' }
  const file = raw as LegacyFile
  if (file.version !== 1) return { ok: false, message: '只接受 version 1' }
  if (file.source !== opts.expectedSource) return { ok: false, message: '书库命名空间不符，已拒绝导入' }
  if (!file.state || typeof file.state !== 'object') return { ok: false, message: '缺少 state' }
  const applied: LegacyApplied = { progress: {}, favorites: [], pins: [], groups: {}, shelves: [], feedback: {}, suspended: [] }
  if (Array.isArray(file.state.shelves)) {
    applied.shelves = file.state.shelves.filter((item) => typeof item === 'string') as string[]
  }
  for (const [key, value] of Object.entries(file.state)) {
    if (key === 'shelves') continue
    const split = key.indexOf(':')
    if (split < 1) return { ok: false, message: `无法识别 ${key}` }
    const kind = key.slice(0, split)
    const id = key.slice(split + 1)
    if (!opts.knownIds.has(id)) {
      applied.suspended.push({ id, reason: '未知 ID，先挂起' })
      continue
    }
    if (kind === 'progress') {
      const progress = value as { pct?: unknown; time?: unknown }
      if (typeof progress?.pct !== 'number' || progress.pct < 0 || progress.pct > 100 || typeof progress.time !== 'number') {
        return { ok: false, message: '进度字段不合法' }
      }
      applied.progress[id] = { pct: progress.pct, time: progress.time }
    } else if (kind === 'favorite' && value === true) applied.favorites.push(id)
    else if (kind === 'pin' && value === true) applied.pins.push(id)
    else if (kind === 'shelf' && typeof value === 'string') applied.groups[id] = value
    else if (kind === 'feedback' && typeof value === 'string') applied.feedback[id] = value
    else return { ok: false, message: `字段类型不符：${key}` }
  }
  return { ok: true, applied }
}

export function mergeLegacy(base: LegacyApplied, next: LegacyApplied): LegacyApplied {
  return {
    progress: { ...base.progress, ...next.progress },
    favorites: [...new Set([...base.favorites, ...next.favorites])],
    pins: [...new Set([...base.pins, ...next.pins])],
    groups: { ...base.groups, ...next.groups },
    shelves: [...new Set([...base.shelves, ...next.shelves])],
    feedback: { ...base.feedback, ...next.feedback },
    suspended: dedupeSuspended([...base.suspended, ...next.suspended]),
  }
}

function dedupeSuspended(items: { id: string; reason: string }[]): { id: string; reason: string }[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    const key = `${item.id}:${item.reason}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
