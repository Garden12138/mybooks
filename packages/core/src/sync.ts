export type SyncEvent = {
  eventId: string
  deviceId: string
  seq: number
  itemId: string
  parents: string[]
  op: string
  occurredAt: string
  payload: Record<string, unknown>
}

export type ProgressHead = {
  eventId: string
  deviceId: string
  blockId: string
  offset: number
  percent: number
  revision: number
}

export type SyncState = {
  applied: Map<string, string>
  pending: SyncEvent[]
  progress: Map<string, ProgressHead[]>
  tombstones: Map<string, string>
  conflicts: { markId: string; eventId: string }[]
  corrupt: string[]
  favorites: Map<string, boolean>
  parents: Map<string, string[]>
}

export function emptySync(): SyncState {
  return {
    applied: new Map(),
    pending: [],
    progress: new Map(),
    tombstones: new Map(),
    conflicts: [],
    corrupt: [],
    favorites: new Map(),
    parents: new Map(),
  }
}

export function applyEvents(state: SyncState, events: SyncEvent[]): SyncState {
  for (const event of events) accept(state, event)
  drain(state)
  return state
}

function accept(state: SyncState, event: SyncEvent): void {
  const signature = JSON.stringify(event.payload)
  const prior = state.applied.get(event.eventId)
  if (prior) {
    if (prior !== signature) state.corrupt.push(event.eventId)
    return
  }
  if (event.parents.some((parent) => !state.applied.has(parent))) {
    if (!state.pending.some((item) => item.eventId === event.eventId)) state.pending.push(event)
    return
  }
  state.applied.set(event.eventId, signature)
  state.parents.set(event.eventId, event.parents)
  if (event.op === 'progress.set') {
    const heads = state.progress.get(event.itemId) ?? []
    const next: ProgressHead = {
      eventId: event.eventId,
      deviceId: event.deviceId,
      blockId: String(event.payload.blockId ?? ''),
      offset: Number(event.payload.offset ?? 0),
      percent: Number(event.payload.percent ?? 0),
      revision: Number(event.payload.revision ?? 1),
    }
    const remaining = heads.filter((head) => !event.parents.includes(head.eventId))
    state.progress.set(event.itemId, [...remaining, next])
  }
  if (event.op === 'mark.delete') state.tombstones.set(String(event.payload.markId), event.eventId)
  if (event.op === 'mark.add') {
    const markId = String(event.payload.markId)
    const tomb = state.tombstones.get(markId)
    if (tomb && !ancestor(state, event, tomb)) state.conflicts.push({ markId, eventId: event.eventId })
    if (tomb && ancestor(state, event, tomb)) state.tombstones.delete(markId)
  }
  if (event.op === 'favorite.set') state.favorites.set(event.itemId, Boolean(event.payload.on))
}

function ancestor(state: SyncState, event: SyncEvent, target: string): boolean {
  const seen = new Set<string>()
  const stack = [...event.parents]
  while (stack.length) {
    const id = stack.pop() as string
    if (id === target) return true
    if (seen.has(id)) continue
    seen.add(id)
    for (const parent of state.parents.get(id) ?? []) stack.push(parent)
  }
  return false
}

function drain(state: SyncState): void {
  let moved = true
  while (moved) {
    moved = false
    const rest: SyncEvent[] = []
    for (const event of state.pending) {
      if (event.parents.every((parent) => state.applied.has(parent))) {
        state.pending = state.pending.filter((item) => item.eventId !== event.eventId)
        accept(state, event)
        moved = true
      } else rest.push(event)
    }
    if (moved) state.pending = rest
  }
}

export function agreedProgress(state: SyncState, itemId: string): { kind: 'one'; head: ProgressHead } | { kind: 'split'; heads: ProgressHead[] } | { kind: 'empty' } {
  const heads = state.progress.get(itemId) ?? []
  if (heads.length === 0) return { kind: 'empty' }
  if (heads.length === 1) return { kind: 'one', head: heads[0] }
  return { kind: 'split', heads }
}

export type SyncToggles = { progress: boolean; layout: boolean; content: boolean }

export function outgoing(events: SyncEvent[], toggles: SyncToggles): SyncEvent[] {
  return events.filter((event) => {
    if (event.op.startsWith('progress.') || event.op.startsWith('mark.') || event.op.startsWith('favorite.')) return toggles.progress
    if (event.op.startsWith('layout.')) return toggles.layout
    if (event.op.startsWith('content.')) return toggles.content
    return false
  })
}
