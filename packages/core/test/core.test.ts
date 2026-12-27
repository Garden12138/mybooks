import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { FileLibrary, initLibrary, readRegularFile } from '../src/fs-library.ts'
import { openEpub } from '../src/epub.ts'
import { extractQuiz, migrateLocator, sanitizeHtml } from '../src/html.ts'
import { importLegacy, mergeLegacy } from '../src/legacy.ts'
import { placeOnRow } from '../src/layout.ts'
import { assessWrite, canPublishWithoutMemory, handoffQuestion, importAnswer, redact, topicsFrom } from '../src/policy.ts'
import { emptyPrivateLibrary, publish, type PublishResult } from '../src/publish.ts'
import { assessSnapshot } from '../src/publish.ts'
import { agreedProgress, applyEvents, emptySync, outgoing, type SyncEvent } from '../src/sync.ts'
import { sha256 } from '../src/bytes.ts'

const fixture = path.resolve('apps/reader/public/fixtures')

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message)
}

async function loadPub(id: string) {
  const body = readRegularFile(path.join(fixture, 'library/books', `${id}.html`.includes(id) ? findBody(id) : id))
  return body
}

function findBody(id: string): string {
  const dir = path.join(fixture, 'library/books')
  const name = fs.readdirSync(dir).find((item) => item.startsWith(`${id}.`) && !item.endsWith('.json'))
  if (!name) throw new Error(`missing ${id}`)
  return path.join(dir, name)
}

async function publishFixture(id: string, expectedRevision?: number): Promise<{ result: PublishResult; lib: ReturnType<typeof emptyPrivateLibrary> }> {
  const lib = emptyPrivateLibrary()
  const result = await publishFile(lib, id, expectedRevision)
  return { result, lib }
}

async function publishFile(lib: ReturnType<typeof emptyPrivateLibrary> | FileLibrary, id: string, expectedRevision?: number) {
  const bodyPath = findBody(id)
  const meta = JSON.parse(fs.readFileSync(path.join(fixture, 'library/books', `${id}.json`), 'utf8'))
  const body = readRegularFile(bodyPath)
  return publish(lib, { meta, body, expectedRevision })
}

const tests: [string, () => Promise<void>][] = []
function test(name: string, fn: () => Promise<void>) {
  tests.push([name, fn])
}

test('same article publishes once', async () => {
  const lib = emptyPrivateLibrary()
  const first = await publishFile(lib, 'demo-day-01')
  const second = await publishFile(lib, 'demo-day-01')
  assert(first.status === 'local' && first.revision === 1, JSON.stringify(first))
  assert(second.status === 'unchanged' && second.revision === 1, JSON.stringify(second))
  assert(lib.list('books/').filter((name) => name.includes('demo-day-01') && !name.endsWith('.json')).length === 1, 'one body')
})

test('revision keeps id and stale revision conflicts', async () => {
  const lib = emptyPrivateLibrary()
  await publishFile(lib, 'demo-day-01')
  const meta = JSON.parse(fs.readFileSync(path.join(fixture, 'library/books/demo-day-01.json'), 'utf8'))
  const body = encode('修订后的正文，仍是同一期。')
  meta.title = '合上书，还记得什么？（修订）'
  meta.sha256 = await sha256(body)
  const stale = await publish(lib, { meta, body, expectedRevision: 9 })
  assert(stale.status === 'conflict', JSON.stringify(stale))
  const fresh = await publish(lib, { meta, body, expectedRevision: 1 })
  assert(fresh.status === 'local' && fresh.revision === 2 && fresh.itemId === 'demo-day-01', JSON.stringify(fresh))
  const again = await publish(lib, { meta: { ...meta, revision: 2 }, body })
  assert(again.status === 'unchanged' && again.revision === 2, JSON.stringify(again))
})

test('public and unknown targets refuse private writes', async () => {
  for (const visibility of ['public', 'unknown'] as const) {
    const lib = emptyPrivateLibrary()
    lib.meta.visibility = visibility
    lib.meta.writable = false
    const result = await publishFile(lib, 'demo-notes')
    assert(result.status === 'denied', JSON.stringify(result))
  }
})

test('file library init, publish, symlink and forbidden repo', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mybooks-lib-'))
  initLibrary(root, 'private')
  const lib = new FileLibrary(root)
  const first = await publishFile(lib, 'demo-day-01')
  const second = await publishFile(lib, 'demo-day-01')
  assert(first.status === 'local' && second.status === 'unchanged', `${first.status} ${second.status}`)
  const link = path.join(root, 'link.json')
  fs.symlinkSync(path.join(fixture, 'library/books/demo-day-02.json'), link)
  let threw = false
  try {
    readRegularFile(link)
  } catch {
    threw = true
  }
  assert(threw, 'symlink should fail')
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'mybooks-guard-'))
  const banned = path.join(parent, 'mybooks-library')
  fs.mkdirSync(banned)
  let bannedError = false
  try {
    initLibrary(banned, 'private')
  } catch {
    bannedError = true
  }
  assert(bannedError, 'data repo name must be refused')
})

test('moving a newspaper does not reorder neighbors', async () => {
  const layout = [
    { binding: 'work:demo-daily', row: 1, x: 0.2, style: 'cover' as const },
    { binding: 'item:demo-day-01', row: 2, x: 0.52, style: 'newspaper' as const },
    { binding: 'work:demo-journal', row: 3, x: 0.31, style: 'spine' as const },
  ]
  const moved = placeOnRow(layout, 'item:demo-day-01', 3, 0.7, 3)
  assert(moved.ok, moved.message || '')
  const paper = moved.next.find((item) => item.binding === 'item:demo-day-01')
  const journal = moved.next.find((item) => item.binding === 'work:demo-journal')
  const daily = moved.next.find((item) => item.binding === 'work:demo-daily')
  assert(paper?.row === 3, 'paper row')
  assert(journal?.row === 3 && journal.x === 0.31, 'journal stays')
  assert(daily?.x === 0.2 && daily.row === 1, 'daily stays')
  const crowded = [
    { binding: 'a', row: 1, x: 0, style: 'spine' as const },
    { binding: 'b', row: 1, x: 0.15, style: 'spine' as const },
    { binding: 'c', row: 1, x: 0.3, style: 'spine' as const },
    { binding: 'd', row: 1, x: 0.45, style: 'spine' as const },
    { binding: 'e', row: 1, x: 0.6, style: 'spine' as const },
    { binding: 'f', row: 1, x: 0.75, style: 'spine' as const },
    { binding: 'g', row: 1, x: 0.9, style: 'spine' as const },
    { binding: 'h', row: 2, x: 0.1, style: 'spine' as const },
  ]
  const stuck = placeOnRow(crowded, 'h', 1, 0.5, 2)
  assert(!stuck.ok && stuck.next.find((item) => item.binding === 'h')?.row === 2, 'full row restores')
})

test('device batches converge to 36 percent', async () => {
  const phone = JSON.parse(fs.readFileSync(path.join(fixture, 'device/phone.json'), 'utf8')).events as SyncEvent[]
  const mac = JSON.parse(fs.readFileSync(path.join(fixture, 'device/mac.json'), 'utf8')).events as SyncEvent[]
  const choice = JSON.parse(fs.readFileSync(path.join(fixture, 'device/choice.json'), 'utf8')).events as SyncEvent[]
  const forward = applyEvents(emptySync(), [...phone, ...mac, ...choice])
  const agreed = agreedProgress(forward, 'demo-day-01')
  assert(agreed.kind === 'one' && agreed.head.percent === 36 && agreed.head.blockId === 'recall', JSON.stringify(agreed))
  const reverse = applyEvents(emptySync(), [...choice, ...mac, ...phone])
  const agreedReverse = agreedProgress(reverse, 'demo-day-01')
  assert(agreedReverse.kind === 'one' && agreedReverse.head.percent === 36, JSON.stringify(agreedReverse))
  const duplicated = applyEvents(forward, choice)
  assert(agreedProgress(duplicated, 'demo-day-01').kind === 'one', 'duplicate event')
  assert((agreedProgress(duplicated, 'demo-day-01') as { head: { percent: number } }).head.percent === 36, 'still 36')
  const split = applyEvents(emptySync(), [...phone, ...mac])
  assert(agreedProgress(split, 'demo-day-01').kind === 'split', 'concurrent positions stay')
})

test('legacy import is idempotent and namespace checked', async () => {
  const raw = JSON.parse(fs.readFileSync(path.join(fixture, 'legacy/reading.json'), 'utf8'))
  const known = new Set(['example-1'])
  const once = importLegacy(raw, { expectedSource: raw.source, knownIds: known })
  assert(once.ok && once.applied.progress['example-1'].pct === 36, 'progress')
  assert(once.ok && once.applied.favorites.includes('example-1') && once.applied.pins.includes('example-1'), 'marks')
  const twice = importLegacy(raw, { expectedSource: raw.source, knownIds: known })
  assert(twice.ok, 'second import')
  const merged = mergeLegacy(once.applied, twice.applied)
  assert(merged.favorites.length === 1 && merged.progress['example-1'].pct === 36, 'idempotent')
  const wrong = importLegacy(raw, { expectedSource: 'other', knownIds: known })
  assert(!wrong.ok, 'namespace')
  const unknown = importLegacy(raw, { expectedSource: raw.source, knownIds: new Set() })
  assert(unknown.ok && unknown.applied.suspended.length > 0, 'suspended')
})

test('html sandbox strips active content and keeps the quiz', async () => {
  const dirty = `<article><p id="color">车身是哪两种颜色？</p><script>window.__pwn=1</script><img src=x onerror="alert(1)"><a href="javascript:alert(1)">x</a><iframe src="https://example.invalid"></iframe><form action="https://example.invalid"><input></form><div style="background:url(https://example.invalid/a.png)">t</div></article>`
  const clean = sanitizeHtml(dirty)
  assert(!/script|iframe|onerror|javascript:|form|input/i.test(clean), clean)
  assert(!/href="https?:/i.test(clean), clean)
  assert(clean.includes('id="color"'), 'keep paragraph')
  const sample = fs.readFileSync(path.join(fixture, 'library/books/demo-day-01.html'), 'utf8')
  const quiz = extractQuiz(sample)
  assert(quiz?.options[0] === '黄和绿' && quiz.correct === 1, JSON.stringify(quiz))
  const moved = migrateLocator({ blockId: 'missing', offset: 0, percent: 40 }, [{ id: 'recall', text: '车身是哪两种颜色？' }], '车身是哪两种颜色？', 2)
  assert(moved.blockId === 'recall' && !moved.approx, 'unique context')
  const ambiguous = migrateLocator({ blockId: 'missing', offset: 0, percent: 40 }, [{ id: 'a', text: '车身' }, { id: 'b', text: '车身' }], '车身', 2)
  assert(ambiguous.approx, 'approximate')
})

test('epub opens chapters and rejects encryption', async () => {
  const opened = openEpub(readRegularFile(path.join(fixture, 'library/books/demo-sea.epub')))
  assert(!opened.error && opened.chapters.length >= 2, opened.error || String(opened.chapters.length))
  assert(opened.chapters.every((chapter) => !chapter.html.includes('<script')), 'no script')
  const { zipSync } = await import('fflate')
  const encrypted = zipSync({ 'META-INF/encryption.xml': new TextEncoder().encode('<e/>'), 'META-INF/container.xml': new TextEncoder().encode('<c full-path="x.opf"/>') })
  const refused = openEpub(encrypted)
  assert(refused.error?.includes('DRM'), refused.error || 'expected drm error')
})

test('github gate redacts secrets and memory stays local', async () => {
  assert(!assessWrite({ visibility: 'public', id: 'a', branch: 'main', tokenPresent: true, expectedId: 'a', expectedBranch: 'main' }).ok, 'public')
  assert(!assessWrite({ visibility: 'unknown', id: 'a', branch: 'main', tokenPresent: true, expectedId: 'a', expectedBranch: 'main' }).ok, 'unknown')
  assert(!assessWrite({ visibility: 'private', id: 'a', branch: 'main', tokenPresent: false, expectedId: 'a', expectedBranch: 'main' }).ok, 'no token')
  const ready = assessWrite({ visibility: 'private', id: 'a', branch: 'main', tokenPresent: true, expectedId: 'a', expectedBranch: 'main' })
  assert(ready.ok, ready.message)
  assert(!redact('Bearer ghp_abcdefghijklmnopqrstuvwxyz').includes('ghp_'), redact('Bearer ghp_abcdefghijklmnopqrstuvwxyz'))
  const handed = handoffQuestion({ id: 'q-demo-001', articleId: 'demo-day-01', prompt: '为什么', status: 'draft', mastery: 'unknown', consent: false })
  assert(handed.upload === false && handed.question.mastery === 'unknown', 'handoff')
  const imported = importAnswer([], { ...handed.question, status: 'answered', consent: true, prompt: '为什么' })
  assert(imported.questions[0].mastery === 'unknown', 'no evidence')
  const again = importAnswer(imported.questions, imported.questions[0])
  assert(again.questions.length === 1, 'dedupe')
  assert(topicsFrom(imported.questions).length === 1, 'topic')
  assert(canPublishWithoutMemory(), 'publish without memory')
  assert(outgoing([{ eventId: '1', deviceId: 'a', seq: 1, itemId: 'x', parents: [], op: 'layout.set', occurredAt: '', payload: {} }], { progress: true, layout: false, content: true }).length === 0, 'layout stays local')
  const snap = assessSnapshot({ truncated: true, files: [] })
  assert(!snap.ok, snap.message)
})

let failed = 0
for (const [name, fn] of tests) {
  try {
    await fn()
    console.log(`PASS ${name}`)
  } catch (error) {
    failed += 1
    console.error(`FAIL ${name}`)
    console.error(error)
  }
}
if (failed) process.exit(1)
console.log(`ok ${tests.length}`)

function encode(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

void loadPub
