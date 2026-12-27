import { sha256 } from '../../packages/core/src/bytes.ts'
import { FileLibrary, readRegularFile } from '../../packages/core/src/fs-library.ts'
import { publish, verifyVisible } from '../../packages/core/src/publish.ts'
import type { PublishResult } from '../../packages/core/src/publish.ts'
import fs from 'node:fs'
import path from 'node:path'

const FILE_RE = /^[a-zA-Z0-9_-]+\.(html|md|txt|epub|pdf|json)$/

type Plan = {
  id: string
  source: string
  file: string
  metadata: string
  hash: string
  expires: number
  expectedRevision?: number
  result?: PublishResult
}

export function createMcp(options: { libraryRoot: string; sources: Record<string, string>; now?: () => number }) {
  const plans = new Map<string, Plan>()
  const now = options.now ?? (() => Date.now())
  return {
    async handle(message: unknown) {
      if (!message || typeof message !== 'object') return rpc(null, error('invalid'))
      const msg = message as { id?: unknown; method?: string; params?: Record<string, unknown> }
      if (msg.method === 'initialize') {
        return rpc(msg.id ?? null, { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'mybooks', version: '0.1.0' } })
      }
      if (msg.method === 'tools/list') {
        return rpc(msg.id ?? null, {
          tools: ['mybooks_plan', 'mybooks_publish', 'mybooks_inspect'].map((name) => ({ name })),
        })
      }
      if (msg.method !== 'tools/call') return rpc(msg.id ?? null, error('unknown-method'))
      const params = msg.params ?? {}
      const name = String(params.name ?? '')
      const args = params.arguments ?? {}
      if (!args || typeof args !== 'object' || Array.isArray(args)) return rpc(msg.id ?? null, error('invalid'))
      try {
        if (name === 'mybooks_plan') return rpc(msg.id ?? null, { content: [{ type: 'text', text: JSON.stringify(await plan(args as Record<string, unknown>)) }] })
        if (name === 'mybooks_publish') return rpc(msg.id ?? null, { content: [{ type: 'text', text: JSON.stringify(await apply(args as Record<string, unknown>)) }] })
        if (name === 'mybooks_inspect') return rpc(msg.id ?? null, { content: [{ type: 'text', text: JSON.stringify(await inspect(args as Record<string, unknown>)) }] })
        return rpc(msg.id ?? null, error('unknown-tool'))
      } catch (caught) {
        return rpc(msg.id ?? null, error((caught as Error).message || 'invalid'))
      }
    },
  }

  async function plan(args: Record<string, unknown>) {
    requireKeys(args, ['source', 'file', 'metadata'], ['expectedRevision'])
    const source = String(args.source)
    const root = options.sources[source]
    if (!root) throw new Error('unknown-source')
    const file = safe(root, String(args.file))
    const metadata = safe(root, String(args.metadata))
    const body = readRegularFile(file)
    const metaBytes = readRegularFile(metadata)
    const hash = `${await sha256(body)}:${await sha256(metaBytes)}`
    const meta = JSON.parse(new TextDecoder().decode(metaBytes))
    const preview = await publish(new FileLibrary(options.libraryRoot), {
      meta,
      body,
      expectedRevision: args.expectedRevision === undefined ? undefined : Number(args.expectedRevision),
    }, true)
    const id = `p${plans.size + 1}`
    const stored: Plan = {
      id,
      source,
      file: String(args.file),
      metadata: String(args.metadata),
      hash,
      expires: now() + 10 * 60 * 1000,
      expectedRevision: args.expectedRevision === undefined ? undefined : Number(args.expectedRevision),
    }
    plans.set(id, stored)
    return { planId: id, expires: stored.expires, target: 'local-sim', preview, remoteVerified: false }
  }

  async function apply(args: Record<string, unknown>) {
    requireKeys(args, ['planId'], [])
    const stored = plans.get(String(args.planId))
    if (!stored) throw new Error('unknown-plan')
    if (stored.result) return stored.result
    if (stored.expires < now()) throw new Error('expired')
    const root = options.sources[stored.source]
    const body = readRegularFile(safe(root, stored.file))
    const metaBytes = readRegularFile(safe(root, stored.metadata))
    const hash = `${await sha256(body)}:${await sha256(metaBytes)}`
    if (hash !== stored.hash) throw new Error('changed')
    const result = await publish(new FileLibrary(options.libraryRoot), {
      meta: JSON.parse(new TextDecoder().decode(metaBytes)),
      body,
      expectedRevision: stored.expectedRevision,
    })
    stored.result = result
    return result
  }

  async function inspect(args: Record<string, unknown>) {
    requireKeys(args, ['library', 'id'], [])
    if (args.library !== 'local-sim') throw new Error('unknown-library')
    const found = await verifyVisible(new FileLibrary(options.libraryRoot), String(args.id))
    if (!found.ok) throw new Error(found.reason)
    const { id, title, revision, format, sha256: digest, kind, workId } = found.meta
    return { id, title, revision, format, sha256: digest, kind, workId, remoteVerified: false }
  }
}

function requireKeys(args: Record<string, unknown>, required: string[], optional: string[]) {
  const allowed = new Set([...required, ...optional])
  for (const key of Object.keys(args)) if (!allowed.has(key)) throw new Error(`unknown-field:${key}`)
  for (const key of required) if (typeof args[key] !== 'string' || !String(args[key]).length) throw new Error(`missing:${key}`)
  if ('expectedRevision' in args && !Number.isInteger(args.expectedRevision)) throw new Error('bad-revision')
}

function safe(root: string, name: string): string {
  if (!FILE_RE.test(name)) throw new Error('bad-name')
  const realRoot = fs.realpathSync(root)
  const full = path.join(realRoot, name)
  const stat = fs.lstatSync(full)
  if (stat.isSymbolicLink()) throw new Error('symlink')
  const real = fs.realpathSync(full)
  if (!real.startsWith(realRoot + path.sep)) throw new Error('escape')
  return real
}

function rpc(id: unknown, result: unknown) {
  if (result && typeof result === 'object' && 'error' in (result as Record<string, unknown>) && (result as { error?: boolean }).error) {
    return { jsonrpc: '2.0', id, error: { code: -32000, message: (result as { message: string }).message } }
  }
  return { jsonrpc: '2.0', id, result }
}

function error(message: string) {
  return { error: true, message }
}
