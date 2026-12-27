import fs from 'node:fs'
import path from 'node:path'
import type { CommitResult, LibraryMeta, LibraryStore } from './publish.ts'

export function assertLibraryAllowed(root: string): void {
  const real = fs.existsSync(root) ? fs.realpathSync(root) : path.resolve(root)
  const parts = real.split(path.sep)
  if (parts.includes('mybooks-library') || parts.includes('mybooks-memory')) {
    throw Object.assign(new Error('不能写入内容库或记忆库'), { code: 'denied' })
  }
}

export function initLibrary(root: string, visibility: 'private' | 'public'): void {
  assertLibraryAllowed(root)
  const marker = path.join(root, '.mybooks', 'library.json')
  if (fs.existsSync(marker)) throw Object.assign(new Error('书库已存在'), { code: 'invalid' })
  fs.mkdirSync(path.join(root, '.mybooks', 'commits'), { recursive: true })
  fs.mkdirSync(path.join(root, 'books'), { recursive: true })
  const meta: LibraryMeta = {
    visibility,
    branch: 'main',
    targetId: 'local-sim',
    writable: visibility === 'private',
    simulated: true,
    boundTarget: 'local-sim',
  }
  fs.writeFileSync(marker, JSON.stringify(meta, null, 2))
  fs.writeFileSync(path.join(root, '.mybooks', 'HEAD'), '')
}

export function readRegularFile(file: string): Uint8Array {
  const stat = fs.lstatSync(file)
  if (stat.isSymbolicLink()) throw Object.assign(new Error('拒绝符号链接'), { code: 'invalid' })
  if (!stat.isFile()) throw Object.assign(new Error('不是普通文件'), { code: 'invalid' })
  return new Uint8Array(fs.readFileSync(file))
}

export class FileLibrary implements LibraryStore {
  meta: LibraryMeta
  root: string
  constructor(root: string) {
    this.root = root
    assertLibraryAllowed(root)
    this.meta = JSON.parse(fs.readFileSync(path.join(root, '.mybooks', 'library.json'), 'utf8')) as LibraryMeta
    this.recover()
  }

  headId(): string | null {
    const raw = fs.readFileSync(path.join(this.root, '.mybooks', 'HEAD'), 'utf8').trim()
    return raw || null
  }

  read(rel: string): Uint8Array | null {
    const full = this.safe(rel)
    if (!fs.existsSync(full) || fs.lstatSync(full).isSymbolicLink()) return null
    return new Uint8Array(fs.readFileSync(full))
  }

  list(prefix: string): string[] {
    const base = this.safe(prefix.endsWith('/') ? prefix.slice(0, -1) : prefix)
    if (!fs.existsSync(base)) return []
    return fs.readdirSync(base).map((name) => `${prefix.endsWith('/') ? prefix : `${prefix}/`}${name}`)
  }

  commit(files: Map<string, Uint8Array>, opts: { baseHead: string | null; message: string }): CommitResult {
    if (this.meta.visibility !== 'private' || !this.meta.writable) {
      return { ok: false, code: 'denied', message: '目标不可写' }
    }
    const head = this.headId()
    if (opts.baseHead !== head) {
      const overlap = [...files.keys()].filter((rel) => !same(this.read(rel), files.get(rel) ?? null) && this.changedSince(opts.baseHead, rel))
      if (overlap.length) return { ok: false, code: 'conflict', message: `需要重放后仍冲突：${overlap.join(',')}` }
    }
    const lock = path.join(this.root, '.mybooks', 'LOCK')
    try {
      fs.writeFileSync(lock, '1', { flag: 'wx' })
    } catch {
      return { ok: false, code: 'conflict', message: '另一个发布正在写入' }
    }
    try {
      for (const [rel, bytes] of files) {
        const dest = this.safe(rel)
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        const partial = `${dest}.partial`
        fs.writeFileSync(partial, bytes)
        fs.renameSync(partial, dest)
      }
      const id = `c${Date.now().toString(36)}`
      const snap: Record<string, string> = {}
      for (const name of fs.readdirSync(path.join(this.root, 'books'))) {
        snap[`books/${name}`] = fs.readFileSync(path.join(this.root, 'books', name)).toString('base64')
      }
      fs.writeFileSync(path.join(this.root, '.mybooks', 'commits', `${id}.json`), JSON.stringify({ id, parent: head, message: opts.message, files: snap }))
      fs.writeFileSync(path.join(this.root, '.mybooks', 'HEAD'), id)
      return { ok: true, head: id }
    } finally {
      fs.rmSync(lock, { force: true })
    }
  }

  private changedSince(baseHead: string | null, rel: string): boolean {
    if (!baseHead) return this.read(rel) !== null
    const raw = fs.readFileSync(path.join(this.root, '.mybooks', 'commits', `${baseHead}.json`), 'utf8')
    const snap = JSON.parse(raw) as { files: Record<string, string> }
    const previous = snap.files[rel] ? Buffer.from(snap.files[rel], 'base64') : null
    return !same(previous ? new Uint8Array(previous) : null, this.read(rel))
  }

  private recover(): void {
    const lock = path.join(this.root, '.mybooks', 'LOCK')
    if (!fs.existsSync(lock)) return
    const head = this.headId()
    const books = path.join(this.root, 'books')
    for (const name of fs.existsSync(books) ? fs.readdirSync(books) : []) fs.rmSync(path.join(books, name))
    if (head) {
      const raw = JSON.parse(fs.readFileSync(path.join(this.root, '.mybooks', 'commits', `${head}.json`), 'utf8')) as { files: Record<string, string> }
      for (const [rel, b64] of Object.entries(raw.files)) {
        const dest = this.safe(rel)
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        fs.writeFileSync(dest, Buffer.from(b64, 'base64'))
      }
    }
    fs.rmSync(lock, { force: true })
  }

  private safe(rel: string): string {
    if (rel.startsWith('/') || rel.split('/').some((part) => part === '..' || part === '')) {
      throw Object.assign(new Error('路径不合法'), { code: 'invalid' })
    }
    const full = path.resolve(this.root, rel)
    if (!full.startsWith(path.resolve(this.root) + path.sep) && full !== path.resolve(this.root)) {
      throw Object.assign(new Error('路径越界'), { code: 'invalid' })
    }
    return full
  }
}

function same(left: Uint8Array | null, right: Uint8Array | null): boolean {
  if (!left && !right) return true
  if (!left || !right || left.byteLength !== right.byteLength) return false
  for (let i = 0; i < left.byteLength; i += 1) if (left[i] !== right[i]) return false
  return true
}
