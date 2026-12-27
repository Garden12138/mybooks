import fs from 'node:fs'
import path from 'node:path'
import { encodeUtf8, sha256, todayShanghai } from '../../packages/core/src/bytes.ts'
import { FileLibrary, initLibrary, readRegularFile } from '../../packages/core/src/fs-library.ts'
import { publish } from '../../packages/core/src/publish.ts'
import type { Format, Publication } from '../../packages/core/src/validate.ts'

type Status = 'planned' | 'local' | 'unchanged' | 'pending' | 'conflict' | 'invalid' | 'denied' | 'pushed'

function emit(payload: Record<string, unknown>, code: number): never {
  process.stdout.write(`${JSON.stringify(payload)}\n`)
  process.exit(code)
}

function fail(status: Status, code: string, message: string): never {
  const exit = status === 'pending' ? 2 : status === 'conflict' ? 3 : 4
  emit({ status, remoteVerified: false, code, message }, exit)
}

const argv = process.argv.slice(2)
const flags = new Map<string, string | true>()
const words: string[] = []
const commands = new Set(['init', 'publish', 'inspect'])
let command = ''
for (let index = 0; index < argv.length; index += 1) {
  const token = argv[index]
  if (token === '--library' || token === '--meta' || token === '--id' || token === '--expected-revision' || token === '--visibility') {
    const value = argv[index + 1]
    if (!value) fail('invalid', 'flag', `缺少 ${token} 的值`)
    flags.set(token, value)
    index += 1
  } else if (token === '--dry-run' || token === '--local' || token === '--push' || token === '--public-sample') {
    flags.set(token, true)
  } else if (token.startsWith('--')) {
    fail('invalid', 'flag', `未知参数 ${token}`)
  } else if (!command && commands.has(token)) command = token
  else words.push(token)
}

if (!command) fail('invalid', 'command', '需要 init、publish 或 inspect')
const library = flags.get('--library')
if (typeof library !== 'string') fail('invalid', 'library', '需要 --library')

try {
  if (command === 'init') {
    if (!flags.has('--local') && !flags.has('--public-sample')) fail('invalid', 'local', '本地演练需要 --local 或 --public-sample')
    initLibrary(library, flags.has('--public-sample') ? 'public' : 'private')
    emit({ status: 'local', remoteVerified: false, message: '已初始化本地演练书库，未连接远端' }, 0)
  }
  const store = new FileLibrary(library)
  if (command === 'inspect') {
    const id = flags.get('--id')
    if (typeof id !== 'string') fail('invalid', 'id', '需要 --id')
    const raw = store.read(`books/${id}.json`)
    if (!raw) emit({ status: 'invalid', remoteVerified: false, code: 'missing', message: '没有这一篇' }, 4)
    const meta = JSON.parse(new TextDecoder().decode(raw)) as Publication
    emit({
      status: 'local',
      remoteVerified: false,
      itemId: meta.id,
      revision: meta.revision,
      title: meta.title,
      format: meta.format,
      sha256: meta.sha256,
      kind: meta.kind,
      workId: meta.workId,
    }, 0)
  }
  const file = words[0]
  if (!file) fail('invalid', 'file', '需要正文文件')
  const body = readRegularFile(file)
  const meta = await buildMeta(body, file)
  const expected = flags.get('--expected-revision')
  const result = await publish(store, {
    meta,
    body,
    expectedRevision: typeof expected === 'string' ? Number(expected) : undefined,
    push: flags.has('--push'),
    remoteDown: true,
    targetId: store.meta.boundTarget,
  }, flags.has('--dry-run'))
  const exit = result.status === 'pending' ? 2 : result.status === 'conflict' ? 3 : result.status === 'invalid' || result.status === 'denied' ? 4 : 0
  emit({ ...result }, exit)
} catch (error) {
  const coded = error as { code?: string; message?: string }
  fail(coded.code === 'denied' ? 'denied' : 'invalid', coded.code || 'invalid', coded.message || '失败')
}

async function buildMeta(body: Uint8Array, file: string): Promise<Publication> {
  const metaFlag = flags.get('--meta')
  if (typeof metaFlag === 'string') {
    const raw = JSON.parse(new TextDecoder().decode(readRegularFile(metaFlag))) as Publication
    return raw
  }
  const id = flags.get('--id')
  if (typeof id !== 'string') fail('invalid', 'meta', '需要 --meta 或 --id')
  const ext = path.extname(file).slice(1) as Format
  if (!['html', 'md', 'txt', 'epub', 'pdf'].includes(ext)) fail('invalid', 'format', '不支持的扩展名')
  return {
    schemaVersion: 1,
    id,
    revision: 1,
    kind: 'single',
    workId: id,
    workTitle: id,
    title: id,
    agent: 'cli',
    date: todayShanghai(),
    format: ext,
    presentation: 'book',
    cover: { type: 'template' },
    sha256: await sha256(body),
  }
}

void fs
void encodeUtf8
