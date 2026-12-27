import { encodeUtf8, sha256 } from './bytes.ts'
import {
  type Format,
  type Publication,
  type Problem,
  asPublication,
  bookPath,
  fingerprint,
  metaPath,
  META_LIMIT,
} from './validate.ts'

export type LibraryMeta = {
  visibility: 'public' | 'private' | 'unknown'
  branch: string
  targetId: string
  writable: boolean
  simulated: boolean
  boundTarget: string
}

export type CommitResult =
  | { ok: true; head: string }
  | { ok: false; code: 'denied' | 'conflict' | 'truncated'; message: string }

export interface LibraryStore {
  meta: LibraryMeta
  headId(): string | null
  read(path: string): Uint8Array | null
  list(prefix: string): string[]
  commit(
    files: Map<string, Uint8Array>,
    opts: { baseHead: string | null; message: string },
  ): CommitResult
}

export type PublishInput = {
  meta: unknown
  body: Uint8Array
  expectedRevision?: number
  push?: boolean
  remoteDown?: boolean
  targetId?: string
}

export type PublishResult = {
  status: 'planned' | 'local' | 'unchanged' | 'pending' | 'conflict' | 'invalid' | 'denied' | 'pushed'
  itemId?: string
  revision?: number
  remoteVerified: boolean
  code?: string
  message?: string
}

export async function publish(store: LibraryStore, input: PublishInput, dryRun = false): Promise<PublishResult> {
  const parsed = asPublication(input.meta, input.body.byteLength)
  if ('problem' in parsed) return invalid(parsed.problem)
  const meta = parsed.meta
  if (input.targetId && input.targetId !== store.meta.boundTarget) {
    return denied('target-changed', '目标已变化，已拒绝写入')
  }
  if (store.meta.visibility !== 'private' || store.meta.visibility === 'unknown' || !store.meta.writable) {
    return denied('visibility', '公开、未知或无写权限的目标不能写入私人内容')
  }
  let textCheck: Problem | null = null
  if (meta.format === 'html' || meta.format === 'md' || meta.format === 'txt') {
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(input.body)
    } catch {
      textCheck = { code: 'invalid', field: 'body', message: '正文不是有效的 UTF-8' }
    }
  }
  if (textCheck) return invalid(textCheck)
  const digest = await sha256(input.body)
  if (digest !== meta.sha256) return invalid({ code: 'invalid', field: 'sha256', message: '摘要与正文不一致' })
  const encodedMeta = encodeUtf8(JSON.stringify(meta))
  if (encodedMeta.byteLength > META_LIMIT) return invalid({ code: 'invalid', field: 'meta', message: '元数据超过 16 KiB' })

  const existing = readExisting(store, meta.id)
  if (existing && 'problem' in existing && existing.problem) {
    return { status: 'conflict', itemId: meta.id, remoteVerified: false, code: 'case-collision', message: existing.problem }
  }
  const current = existing && 'meta' in existing ? existing : null
  if (!current) {
    if (meta.revision !== 1) return invalid({ code: 'invalid', field: 'revision', message: '首次发布修订号必须为 1' })
    if (input.expectedRevision) return invalid({ code: 'invalid', field: 'expectedRevision', message: '新作品不接受 expectedRevision' })
    const order = orderConflict(store, meta)
    if (order) return order
    if (dryRun) return { status: 'planned', itemId: meta.id, revision: 1, remoteVerified: false }
    return writeNew(store, meta, input, 1)
  }
  if (current.meta.workId !== meta.workId) {
    return { status: 'conflict', itemId: meta.id, revision: current.meta.revision, remoteVerified: false, code: 'work-changed', message: '已发布作品归属不能静默更换' }
  }
  if (fingerprint(current.meta) === fingerprint(meta) && current.sha === digest) {
    return { status: 'unchanged', itemId: meta.id, revision: current.meta.revision, remoteVerified: false, message: '同一篇，没有新副本' }
  }
  if (input.expectedRevision !== current.meta.revision) {
    return {
      status: 'conflict',
      itemId: meta.id,
      revision: current.meta.revision,
      remoteVerified: false,
      code: 'revision',
      message: '修订号不匹配，原进度仍保留在当前版本',
    }
  }
  const order = orderConflict(store, meta, meta.id)
  if (order) return order
  const nextRevision = current.meta.revision + 1
  const nextMeta: Publication = { ...meta, revision: nextRevision, sha256: digest }
  if (dryRun) return { status: 'planned', itemId: meta.id, revision: nextRevision, remoteVerified: false }
  return writeNew(store, nextMeta, input, nextRevision)
}

function invalid(problem: Problem): PublishResult {
  return { status: 'invalid', remoteVerified: false, code: problem.field || problem.code, message: problem.message }
}

function denied(code: string, message: string): PublishResult {
  return { status: 'denied', remoteVerified: false, code, message }
}

function writeNew(store: LibraryStore, meta: Publication, input: PublishInput, revision: number): PublishResult {
  const files = new Map<string, Uint8Array>()
  files.set(bookPath(meta.id, meta.format), input.body)
  files.set(metaPath(meta.id), encodeUtf8(JSON.stringify({ ...meta, revision })))
  const baseHead = store.headId()
  const committed = store.commit(files, { baseHead, message: `publish ${meta.id}` })
  if (!committed.ok) {
    return { status: committed.code === 'denied' ? 'denied' : 'conflict', itemId: meta.id, remoteVerified: false, code: committed.code, message: committed.message }
  }
  if (input.push) {
    if (input.remoteDown || store.meta.simulated) {
      return { status: 'pending', itemId: meta.id, revision, remoteVerified: false, code: 'remote', message: '已写本地，远端未确认' }
    }
  }
  return { status: 'local', itemId: meta.id, revision, remoteVerified: false }
}

type Existing = { meta: Publication; sha: string } | { problem: string } | null

function readExisting(store: LibraryStore, id: string): Existing {
  const names = store.list('books/')
  const lower = `${id}.`.toLowerCase()
  const collisions = names.filter((name) => {
    const base = name.slice('books/'.length)
    return base.toLowerCase().startsWith(lower) && !base.toLowerCase().startsWith(`${id}.`.toLowerCase() === base.toLowerCase() ? '\0' : base.toLowerCase())
  })
  const exactPrefix = names.filter((name) => {
    const base = name.slice('books/'.length)
    return base.toLowerCase() === `${id}.json`.toLowerCase() || FORMATS_PREFIX(base, id)
  })
  for (const name of names) {
    const base = name.slice('books/'.length)
    if (base.toLowerCase() === `${id}.json`.toLowerCase() && base !== `${id}.json`) {
      return { problem: `大小写冲突：${base}` }
    }
  }
  void collisions
  void exactPrefix
  const raw = store.read(metaPath(id))
  if (!raw) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder().decode(raw))
  } catch {
    return { problem: '现有元数据无法解析' }
  }
  const bodyName = names.find((name) => {
    const base = name.slice('books/'.length)
    return base.startsWith(`${id}.`) && !base.endsWith('.json')
  })
  if (!bodyName) return { problem: '缺少正文' }
  const body = store.read(bodyName)
  if (!body) return { problem: '缺少正文' }
  const checked = asPublication(parsed, body.byteLength)
  if ('problem' in checked) return { problem: checked.problem.message }
  return { meta: checked.meta, sha: checked.meta.sha256 }
}

function FORMATS_PREFIX(base: string, id: string): boolean {
  return base.toLowerCase().startsWith(`${id.toLowerCase()}.`)
}

function orderConflict(store: LibraryStore, meta: Publication, ignoreId?: string): PublishResult | null {
  if (meta.kind === 'single' || meta.position === undefined) return null
  for (const item of listPublications(store)) {
    if (item.meta.id === ignoreId) continue
    if (item.meta.workId === meta.workId && item.meta.position === meta.position) {
      return {
        status: 'conflict',
        itemId: meta.id,
        remoteVerified: false,
        code: 'position',
        message: `同一作品已有序号 ${meta.position}，两份记录都保留`,
      }
    }
  }
  return null
}

export type Listed = { meta: Publication; path: string; quarantined?: string }

export function listPublications(store: LibraryStore): Listed[] {
  const out: Listed[] = []
  for (const name of store.list('books/')) {
    if (!name.endsWith('.json')) continue
    const raw = store.read(name)
    if (!raw) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(new TextDecoder().decode(raw))
    } catch {
      out.push({ meta: placeholder(name), path: name, quarantined: '元数据损坏' })
      continue
    }
    const id = parsed && typeof parsed === 'object' ? String((parsed as { id?: string }).id || '') : ''
    const format = parsed && typeof parsed === 'object' ? String((parsed as { format?: string }).format || '') : ''
    const body = id && format ? store.read(`books/${id}.${format}`) : null
    if (!body) {
      out.push({ meta: placeholder(name), path: name, quarantined: '正文缺失，未当作成功下载' })
      continue
    }
    const checked = asPublication(parsed, body.byteLength)
    if ('problem' in checked) {
      out.push({ meta: placeholder(name), path: name, quarantined: checked.problem.message })
      continue
    }
    if (checked.meta.sha256.length === 64) {
      out.push({ meta: checked.meta, path: bookPath(checked.meta.id, checked.meta.format) })
    }
  }
  return out.filter((item) => !item.quarantined)
}

function placeholder(name: string): Publication {
  return {
    schemaVersion: 1,
    id: name,
    revision: 1,
    kind: 'single',
    workId: 'invalid',
    workTitle: '无效',
    title: '无效',
    agent: 'invalid',
    date: '2026-01-01',
    format: 'txt',
    presentation: 'book',
    cover: { type: 'template' },
    sha256: '0'.repeat(64),
  }
}

export async function verifyVisible(store: LibraryStore, id: string): Promise<{ ok: true; meta: Publication } | { ok: false; reason: string }> {
  const raw = store.read(metaPath(id))
  if (!raw) return { ok: false, reason: 'missing' }
  const metaJson = JSON.parse(new TextDecoder().decode(raw)) as Publication
  const body = store.read(bookPath(id, metaJson.format))
  if (!body) return { ok: false, reason: 'partial' }
  const digest = await sha256(body)
  if (digest !== metaJson.sha256) return { ok: false, reason: 'checksum' }
  return { ok: true, meta: metaJson }
}

export function assessSnapshot(input: { truncated: boolean; files: string[] }): { ok: boolean; message: string } {
  if (input.truncated) return { ok: false, message: '目录被截断，不能把缺失当成删除' }
  return { ok: true, message: `快照 ${input.files.length} 个文件` }
}

export class MemoryLibrary implements LibraryStore {
  files = new Map<string, Uint8Array>()
  head: string | null = null
  commits: { id: string; parent: string | null; files: Map<string, Uint8Array> }[] = []
  meta: LibraryMeta
  constructor(meta: LibraryMeta) {
    this.meta = meta
  }

  headId(): string | null {
    return this.head
  }

  read(path: string): Uint8Array | null {
    return this.files.get(path) ?? null
  }

  list(prefix: string): string[] {
    return [...this.files.keys()].filter((key) => key.startsWith(prefix)).sort()
  }

  commit(files: Map<string, Uint8Array>, opts: { baseHead: string | null; message: string }): CommitResult {
    if (this.meta.visibility !== 'private' || !this.meta.writable) {
      return { ok: false, code: 'denied', message: '目标不可写' }
    }
    if (opts.baseHead !== this.head) {
      const overlap = pathsOverlap(this.filesAt(opts.baseHead), this.files, files)
      if (overlap.length) return { ok: false, code: 'conflict', message: `冲突路径 ${overlap.join(',')}` }
    }
    for (const [path, bytes] of files) this.files.set(path, bytes)
    const id = `m${this.commits.length + 1}`
    const snap = new Map(this.files)
    this.commits.push({ id, parent: this.head, files: snap })
    this.head = id
    return { ok: true, head: id }
  }

  private filesAt(head: string | null): Map<string, Uint8Array> {
    if (!head) return new Map()
    return this.commits.find((commit) => commit.id === head)?.files ?? new Map()
  }
}

function pathsOverlap(base: Map<string, Uint8Array>, current: Map<string, Uint8Array>, incoming: Map<string, Uint8Array>): string[] {
  const changed = new Set<string>()
  const keys = new Set([...base.keys(), ...current.keys()])
  for (const key of keys) {
    const left = base.get(key)
    const right = current.get(key)
    if (!sameBytes(left, right)) changed.add(key)
  }
  return [...incoming.keys()].filter((key) => changed.has(key))
}

function sameBytes(left?: Uint8Array, right?: Uint8Array): boolean {
  if (!left && !right) return true
  if (!left || !right || left.byteLength !== right.byteLength) return false
  for (let i = 0; i < left.byteLength; i += 1) if (left[i] !== right[i]) return false
  return true
}

export function emptyPrivateLibrary(): MemoryLibrary {
  return new MemoryLibrary({
    visibility: 'private',
    branch: 'main',
    targetId: 'local-sim',
    writable: true,
    simulated: true,
    boundTarget: 'local-sim',
  })
}
