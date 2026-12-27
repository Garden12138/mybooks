import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { sha256 } from '@core/bytes.ts'
import { importLegacy, mergeLegacy, type LegacyApplied } from '@core/legacy.ts'
import { cloneLayout, type Placement } from '@core/layout.ts'
import { emptyPrivateLibrary, publish } from '@core/publish.ts'
import { agreedProgress, applyEvents, emptySync, type SyncEvent } from '@core/sync.ts'
import type { Publication } from '@core/validate.ts'
import { encodeUtf8 } from '@core/bytes.ts'
import { initialPlacements } from './scene'

export type ShelfStyle = 'minimal' | 'skeuo' | 'canvas' | 'library'
export type ThemeName = 'tokyo' | 'twilight' | 'midnight'
export type ReadMode = 'html' | 'paper' | 'minimal' | 'room'
export type Zone = 'shelf' | 'desk' | 'window'
export type Item = { meta: Publication; bytes: Uint8Array }

export type AppState = {
  version: 1
  choice: null | 'demo' | 'created' | 'connected'
  libraryName: string
  simulated: boolean
  visibility: 'public' | 'private' | 'unknown'
  writable: boolean
  items: Item[]
  layouts: Record<ShelfStyle, Placement[]>
  positions: Record<string, { blockId: string; offset: number; percent: number; revision: number; approx?: boolean }>
  marks: { id: string; itemId: string; blockId: string; quote: string; kind: 'highlight' | 'bookmark' }[]
  favorites: string[]
  pins: string[]
  groups: Record<string, string>
  inboxUnseen: string[]
  started: string[]
  deskId: string | null
  settings: {
    theme: ThemeName
    shelfStyle: ShelfStyle
    reducedMotion: boolean
    offline: boolean
    sync: { content: boolean; progress: boolean; layout: boolean; prefs: boolean }
    memoryConsent: boolean
    agent: string
    customAgent: string
    fontScale: number
    modeByItem: Record<string, ReadMode>
    lastSyncAt: string | null
  }
  questions: { id: string; articleId: string; prompt: string; quote: string; status: 'draft' | 'handed_off' | 'answered'; mastery: 'unknown'; consent: boolean }[]
  outbox: { id: string; op: string; itemId: string }[]
  pending: null | { id: string; meta: Publication; bytes: Uint8Array }
  simRepos: { owner: string; name: string; memory?: string }[]
  suspended: { id: string; reason: string }[]
  feedback: Record<string, string>
  legacy: LegacyApplied | null
}

type Ui = {
  ready: boolean
  storage: string
  letter: boolean
  noticed: string[]
  zone: Zone
  route: 'study' | 'shelf' | 'read' | 'settings'
  readId: string | null
  toast: string
  search: boolean
  query: string
  arrange: boolean
  dragging: boolean
  draft: Placement[] | null
  undo: Placement[][]
  lab: string
  notebook: boolean
  chooser: Item[] | null
}

const styles: ShelfStyle[] = ['minimal', 'skeuo', 'canvas', 'library']

function seed(style: ShelfStyle): Placement[] {
  const base = initialPlacements.map((item) => ({ ...item }))
  if (style !== 'canvas') return base
  return base.map((item, index) => ({
    ...item,
    canvas: { x: 0.1 + index * 0.24, y: 0.16 + (item.row - 1) * 0.02, w: 0.18, h: 0.22, r: 0 },
  }))
}

function blank(): AppState {
  return {
    version: 1,
    choice: null,
    libraryName: '私人书房',
    simulated: true,
    visibility: 'private',
    writable: false,
    items: [],
    layouts: { minimal: [], skeuo: [], canvas: [], library: [] },
    positions: {},
    marks: [],
    favorites: [],
    pins: [],
    groups: {},
    inboxUnseen: [],
    started: [],
    deskId: null,
    settings: {
      theme: 'tokyo',
      shelfStyle: 'library',
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      offline: false,
      sync: { content: true, progress: true, layout: false, prefs: false },
      memoryConsent: false,
      agent: 'Grok',
      customAgent: '',
      fontScale: 18,
      modeByItem: {},
      lastSyncAt: null,
    },
    questions: [],
    outbox: [],
    pending: null,
    simRepos: [],
    suspended: [],
    feedback: {},
    legacy: null,
  }
}

async function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('mybooks', 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('kv')) request.result.createObjectStore('kv')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function idbGet(): Promise<AppState | null> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const request = db.transaction('kv', 'readonly').objectStore('kv').get('state')
    request.onsuccess = () => resolve((request.result as AppState | undefined) ?? null)
    request.onerror = () => reject(request.error)
  })
}

async function idbSet(state: AppState): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const request = db.transaction('kv', 'readwrite').objectStore('kv').put(state, 'state')
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
  })
}

async function fetchBytes(rel: string): Promise<Uint8Array> {
  const response = await fetch(new URL(rel, document.baseURI))
  if (!response.ok) throw new Error(`打不开 ${rel}`)
  return new Uint8Array(await response.arrayBuffer())
}

function libraryFrom(items: Item[]) {
  const lib = emptyPrivateLibrary()
  for (const item of items) {
    lib.files.set(`books/${item.meta.id}.${item.meta.format}`, item.bytes)
    lib.files.set(`books/${item.meta.id}.json`, encodeUtf8(JSON.stringify(item.meta)))
  }
  return lib
}

const DEMO_FILES: [string, string][] = [
  ['demo-day-01.html', 'demo-day-01.json'],
  ['demo-journal-01.md', 'demo-journal-01.json'],
  ['demo-journal-02.md', 'demo-journal-02.json'],
  ['demo-notes.txt', 'demo-notes.json'],
  ['demo-sea.epub', 'demo-sea.json'],
  ['demo-window.pdf', 'demo-window.json'],
]

async function loadListed(files: [string, string][]): Promise<Item[]> {
  const items: Item[] = []
  for (const [bodyName, metaName] of files) {
    const body = await fetchBytes(`fixtures/library/books/${bodyName}`)
    const meta = JSON.parse(new TextDecoder().decode(await fetchBytes(`fixtures/library/books/${metaName}`))) as Publication
    const digest = await sha256(body)
    if (digest !== meta.sha256) throw new Error(`${meta.id} 摘要不符，已停止装入`)
    items.push({ meta, bytes: body })
  }
  return items
}

const StoreContext = createContext<StoreApi | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(() => blank())
  const [ui, setUi] = useState<Ui>({
    ready: false,
    storage: 'idb',
    letter: false,
    noticed: [],
    zone: 'desk',
    route: 'study',
    readId: null,
    toast: '',
    search: false,
    query: '',
    arrange: false,
    dragging: false,
    draft: null,
    undo: [],
    lab: '',
    notebook: false,
    chooser: null,
  })
  const ref = useRef(state)
  ref.current = state
  const uiRef = useRef(ui)
  uiRef.current = ui
  const hydrated = useRef(false)
  const busy = useRef(false)

  useEffect(() => {
    let cancel = false
    idbGet()
      .then((saved) => {
        if (cancel) return
        if (saved?.version === 1 && Array.isArray(saved.items)) {
          ref.current = saved
          setState(saved)
        }
        hydrated.current = true
        setUi((current) => ({ ...current, ready: true, storage: 'idb' }))
      })
      .catch(() => {
        hydrated.current = true
        setUi((current) => ({ ...current, ready: true, storage: 'memory', toast: '这个浏览器不能保存书房，刷新后会回到欢迎信' }))
      })
    return () => {
      cancel = true
    }
  }, [])

  function toast(message: string) {
    setUi((current) => ({ ...current, toast: message }))
    window.setTimeout(() => setUi((current) => (current.toast === message ? { ...current, toast: '' } : current)), 3200)
  }

  function update(recipe: (current: AppState) => AppState, note?: string) {
    const next = recipe(ref.current)
    ref.current = next
    setState(next)
    if (hydrated.current && uiRef.current.storage !== 'memory') void idbSet(next).catch(() => toast('保存失败，请再试一次'))
    if (note) toast(note)
    return next
  }

  const api = useMemo<StoreApi>(() => {
    const savedLayout = () => ref.current.layouts[ref.current.settings.shelfStyle] ?? []
    const shownLayout = () => uiRef.current.draft ?? savedLayout()
    return {
      state: ref.current,
      ui,
      toast,
      setZone: (zone) => setUi((current) => ({ ...current, zone })),
      setRoute: (route) => setUi((current) => ({ ...current, route, letter: route === 'study' ? current.letter : false })),
      openRead: (id) => {
        update((current) => ({ ...current, started: current.started.includes(id) ? current.started : [...current.started, id], deskId: id }))
        setUi((current) => ({ ...current, route: 'read', readId: id, letter: false, chooser: null }))
      },
      openBinding: (binding) => {
        const items = binding.startsWith('item:')
          ? ref.current.items.filter((item) => item.meta.id === binding.slice(5))
          : ref.current.items.filter((item) => item.meta.workId === binding.slice(5)).sort((a, b) => (a.meta.position ?? 0) - (b.meta.position ?? 0))
        if (items.length === 1) {
          update((current) => ({ ...current, started: current.started.includes(items[0].meta.id) ? current.started : [...current.started, items[0].meta.id], deskId: items[0].meta.id }))
          setUi((current) => ({ ...current, route: 'read', readId: items[0].meta.id, chooser: null }))
        } else if (items.length > 1) setUi((current) => ({ ...current, chooser: items }))
        else toast('这本还没有正文')
      },
      openLetter: () => {
        const noticed = ref.current.inboxUnseen
        update((current) => ({ ...current, inboxUnseen: [] }))
        setUi((current) => ({ ...current, letter: true, noticed }))
      },
      closeLetter: () => setUi((current) => ({ ...current, letter: false })),
      openSearch: (search) => setUi((current) => ({ ...current, search, query: search ? current.query : '' })),
      setQuery: (query) => setUi((current) => ({ ...current, query })),
      toggleNotebook: (notebook) => setUi((current) => ({ ...current, notebook })),
      closeChooser: () => setUi((current) => ({ ...current, chooser: null })),
      setDragging: (dragging) => setUi((current) => ({ ...current, dragging })),
      beginArrange: () => setUi((current) => (current.arrange ? { ...current, route: 'shelf' } : { ...current, arrange: true, route: 'shelf', draft: cloneLayout(savedLayout()), undo: [cloneLayout(savedLayout())] })),
      liveLayout: (draft) => setUi((current) => ({ ...current, draft })),
      dropLayout: (draft) => setUi((current) => ({ ...current, draft, undo: [...current.undo, cloneLayout(draft)] })),
      undoLayout: () => setUi((current) => {
        if (current.undo.length <= 1) return current
        const undo = current.undo.slice(0, -1)
        return { ...current, undo, draft: cloneLayout(undo[undo.length - 1]) }
      }),
      cancelArrange: () => setUi((current) => ({ ...current, arrange: false, dragging: false, draft: null, undo: [] })),
      completeArrange: () => {
        const draft = uiRef.current.draft
        if (draft) {
          const style = ref.current.settings.shelfStyle
          update((current) => ({ ...current, layouts: { ...current.layouts, [style]: cloneLayout(draft) } }), '书柜位置已保存在这台设备')
        }
        setUi((current) => ({ ...current, arrange: false, dragging: false, draft: null, undo: [] }))
      },
      removePlacement: (binding) => {
        const style = ref.current.settings.shelfStyle
        update((current) => ({
          ...current,
          layouts: { ...current.layouts, [style]: current.layouts[style].filter((item) => item.binding !== binding) },
        }), '已从这一层取下，书目还在')
        setUi((current) => ({ ...current, draft: null, undo: [] }))
      },
      cycleDesk: () => {
        const items = ref.current.items
        if (!items.length) return
        const index = Math.max(0, items.findIndex((item) => item.meta.id === ref.current.deskId))
        const next = items[(index + 1) % items.length]
        update((current) => ({ ...current, deskId: next.meta.id }), next.meta.title)
      },
      patchSettings: (partial) => update((current) => ({ ...current, settings: { ...current.settings, ...partial } })),
      setStyle: (shelfStyle) => update((current) => ({ ...current, settings: { ...current.settings, shelfStyle } })),
      savePosition: (itemId, position) => update((current) => {
        const next = { ...current, positions: { ...current.positions, [itemId]: position } }
        if (current.settings.sync.progress && current.writable && !current.settings.offline) {
          next.outbox = [...current.outbox, { id: `p${Date.now()}`, op: 'progress.set', itemId }]
        }
        return next
      }),
      addMark: (mark) => update((current) => ({ ...current, marks: [...current.marks.filter((item) => item.id !== mark.id), mark] })),
      toggleFavorite: (itemId) => update((current) => ({
        ...current,
        favorites: current.favorites.includes(itemId) ? current.favorites.filter((id) => id !== itemId) : [...current.favorites, itemId],
      })),
      ask: (question) => update((current) => ({ ...current, questions: [...current.questions, { ...question, status: 'handed_off', mastery: 'unknown', consent: current.settings.memoryConsent }] }), currentRefMessage()),
      clearQuestions: () => update((current) => ({ ...current, questions: [] }), '已清除本机待交接的问题'),
      acceptPending: () => {
        const pending = ref.current.pending
        if (!pending) return
        update((current) => ({
          ...current,
          pending: null,
          items: current.items.map((item) => (item.meta.id === pending.id ? { meta: pending.meta, bytes: pending.bytes } : item)),
          positions: current.positions[pending.id]
            ? { ...current.positions, [pending.id]: { ...current.positions[pending.id], revision: pending.meta.revision } }
            : current.positions,
        }), '已换上新版本，阅读位置仍留在原段')
      },
      chooseDemo: async () => {
        if (busy.current) return
        if (ref.current.choice === 'demo' && ref.current.items.some((item) => item.meta.id === 'demo-day-01')) {
          setUi((current) => ({ ...current, letter: false }))
          toast('示例书房已在，没有创建第二份')
          return
        }
        busy.current = true
        try {
          const items = await loadListed(DEMO_FILES)
          const layouts = Object.fromEntries(styles.map((style) => [style, seed(style)])) as AppState['layouts']
          update((current) => ({
            ...current,
            choice: 'demo',
            libraryName: '示例书房',
            simulated: true,
            visibility: 'private',
            writable: true,
            items,
            layouts,
            deskId: 'demo-day-01',
            inboxUnseen: ['demo-day-01'],
          }))
          setUi((current) => ({ ...current, letter: false, zone: 'desk', route: 'study' }))
          toast('已进入示例书房。内容只在本机，不会上传')
        } catch (error) {
          toast((error as Error).message)
        } finally {
          busy.current = false
        }
      },
      confirmCreate: (input) => {
        if (ref.current.settings.offline) {
          toast('现在没有网络，没有创建。欢迎信还在')
          return
        }
        const owner = input.owner.trim()
        const repo = input.repo.trim()
        if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
          toast('所有者和仓库名只使用字母、数字、点、下划线和短横线')
          return
        }
        if (ref.current.simRepos.some((item) => item.owner === owner && item.name === repo)) {
          toast('已有同名目标。可以改为连接，或另选名称')
          return
        }
        update((current) => ({
          ...current,
          choice: 'created',
          libraryName: `${owner}/${repo}`,
          simulated: true,
          visibility: 'private',
          writable: true,
          items: [],
          layouts: { minimal: [], skeuo: [], canvas: [], library: [] },
          deskId: null,
          inboxUnseen: [],
          simRepos: [...current.simRepos, { owner, name: repo, memory: input.memory.trim() || undefined }],
        }))
        setUi((current) => ({ ...current, letter: false }))
        toast(`已在本机模拟私有库 ${owner}/${repo}。没有连接 GitHub`)
      },
      connectSample: async () => {
        try {
          const items = await loadListed(DEMO_FILES)
          update((current) => ({
            ...current,
            choice: 'connected',
            libraryName: '公开样例（只读）',
            simulated: true,
            visibility: 'public',
            writable: false,
            items,
            layouts: Object.fromEntries(styles.map((style) => [style, seed(style)])) as AppState['layouts'],
            deskId: 'demo-day-01',
            inboxUnseen: ['demo-day-01'],
          }))
          setUi((current) => ({ ...current, letter: false }))
          toast('已连接本地公开样例，只能阅读')
        } catch (error) {
          toast((error as Error).message)
        }
      },
      refuseRemote: (url: string) => {
        if (url.trim()) toast('未授权，不会访问这个地址。可以改用本机文件夹或公开样例')
      },
      connectFiles: async (files: File[]) => {
        const pairs = new Map<string, { body?: File; meta?: File }>()
        for (const file of files) {
          const rel = file.webkitRelativePath || file.name
          if (rel.split('/').some((part) => part === '..' || part === '')) continue
          const base = rel.split('/').pop() ?? ''
          const dot = base.lastIndexOf('.')
          if (dot < 1) continue
          const id = base.slice(0, dot)
          const ext = base.slice(dot + 1)
          const slot = pairs.get(id) ?? {}
          if (ext === 'json') slot.meta = file
          else slot.body = file
          pairs.set(id, slot)
        }
        const items: Item[] = []
        for (const [id, pair] of pairs) {
          if (!pair.body || !pair.meta) continue
          const body = new Uint8Array(await pair.body.arrayBuffer())
          const meta = JSON.parse(await pair.meta.text()) as Publication
          if (meta.id !== id) continue
          const digest = await sha256(body)
          if (digest !== meta.sha256) {
            toast(`${id} 摘要不符，已跳过`)
            continue
          }
          items.push({ meta, bytes: body })
        }
        if (!items.length) {
          toast('这个文件夹里没有可阅读的书，或还是空库')
          return
        }
        update((current) => ({
          ...current,
          choice: 'connected',
          libraryName: '本机文件夹',
          simulated: true,
          visibility: 'private',
          writable: true,
          items,
          deskId: items[0].meta.id,
          layouts: Object.fromEntries(styles.map((style) => [style, []])) as AppState['layouts'],
        }))
        setUi((current) => ({ ...current, letter: false }))
        toast(`已读入 ${items.length} 篇。这是本机文件夹，不是 GitHub`)
      },
      deliver: (id) => deliverItem(id, false),
      reviseCurrent: () => deliverItem('demo-day-01', true),
      brokenUpdate: () => toast('校验没有通过，半篇不会替换。你仍可以读上一版'),
      importLegacyBundled: async () => {
        const raw = JSON.parse(new TextDecoder().decode(await fetchBytes('fixtures/legacy/reading.json')))
        const body = await fetchBytes('fixtures/legacy/books/example-1.html')
        const side = JSON.parse(new TextDecoder().decode(await fetchBytes('fixtures/legacy/books/example-1.json'))) as { title: string; summary: string; topic: string; agent: string; date: string }
        const known = new Set(['example-1', ...ref.current.items.map((item) => item.meta.id)])
        const result = importLegacy(raw, { expectedSource: 'reader-demo/mybooks-library@main', knownIds: known })
        if (!result.ok) {
          toast(result.message)
          return
        }
        const meta: Publication = {
          schemaVersion: 1,
          id: 'example-1',
          revision: 1,
          kind: 'single',
          workId: 'example-1',
          workTitle: side.title,
          title: side.title,
          summary: side.summary,
          topic: side.topic,
          agent: side.agent,
          date: side.date,
          format: 'html',
          presentation: 'book',
          cover: { type: 'template' },
          sha256: await sha256(body),
        }
        update((current) => ({
          ...current,
          items: current.items.some((item) => item.meta.id === 'example-1') ? current.items : [...current.items, { meta, bytes: body }],
          positions: { ...current.positions, 'example-1': { blockId: 'checkpoint', offset: 0, percent: result.applied.progress['example-1']?.pct ?? 0, revision: 1 } },
          favorites: [...new Set([...current.favorites, ...result.applied.favorites])],
          pins: [...new Set([...current.pins, ...result.applied.pins])],
          groups: { ...current.groups, ...result.applied.groups },
          feedback: { ...current.feedback, ...result.applied.feedback },
          legacy: current.legacy ? mergeLegacy(current.legacy, result.applied) : result.applied,
          suspended: result.applied.suspended,
        }), '已导入虚构旧记录：进度 36%，收藏和置顶还在。反馈没有进入记忆库')
      },
      importLegacyText: (text: string) => {
        let raw: unknown
        try {
          raw = JSON.parse(text)
        } catch {
          toast('这不是可读的旧版记录')
          return
        }
        const result = importLegacy(raw, { expectedSource: 'reader-demo/mybooks-library@main', knownIds: new Set(ref.current.items.map((item) => item.meta.id)) })
        if (!result.ok) {
          toast(result.message)
          return
        }
        update((current) => ({
          ...current,
          legacy: current.legacy ? mergeLegacy(current.legacy, result.applied) : result.applied,
          favorites: [...new Set([...current.favorites, ...result.applied.favorites])],
          pins: [...new Set([...current.pins, ...result.applied.pins])],
          suspended: result.applied.suspended,
        }), '已合并一份旧记录')
      },
      runLab: async () => {
        const readEvents = async (name: string) => JSON.parse(new TextDecoder().decode(await fetchBytes(`fixtures/device/${name}.json`))).events as SyncEvent[]
        const phone = await readEvents('phone')
        const mac = await readEvents('mac')
        const choice = await readEvents('choice')
        const forward = agreedProgress(applyEvents(emptySync(), [...phone, ...mac, ...choice]), 'demo-day-01')
        const split = agreedProgress(applyEvents(emptySync(), [...phone, ...mac]), 'demo-day-01')
        const reverse = agreedProgress(applyEvents(emptySync(), [...choice, ...mac, ...phone]), 'demo-day-01')
        const line = [
          split.kind === 'split' ? `并发时保留两处：${split.heads.map((head) => `${head.deviceId} ${head.percent}%`).join(' / ')}` : '并发结果异常',
          forward.kind === 'one' ? `选择后为 ${forward.head.percent}% · ${forward.head.blockId}` : '选择结果异常',
          reverse.kind === 'one' ? `逆序重放仍是 ${reverse.head.percent}%` : '逆序异常',
          '主题和书柜没有写入这批事件。记忆保持关闭。',
        ].join('。')
        setUi((current) => ({ ...current, lab: line }))
      },
      syncNow: () => {
        if (ref.current.settings.offline) {
          toast(`网络不可用。上次成功：${ref.current.settings.lastSyncAt ?? '从未'}。未同步 ${ref.current.outbox.length}。本机内容还在`)
          return
        }
        if (ref.current.visibility !== 'private' || !ref.current.writable) {
          toast('没有可写的私有目标，进度只留在本机')
          return
        }
        update((current) => ({ ...current, outbox: [], settings: { ...current.settings, lastSyncAt: new Date().toISOString() } }), '这是本地模拟同步，没有访问 GitHub')
      },
      applyTemplate: (raw: string) => {
        const parsed = JSON.parse(raw) as { shelfStyle?: ShelfStyle; placements?: Placement[] }
        if (!parsed.shelfStyle || !Array.isArray(parsed.placements)) {
          toast('模板不完整')
          return
        }
        update((current) => ({
          ...current,
          layouts: { ...current.layouts, [parsed.shelfStyle as ShelfStyle]: parsed.placements as Placement[] },
        }), '已复制定稿。同步开关没有被打开')
      },
      disconnect: () => update((current) => ({ ...current, choice: null, writable: false }), '已断开。本机副本还在，远端没有被删除'),
      wipe: () => {
        const next = blank()
        ref.current = next
        setState(next)
        setUi((current) => ({ ...current, route: 'study', letter: true, draft: null, arrange: false }))
        if (hydrated.current) void idbSet(next)
        toast('已移除本机副本')
      },
      shownLayout,
    }

    async function deliverItem(id: string, revise: boolean) {
      if (ref.current.settings.offline) {
        toast('网络不可用。已下载的篇目仍可阅读，这次没有写入')
        return
      }
      if (!ref.current.writable || ref.current.visibility !== 'private') {
        toast('这个目标不能写入私人内容')
        return
      }
      const bodyName = id === 'demo-day-02' ? 'demo-day-02.md' : 'demo-day-01.html'
      const metaName = id === 'demo-day-02' ? 'demo-day-02.json' : 'demo-day-01.json'
      let body = await fetchBytes(`fixtures/library/books/${bodyName}`)
      let meta = JSON.parse(new TextDecoder().decode(await fetchBytes(`fixtures/library/books/${metaName}`))) as Publication
      if (revise) {
        const current = ref.current.items.find((item) => item.meta.id === 'demo-day-01')
        if (!current) return
        const html = `<article><h2 id="notice">01　窗外一瞬</h2><p>修订后的海边来信，仍是同一期。</p><h2 id="recall">02　回忆练习</h2><p id="color">车身是哪两种颜色？</p></article>`
        body = encodeUtf8(html)
        meta = { ...current.meta, title: '合上书，还记得什么？（修订）', sha256: await sha256(body) }
        const result = await publish(libraryFrom(ref.current.items), { meta, body, expectedRevision: current.meta.revision })
        if (result.status !== 'local') {
          toast(result.message || result.status)
          return
        }
        const nextMeta = { ...meta, revision: result.revision || current.meta.revision + 1 }
        if (uiRef.current.readId === 'demo-day-01') {
          update((app) => ({ ...app, pending: { id: 'demo-day-01', meta: nextMeta, bytes: body } }), '你正在读这一期。新版本先等着，当前页没有被换掉')
        } else {
          update((app) => ({ ...app, items: app.items.map((item) => item.meta.id === 'demo-day-01' ? { meta: nextMeta, bytes: body } : item) }), '第一期已修订，没有新增一本')
        }
        return
      }
      const result = await publish(libraryFrom(ref.current.items), { meta, body })
      if (result.status === 'unchanged') {
        toast('同一篇再次投递，书架上没有新副本')
        return
      }
      if (result.status === 'pending' || result.status === 'local') {
        const stored = { ...meta, revision: result.revision || meta.revision }
        update((app) => ({
          ...app,
          items: app.items.some((item) => item.meta.id === stored.id) ? app.items.map((item) => item.meta.id === stored.id ? { meta: stored, bytes: body } : item) : [...app.items, { meta: stored, bytes: body }],
          inboxUnseen: app.inboxUnseen.includes(stored.id) ? app.inboxUnseen : [...app.inboxUnseen, stored.id],
        }), result.status === 'pending' ? '已写本机，远端未确认' : '已投到收件区，书柜原位还在')
        return
      }
      toast(result.message || result.status)
    }

    function currentRefMessage() {
      return ref.current.settings.memoryConsent ? '问题留在本机。记忆库没有连接，所以没有上传' : '未启用记忆。问题只留在本机，可以复制后自己交给 Agent'
    }
  }, [ui, state])

  return <StoreContext.Provider value={{ ...api, state, ui }}>{children}</StoreContext.Provider>
}

export function useStore() {
  const value = useContext(StoreContext)
  if (!value) throw new Error('store')
  return value
}

type StoreApi = {
  state: AppState
  ui: Ui
  toast: (message: string) => void
  setZone: (zone: Zone) => void
  setRoute: (route: Ui['route']) => void
  openRead: (id: string) => void
  openBinding: (binding: string) => void
  openLetter: () => void
  closeLetter: () => void
  openSearch: (search: boolean) => void
  setQuery: (query: string) => void
  toggleNotebook: (notebook: boolean) => void
  closeChooser: () => void
  setDragging: (dragging: boolean) => void
  beginArrange: () => void
  liveLayout: (draft: Placement[]) => void
  dropLayout: (draft: Placement[]) => void
  undoLayout: () => void
  cancelArrange: () => void
  completeArrange: () => void
  removePlacement: (binding: string) => void
  cycleDesk: () => void
  patchSettings: (partial: Partial<AppState['settings']>) => void
  setStyle: (style: ShelfStyle) => void
  savePosition: (itemId: string, position: AppState['positions'][string]) => void
  addMark: (mark: AppState['marks'][number]) => void
  toggleFavorite: (itemId: string) => void
  ask: (question: { id: string; articleId: string; prompt: string; quote: string }) => void
  clearQuestions: () => void
  acceptPending: () => void
  chooseDemo: () => Promise<void>
  confirmCreate: (input: { owner: string; repo: string; memory: string }) => void
  connectSample: () => Promise<void>
  refuseRemote: (url: string) => void
  connectFiles: (files: File[]) => Promise<void>
  deliver: (id: string) => Promise<void>
  reviseCurrent: () => Promise<void>
  brokenUpdate: () => void
  importLegacyBundled: () => Promise<void>
  importLegacyText: (text: string) => void
  runLab: () => Promise<void>
  syncNow: () => void
  applyTemplate: (raw: string) => void
  disconnect: () => void
  wipe: () => void
  shownLayout: () => Placement[]
}
