import { useEffect, useRef, useState, type RefObject } from 'react'
import { placeOnCanvas, placeOnRow, type Placement } from '@core/layout.ts'
import { scene } from './scene'
import { RoomArt, PhoneArt } from './themes'
import { useStore, type Item, type Zone } from './store'

const plate = (name: string) => `${import.meta.env.BASE_URL}plates/${name}`

export function Study({ phone }: { phone: boolean }) {
  const store = useStore()
  if (store.ui.route === 'shelf' || (phone && store.ui.zone === 'shelf')) {
    return <ShelfScreen phone={phone} />
  }
  if (phone && store.ui.zone === 'window') return <WindowScreen />
  if (phone) return <DeskScreen />
  return <WideRoom />
}

function TopBar() {
  const store = useStore()
  return (
    <header className="topbar">
      <div className="brand">mybooks</div>
      <label className="theme-picker">
        <span className="sr">主题</span>
        <select aria-label="主题" value={store.state.settings.theme} onChange={(event) => store.patchSettings({ theme: event.target.value as 'tokyo' | 'twilight' | 'midnight' })}>
          <option value="tokyo">东京午后</option>
          <option value="twilight">暮色藏书阁</option>
          <option value="midnight">午夜收藏室</option>
        </select>
      </label>
      <button type="button" onClick={() => store.openSearch(true)}>搜索</button>
      <button type="button" onClick={() => store.syncNow()}>{store.state.settings.offline ? '离线' : '本机'}</button>
      <button type="button" onClick={() => store.setRoute('settings')}>设置</button>
    </header>
  )
}

function Banner() {
  const store = useStore()
  const name = store.state.choice === 'demo' ? '示例书房' : store.state.simulated ? store.state.libraryName : store.state.libraryName
  if (!store.state.choice) return null
  return <p className="banner">{name}{store.state.visibility === 'public' ? ' · 只读' : ''}{store.state.settings.offline ? ' · 离线' : ''}</p>
}

function WideRoom() {
  const store = useStore()
  const fit = useFit(scene.wide.size[0], scene.wide.size[1])
  const layout = store.shownLayout().filter((item) => item.row <= scene.wide.rows.length)
  return (
    <section className="screen">
      <TopBar />
      <Banner />
      <div className="stage" ref={fit.ref} onPointerDown={(event) => swipe(event, store)}>
        <div className="fit surface-wide" style={{ width: fit.box.dw, height: fit.box.dh, left: fit.box.ox, top: fit.box.oy }}>
          {store.state.settings.theme === 'tokyo' ? <img src={plate('tokyo-wide.png')} alt="" /> : <RoomArt theme={store.state.settings.theme} />}
          <button type="button" className="hot" style={box(scene.wide.zones.shelf)} aria-label="打开书柜" onClick={() => store.setRoute('shelf')} />
          <button type="button" className="hot" style={box(scene.wide.zones.window)} aria-label="到窗边" onClick={() => store.openBinding(continueBinding(store))} />
          {layout.map((item) => <BookButton key={item.binding} item={item} rows={scene.wide.rows} />)}
          <LetterButton zone={scene.wide.zones.letter} />
          <DeskBook zone={inset(scene.wide.zones.desk, 0.18, 0.12)} />
          <button type="button" className="notebook" onClick={() => store.toggleNotebook(true)} aria-label="划线与书签">笔记</button>
        </div>
      </div>
      <button type="button" className="continue" onClick={() => openContinue(store)}>{continueLabel(store)}</button>
      <Overlays />
    </section>
  )
}

function DeskScreen() {
  const store = useStore()
  return (
    <section className="screen phone">
      <TopBar />
      <Banner />
      <div className="stage phone-stage" onPointerDown={(event) => swipe(event, store)}>
        {store.state.settings.theme === 'tokyo' ? <PhonePhoto align="bottom" /> : <PhoneArt theme={store.state.settings.theme} zone="desk" />}
        <LetterButton zone={[0.08, 0.16, 0.34, 0.16]} />
        <DeskBook zone={[0.12, 0.38, 0.76, 0.34]} />
        <button type="button" className="notebook phone-note" onClick={() => store.toggleNotebook(true)}>笔记</button>
      </div>
      <ActionRow />
      <ZoneBar />
      <Overlays />
    </section>
  )
}

function WindowScreen() {
  const store = useStore()
  const item = currentItem(store)
  return (
    <section className="screen phone">
      <TopBar />
      <Banner />
      <div className="stage phone-stage" onPointerDown={(event) => swipe(event, store)}>
        {store.state.settings.theme === 'tokyo' ? <PhonePhoto align="top" /> : <PhoneArt theme={store.state.settings.theme} zone="window" />}
        <button type="button" className="hot window-hot" aria-label="沉浸阅读" onClick={() => openContinue(store, 'room')} />
        <p className="window-caption">{item ? item.meta.title : '挑一本书，坐到窗边'}</p>
      </div>
      <ActionRow />
      <ZoneBar />
      <Overlays />
    </section>
  )
}

function ShelfScreen({ phone }: { phone: boolean }) {
  const store = useStore()
  return (
    <section className="screen">
      <TopBar />
      <Banner />
      <ShelfBoard phone={phone} />
      {phone ? <ZoneBar /> : <button type="button" className="back" onClick={() => store.setRoute('study')}>回到书房</button>}
      <Overlays />
    </section>
  )
}

function ShelfBoard({ phone }: { phone: boolean }) {
  const store = useStore()
  const frame = useRef<HTMLDivElement>(null)
  const [lift, setLift] = useState<string | null>(null)
  const [snap, setSnap] = useState(true)
  const layout = store.shownLayout()
  const canvas = store.state.settings.shelfStyle === 'canvas'
  const minimal = store.state.settings.shelfStyle === 'minimal'
  const rows = scene.shelf.rows

  const layoutRef = useRef(layout)
  layoutRef.current = layout
  function apply(binding: string, row: number, x: number, record: boolean) {
    const result = placeOnRow(layoutRef.current, binding, row, x, rows.length)
    if (!result.ok) {
      store.toast(result.message || '放回原处')
      return
    }
    layoutRef.current = result.next
    if (record) store.dropLayout(result.next)
    else store.liveLayout(result.next)
  }

  return (
    <div className="shelf-wrap">
      <div className={`fit shelf-fit ${minimal ? 'minimal-shelf' : ''}`} ref={frame}>
        {store.state.settings.theme === 'tokyo' && !minimal && !canvas ? <img src={plate('tokyo-shelf.png')} alt="" /> : null}
        {store.state.settings.theme !== 'tokyo' && !minimal && !canvas ? <PhoneArt theme={store.state.settings.theme} zone="shelf" /> : null}
        {canvas ? <div className="canvas-bg" /> : null}
        {layout.map((item) => (
          <BookButton
            key={item.binding}
            item={item}
            rows={rows}
            lifted={lift === item.binding}
            canvas={canvas}
            onDrag={(next, done) => {
              if (canvas && item.canvas) {
                const result = placeOnCanvas(layoutRef.current, item.binding, next, snap)
                if (!result.ok) {
                  if (done) store.toast(result.message || '放回原处')
                  return
                }
                layoutRef.current = result.next
                if (done) store.dropLayout(result.next)
                else store.liveLayout(result.next)
                return
              }
              if (!('row' in next)) return
              apply(item.binding, next.row, next.x, done)
            }}
            frame={frame}
            onLift={setLift}
          />
        ))}
      </div>
      <div className="arrange-bar">
        <button type="button" onClick={() => store.beginArrange()}>整理</button>
        <button type="button" onClick={() => store.undoLayout()}>撤销</button>
        <button type="button" onClick={() => store.cancelArrange()}>取消</button>
        <button type="button" className="primary" onClick={() => store.completeArrange()}>完成</button>
        {canvas ? <label className="check"><input type="checkbox" checked={snap} onChange={(event) => setSnap(event.target.checked)} />吸附</label> : null}
      </div>
      <details className="booklist" open={minimal}>
        <summary>书目列表</summary>
        <ul>
          {layout.map((item) => (
            <li key={item.binding}>
              <span>{label(store, item.binding)}</span>
              <button type="button" onClick={() => apply(item.binding, item.row - 1, item.x, true)}>上一层</button>
              <button type="button" onClick={() => apply(item.binding, item.row + 1, item.x, true)}>下一层</button>
              <button type="button" onClick={() => apply(item.binding, item.row, item.x - 0.08, true)}>向左</button>
              <button type="button" onClick={() => apply(item.binding, item.row, item.x + 0.08, true)}>向右</button>
              <button type="button" onClick={() => store.openBinding(item.binding)}>打开</button>
              <button type="button" onClick={() => store.removePlacement(item.binding)}>取下</button>
            </li>
          ))}
          {!layout.length ? <li>书柜是空的，底图还在。</li> : null}
        </ul>
      </details>
      {phone ? <ActionRow /> : null}
    </div>
  )
}

function BookButton({ item, rows, lifted, canvas, onDrag, frame, onLift }: {
  item: Placement
  rows: readonly (readonly number[])[]
  lifted?: boolean
  canvas?: boolean
  onDrag?: (next: { row: number; x: number } | { x: number; y: number; w: number; h: number; r: number }, done: boolean) => void
  frame?: RefObject<HTMLDivElement | null>
  onLift?: (binding: string | null) => void
}) {
  const store = useStore()
  const style = canvas && item.canvas
    ? { left: `${item.canvas.x * 100}%`, top: `${item.canvas.y * 100}%`, width: `${item.canvas.w * 100}%`, height: `${item.canvas.h * 100}%`, transform: `rotate(${item.canvas.r}deg)` }
    : position(item, rows)
  if (!style) return null
  return (
    <button
      type="button"
      className={`obj ${item.style} ${lifted ? 'lift' : ''}`}
      style={style}
      data-testid={item.binding}
      onPointerDown={(event) => {
        if (!onDrag || !frame?.current) {
          if (event.pointerType === 'mouse') return
        }
        dragBook(event, item, frame?.current, store, onDrag, onLift)
      }}
      onClick={(event) => {
        if (onDrag || store.ui.dragging) event.preventDefault()
        else store.openBinding(item.binding)
      }}
    >
      <span>{label(store, item.binding)}</span>
    </button>
  )
}

function dragBook(
  event: React.PointerEvent,
  item: Placement,
  frame: HTMLDivElement | undefined,
  store: ReturnType<typeof useStore>,
  onDrag: ((next: { row: number; x: number } | { x: number; y: number; w: number; h: number; r: number }, done: boolean) => void) | undefined,
  onLift?: (binding: string | null) => void,
) {
  if (!onDrag || !frame) {
    return
  }
  event.stopPropagation()
  event.preventDefault()
  const startX = event.clientX
  const startY = event.clientY
  let dragging = false
  let timer = 0
  const arm = () => {
    dragging = true
    store.beginArrange()
    store.setDragging(true)
    onLift?.(item.binding)
  }
  if (event.pointerType !== 'mouse') timer = window.setTimeout(arm, scene.gestures.holdMs)
  const move = (ev: PointerEvent) => {
    const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY)
    if (!dragging && dist > scene.gestures.slopCssPx) {
      window.clearTimeout(timer)
      if (event.pointerType === 'mouse' || store.ui.arrange) arm()
      else {
        teardown()
        return
      }
    }
    if (!dragging) return
    const point = localPoint(frame, ev.clientX, ev.clientY)
    if (store.state.settings.shelfStyle === 'canvas' && item.canvas) {
      onDrag({ ...item.canvas, x: point.x - item.canvas.w / 2, y: point.y - item.canvas.h / 2 }, false)
    } else {
      const row = nearest(point.y, scene.shelf.rows)
      const rowDef = scene.shelf.rows[row - 1]
      const x = (point.x - rowDef[0]) / (rowDef[1] - rowDef[0])
      onDrag({ row, x }, false)
    }
  }
  const up = (ev: PointerEvent) => {
    window.clearTimeout(timer)
    teardown()
    const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY)
    if (!dragging && dist < scene.gestures.slopCssPx) {
      store.openBinding(item.binding)
      return
    }
    if (dragging) {
      const point = localPoint(frame, ev.clientX, ev.clientY)
      if (store.state.settings.shelfStyle === 'canvas' && item.canvas) onDrag({ ...item.canvas, x: point.x - item.canvas.w / 2, y: point.y }, true)
      else {
        const row = nearest(point.y, scene.shelf.rows)
        const rowDef = scene.shelf.rows[row - 1]
        onDrag({ row, x: (point.x - rowDef[0]) / (rowDef[1] - rowDef[0]) }, true)
      }
    }
    store.setDragging(false)
    onLift?.(null)
  }
  const teardown = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape' && dragging) {
      store.undoLayout()
      store.setDragging(false)
      onLift?.(null)
      teardown()
    }
  }
  window.addEventListener('keydown', onKey, { once: true })
}

function LetterButton({ zone }: { zone: readonly number[] }) {
  const store = useStore()
  const unread = !store.state.choice || store.state.inboxUnseen.length > 0
  return (
    <button type="button" className="envelope" style={box(zone)} data-testid="envelope" onClick={() => store.openLetter()}>
      <span className="flap" />
      <span className="seal" aria-hidden="true" />
      {unread ? <span className="dot" aria-label="未读" /> : null}
      <span className="sr">信封</span>
    </button>
  )
}

function DeskBook({ zone }: { zone: readonly number[] }) {
  const store = useStore()
  const item = store.state.items.find((entry) => entry.meta.id === store.state.deskId)
  return (
    <button type="button" className="deskbook" style={box(zone)} data-testid="desk-book" onClick={() => (item ? store.openRead(item.meta.id) : store.openLetter())}>
      <span className="page left" />
      <span className="page right">
        <strong>{item ? item.meta.title : '示例'}</strong>
        <em>{item ? item.meta.workTitle : '先拆开这封信'}</em>
      </span>
    </button>
  )
}

function ActionRow() {
  const store = useStore()
  return (
    <div className="actions">
      <button type="button" onClick={() => store.beginArrange()}>整理书柜</button>
      <button type="button" className="primary" onClick={() => openContinue(store)}>{continueLabel(store)}</button>
      <button type="button" onClick={() => openContinue(store, 'room')}>沉浸阅读</button>
    </div>
  )
}

function ZoneBar() {
  const store = useStore()
  const zones: Zone[] = ['shelf', 'desk', 'window']
  const names = { shelf: '书柜', desk: '书桌', window: '窗边' }
  return (
    <nav className="zones" aria-label="书房位置">
      {zones.map((zone) => (
        <button key={zone} type="button" aria-current={store.ui.zone === zone} onClick={() => { store.setZone(zone); store.setRoute('study') }}>{names[zone]}</button>
      ))}
    </nav>
  )
}

function Overlays() {
  const store = useStore()
  return (
    <>
      {store.ui.letter ? <LetterDialog /> : null}
      {store.ui.search ? <SearchDialog /> : null}
      {store.ui.notebook ? <Notebook /> : null}
      {store.ui.chooser ? <Chooser /> : null}
      {store.ui.toast ? <p className="toast" role="status">{store.ui.toast}</p> : null}
    </>
  )
}

function LetterDialog() {
  const store = useStore()
  const [page, setPage] = useState<'welcome' | 'mail' | 'create' | 'connect'>(store.state.choice ? 'mail' : 'welcome')
  const [owner, setOwner] = useState('reader')
  const [repo, setRepo] = useState('trial-library')
  const [memory, setMemory] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [url, setUrl] = useState('')
  const deliveries = store.state.items.filter((item) => store.ui.noticed.includes(item.meta.id) || item.meta.kind === 'issue')
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="letter-title">
      <div className="paper">
        {page === 'welcome' ? (
          <>
            <h2 id="letter-title">欢迎来到你的私人书房。</h2>
            <p>从今天开始，你的 AI Agent 可以为你撰写书籍、投递报刊、编纂杂志。</p>
            <p>在这里，你可以收藏每一次好奇，记录每一次成长。</p>
            <p>愿你永远保持对世界的好奇心。</p>
            <p>—— mybooks</p>
          </>
        ) : null}
        {page === 'mail' ? (
          <>
            <h2 id="letter-title">{store.state.choice === 'created' && !store.state.items.length ? '还没有第一篇' : '收件'}</h2>
            {store.state.choice === 'created' && !store.state.items.length ? <p>让 Agent 投递第一篇。设置页有本机命令，不会索取令牌。</p> : null}
            <ul className="mail">
              {deliveries.map((item) => (
                <li key={item.meta.id}>
                  <button type="button" onClick={() => store.openRead(item.meta.id)}>
                    <strong>{item.meta.agent}</strong>
                    <span>{item.meta.workTitle} · {item.meta.title}</span>
                    <em>{store.state.settings.offline ? '离线，可读已下载内容' : '已在本机'}</em>
                  </button>
                </li>
              ))}
            </ul>
            {store.state.choice === 'demo' ? (
              <div className="row">
                <button type="button" onClick={() => void store.deliver('demo-day-01')}>重投第一期</button>
                <button type="button" onClick={() => void store.deliver('demo-day-02')}>投递第二期</button>
              </div>
            ) : null}
            <button type="button" onClick={() => setPage('welcome')}>再读欢迎信</button>
          </>
        ) : null}
        {page === 'create' ? (
          confirming ? (
            <>
              <h2 id="letter-title">确认本地模拟</h2>
              <p>目标 {owner}/{repo}，可见性私有。记忆库 {memory || '跳过'}。这不会创建 GitHub 仓库。</p>
              <div className="row">
                <button type="button" className="primary" onClick={() => store.confirmCreate({ owner, repo, memory })}>确认建立本机库</button>
                <button type="button" onClick={() => setConfirming(false)}>返回</button>
              </div>
            </>
          ) : (
            <>
              <h2 id="letter-title">创建我的图书馆</h2>
              <label>所有者<input value={owner} onChange={(event) => setOwner(event.target.value)} /></label>
              <label>内容仓库<input value={repo} onChange={(event) => setRepo(event.target.value)} /></label>
              <label>记忆库，可留空<input value={memory} onChange={(event) => setMemory(event.target.value)} /></label>
              <p className="hint">真正建库请在 GitHub 上把仓库设为私有。这里只做本机模拟，默认私有，重名不会覆盖。</p>
              <button type="button" className="primary" onClick={() => setConfirming(true)}>检查并确认</button>
            </>
          )
        ) : null}
        {page === 'connect' ? (
          <>
            <h2 id="letter-title">连接已有图书馆</h2>
            <label>仓库地址<input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://github.com/owner/library" /></label>
            <button type="button" onClick={() => store.refuseRemote(url)}>检查这个地址</button>
            <button type="button" onClick={() => void store.connectSample()}>连接本地公开样例</button>
            <label className="file">选择本机文件夹
              <input type="file" multiple onChange={(event) => {
                const input = event.currentTarget
                input.setAttribute('webkitdirectory', '')
                if (input.files) void store.connectFiles([...input.files])
              }} ref={(node) => node?.setAttribute('webkitdirectory', '')} />
            </label>
          </>
        ) : null}
        <div className="row entries">
          <button type="button" onClick={() => { setPage('create'); setConfirming(false) }}>创建我的图书馆</button>
          <button type="button" onClick={() => setPage('connect')}>连接已有图书馆</button>
          <button type="button" className="primary" onClick={() => void store.chooseDemo()}>先体验一下</button>
        </div>
        <button type="button" className="texty" onClick={() => store.closeLetter()}>合上信</button>
      </div>
    </div>
  )
}

function SearchDialog() {
  const store = useStore()
  const query = store.ui.query.trim()
  const hits = store.state.items.filter((item) => !query || `${item.meta.title} ${item.meta.workTitle} ${item.meta.agent} ${item.meta.topic ?? ''}`.includes(query))
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="搜索">
      <div className="paper">
        <input autoFocus aria-label="搜索标题、出版者或主题" value={store.ui.query} onChange={(event) => store.setQuery(event.target.value)} />
        <ul className="mail">{hits.map((item) => <li key={item.meta.id}><button type="button" onClick={() => store.openRead(item.meta.id)}>{item.meta.title}</button></li>)}</ul>
        <button type="button" onClick={() => store.openSearch(false)}>关闭</button>
      </div>
    </div>
  )
}

function Notebook() {
  const store = useStore()
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="笔记本">
      <div className="paper">
        <h2>笔记本</h2>
        <ul className="mail">
          {store.state.marks.map((mark) => <li key={mark.id}><button type="button" onClick={() => store.openRead(mark.itemId)}>{mark.kind === 'bookmark' ? '书签' : '划线'} · {mark.quote}</button></li>)}
          {store.state.favorites.map((id) => <li key={id}><button type="button" onClick={() => store.openRead(id)}>收藏 · {store.state.items.find((item) => item.meta.id === id)?.meta.title}</button></li>)}
          {!store.state.marks.length && !store.state.favorites.length ? <li>还没有划线、书签或收藏。</li> : null}
        </ul>
        <button type="button" onClick={() => store.toggleNotebook(false)}>关闭</button>
      </div>
    </div>
  )
}

function Chooser() {
  const store = useStore()
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="选择一篇">
      <div className="paper">
        <ul className="mail">{store.ui.chooser?.map((item) => <li key={item.meta.id}><button type="button" onClick={() => store.openRead(item.meta.id)}>{item.meta.title}</button></li>)}</ul>
        <button type="button" onClick={() => store.closeChooser()}>关闭</button>
      </div>
    </div>
  )
}

function PhonePhoto({ align }: { align: 'top' | 'bottom' }) {
  return <img className={`phone-photo ${align}`} src={plate('tokyo-phone.png')} alt="" />
}

function useFit(imgW: number, imgH: number) {
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ dw: 0, dh: 0, ox: 0, oy: 0 })
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const measure = () => {
      const rect = element.getBoundingClientRect()
      const scale = Math.min(rect.width / imgW, rect.height / imgH)
      const dw = imgW * scale
      const dh = imgH * scale
      setBox({ dw, dh, ox: (rect.width - dw) / 2, oy: (rect.height - dh) / 2 })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [imgW, imgH])
  return { ref, box }
}

function inset(zone: readonly number[], padX: number, padY: number) {
  return [zone[0] + zone[2] * padX, zone[1] + zone[3] * padY, zone[2] * (1 - padX * 2), zone[3] * (1 - padY * 2)] as const
}

function box(zone: readonly number[]) {
  return { left: `${zone[0] * 100}%`, top: `${zone[1] * 100}%`, width: `${zone[2] * 100}%`, height: `${zone[3] * 100}%` }
}

function position(item: Placement, rows: readonly (readonly number[])[]) {
  const row = rows[item.row - 1]
  if (!row) return null
  const x = row[0] + item.x * (row[1] - row[0])
  return { left: `${x * 100}%`, top: `${row[2] * 100}%` }
}

function nearest(y: number, rows: readonly (readonly number[])[]) {
  let best = 1
  let distance = 99
  rows.forEach((row, index) => {
    const gap = Math.abs(row[2] - y)
    if (gap < distance) {
      distance = gap
      best = index + 1
    }
  })
  return best
}

function localPoint(frame: HTMLDivElement, clientX: number, clientY: number) {
  const rect = frame.getBoundingClientRect()
  return { x: (clientX - rect.left) / rect.width, y: (clientY - rect.top) / rect.height }
}

function label(store: ReturnType<typeof useStore>, binding: string) {
  if (binding.startsWith('item:')) return store.state.items.find((item) => item.meta.id === binding.slice(5))?.meta.title ?? '待匹配'
  return store.state.items.find((item) => item.meta.workId === binding.slice(5))?.meta.workTitle ?? '待匹配'
}

function currentItem(store: ReturnType<typeof useStore>): Item | undefined {
  return store.state.items.find((item) => item.meta.id === (store.state.deskId || store.state.inboxUnseen[0]))
}

function continueLabel(store: ReturnType<typeof useStore>) {
  if (Object.keys(store.state.positions).length) return '继续阅读'
  if (store.state.inboxUnseen.length || store.state.deskId) return '打开新刊'
  return '挑一本书'
}

function continueBinding(store: ReturnType<typeof useStore>) {
  const id = store.state.deskId || store.state.items[0]?.meta.id
  return id ? `item:${id}` : 'item:none'
}

function openContinue(store: ReturnType<typeof useStore>, mode?: 'room') {
  const id = store.state.deskId || store.state.inboxUnseen[0] || store.state.items[0]?.meta.id
  if (!id) {
    store.openLetter()
    return
  }
  if (mode) store.patchSettings({ modeByItem: { ...store.state.settings.modeByItem, [id]: mode } })
  store.openRead(id)
}

function swipe(event: React.PointerEvent, store: ReturnType<typeof useStore>) {
  const target = event.target as HTMLElement
  if (target.closest('button, a, input, textarea')) return
  const startX = event.clientX
  const startY = event.clientY
  const move = (ev: PointerEvent) => {
    const dx = ev.clientX - startX
    const dy = ev.clientY - startY
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy)) return
    const order: Zone[] = ['shelf', 'desk', 'window']
    const index = order.indexOf(store.ui.zone)
    if (dx > 0 && index > 0) store.setZone(order[index - 1])
    if (dx < 0 && index < order.length - 1) store.setZone(order[index + 1])
    teardown()
  }
  const teardown = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', teardown)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', teardown)
}

export function ShellChrome() {
  return null
}
