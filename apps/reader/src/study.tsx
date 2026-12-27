import { useEffect, useRef, useState, type RefObject } from 'react'
import { placeOnCanvas, placeOnRow, type Placement } from '@core/layout.ts'
import { scene } from './scene'
import { useStore, type Item, type Zone } from './store'

const plate = (name: string) => `${import.meta.env.BASE_URL}plates/${name}`

export function Study({ phone }: { phone: boolean }) {
  const store = useStore()
  if (store.ui.route === 'shelf' || (phone && store.ui.zone === 'shelf')) {
    return <ShelfScreen phone={phone} />
  }
  return <Room phone={phone} windowView={phone && store.ui.zone === 'window'} />
}

const paths = {
  book: 'M12 6C9 4 6 4 2 5v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1v14M5 8l4 .5M15 8.5l4-.5',
  search: 'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Zm-2.2 5.3L21 21',
  sliders: 'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  shelf: 'M3 4h4v16H3zM8 5h4v15H8zM13 6l4-1 4 14-4 1z',
  window: 'M4 20V10a8 8 0 0 1 16 0v10ZM12 2v18M4 12h16',
  desk: 'M2 14h20M4 14v7m16-7v7M9 14 5 8l4-5 4 3-4 4-2-3M14 11h6',
  down: 'm6 9 6 6 6-6',
}
function Icon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}

function TopBar() {
  const store = useStore()
  const { settings, visibility, libraryName } = store.state
  const status = settings.offline ? '离线' : visibility === 'public' ? '只读' : store.ui.storage === 'memory' ? '临时' : '本机'
  return (
    <header className="topbar study-head">
      <div className="brand"><Icon name="book" />mybooks</div>
      <label className="theme-picker">
        <Icon name="sun" />
        <select aria-label="主题" value={settings.theme} onChange={(event) => store.patchSettings({ theme: event.target.value as typeof settings.theme })}>
          <option value="tokyo">东京午后</option>
          <option value="twilight">暮色藏书阁</option>
          <option value="midnight">午夜收藏室</option>
        </select>
        <Icon name="down" />
      </label>
      <div className="head-actions">
        <button type="button" className="source" title="查看本机状态" onClick={() => store.toast(`${libraryName} · ${status} · 尚未连接 GitHub`)}>
          <i />{libraryName}<span> · {status}</span>
        </button>
        <button type="button" title="搜索" aria-label="搜索" disabled={store.ui.arrange} onClick={() => store.openSearch(true)}><Icon name="search"/></button>
        <button type="button" title="设置" aria-label="设置" disabled={store.ui.arrange} onClick={() => store.setRoute('settings')}><Icon name="sliders"/></button>
      </div>
    </header>
  )
}

// A shared wall coordinate plane keeps furniture and hit targets registered.
function Room({ phone, windowView = false }: { phone: boolean; windowView?: boolean }) {
  const store = useStore()
  const item = currentItem(store)
  const zones = phone ? scene.phone.zones : scene.wide.zones
  const shelf = () => phone ? store.setZone('shelf') : store.setRoute('shelf')
  const byWindow = () => phone ? store.setZone('window') : openContinue(store, 'room')
  return (
    <section className={`screen study ${phone ? 'phone' : 'wide'} ${windowView ? 'by-window' : ''}`}>
      <TopBar />
      <div className="stage" onPointerDown={phone ? (event) => swipe(event, store) : undefined}>
        <div className="room-plane">
          <img className="scenery" src={plate(phone ? 'tokyo-phone.png' : 'tokyo-wide.png')} draggable={false} alt="" />
          {!windowView && <>
            <Miniatures phone={phone} />
            <button type="button" className="hot cabinet-hot" style={box(zones.shelf)} aria-label="打开书柜" onClick={shelf}>
              {!phone && <span><Icon name="shelf"/>书柜</span>}
            </button>
            <button type="button" className="hot seat-hot" style={box(zones.window)} aria-label="到窗边" onClick={byWindow}>
              {!phone && <span><Icon name="window"/>窗边阅读</span>}
            </button>
          </>}
        </div>
        {windowView ? (
          <button type="button" className="reading-seat" onClick={() => openContinue(store, 'room')}>
            <Icon name="window"/><strong>{item?.meta.title || '拆开第一封信'}</strong>
            <span>{item ? '在窗边读这篇' : '打开信件'}　→</span>
          </button>
        ) : (
          <div className="desktop">
            <button type="button" className="envelope" data-testid="envelope" aria-label="打开信件" onClick={() => store.openLetter()}>
              <img alt="" draggable={false} src={plate('letter.png')} />
              {(!store.state.choice || !!store.state.inboxUnseen.length) && <span className="dot" aria-label="未读" />}
            </button>
            <button type="button" className="deskbook" data-testid="desk-book" onClick={() => openContinue(store)}>
              <img alt="" draggable={false} src={plate('folio.png')} />
              <span className="inscription">
                <small>{item?.meta.workTitle || 'mybooks'}</small>
                <strong>{item?.meta.title || '给读者的一封信'}</strong>
                <span>{continueLabel(store)}　→</span>
              </span>
            </button>
            <button type="button" className="notebook" onClick={() => store.toggleNotebook(true)} aria-label="划线与书签">
              <Icon name="book"/><span>笔 记</span>
            </button>
          </div>
        )}
      </div>
      {phone && <ZoneBar />}
      <Overlays />
    </section>
  )
}

function BookFace({ item }: { item: Placement }) {
  const store = useStore()
  const title = label(store, item.binding)
  const series = item.binding === 'work:demo-daily' || item.binding === 'work:demo-journal'
  if (item.style === 'newspaper') return <span className="news"><b>{title}</b><i/><i/></span>
  return <span className="binding" data-material={item.binding}>
    {series && <img className="set" alt="" draggable={false} src={plate('volumes.png')} />}
    <span className="cloth"><b>{title}</b><i /></span>
  </span>
}

function Miniatures({ phone }: { phone: boolean }) {
  const store = useStore()
  const items = store.shownLayout().slice().sort((a,b) => a.row - b.row || (a.canvas?.x ?? a.x) - (b.canvas?.x ?? b.x))
  return <div aria-hidden="true" className="miniatures">
    {(phone ? [1, 2] : [1, 2, 3]).map(row => {
      const group = items.filter(i => phone && row === 2 ? i.row >= 2 : i.row === row)
      return <div key={row} className={`mini-row mini-${row}`}>
        {group.map(i => <div className={`mini-item ${i.style}`} key={i.binding}><BookFace item={i}/></div>)}
      </div>
    })}
  </div>
}

function ShelfScreen({ phone }: { phone: boolean }) {
  const store = useStore()
  return (
    <section className={`screen shelves ${phone ? "phone" : ""}`}>
      <TopBar />
      <ShelfBoard phone={phone} />
      {phone && !store.ui.arrange && <ZoneBar />}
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

  function apply(binding: string, row: number, x: number) {
    const result = placeOnRow(layout, binding, row, x, rows.length)
    if (!result.ok) {
      store.toast(result.message || '放回原处')
      return
    }
    store.dropLayout(result.next)
  }

  const available = new Map<string, Placement['style']>()
  for (const { meta } of store.state.items) {
    available.set('work:' + meta.workId, 'cover')
    if (meta.kind === 'issue') available.set('item:' + meta.id, 'newspaper')
  }
  for (const entry of layout) available.delete(entry.binding)
  function mount(binding: string, style: Placement['style']) {
    const entry: Placement = { binding, style, row: 1, x: 0.12 }
    const list = layout.concat(entry)
    for (let slot = 0; slot < 18; slot++) {
      const result = canvas
        ? placeOnCanvas(list, binding, { x: .06 + slot % 3 * .32, y: .04 + Math.floor(slot / 3) * .16, w: .18, h: .14, r: 0 }, false)
        : placeOnRow(list, binding, 1 + Math.floor(slot / 6), .08 + (slot % 6) * .165, rows.length)
      if (result.ok) {
        store.beginArrange()
        store.dropLayout(result.next)
        return
      }
    }
    store.toast('没有合适的空位，先取下一本吧')
  }

  return (
    <div className={`shelf-wrap ${phone ? 'compact' : ''}`}>
      <div className="arrange-bar">
        {store.ui.arrange ? <>
          <button type="button" onClick={store.cancelArrange}>取消</button>
          <button type="button" disabled={store.ui.undo.length < 2} onClick={store.undoLayout}>撤销</button>
          {canvas && <label><input type="checkbox" checked={snap} onChange={e => setSnap(e.target.checked)} />吸附</label>}
          <button type="button" className="primary" onClick={store.completeArrange}>完成</button>
        </> : <>
          <button type="button" onClick={() => {store.setZone('desk'); store.setRoute('study')}}>← 书房</button>
          <strong>我的书柜</strong>
          <button type="button" className="primary" onClick={store.beginArrange}>整理</button>
        </>}
      </div>
      <div className={`shelf-fit ${minimal ? 'minimal-shelf' : ''}`} ref={frame}>
        {!minimal && !canvas && <img className="scenery" src={plate('tokyo-shelf.png')} alt="" draggable={false} />}
        {canvas && <div className="canvas-bg" />}
        {layout.map(item => (
          <BookButton key={item.binding} item={item} rows={rows} lifted={lift === item.binding}
            canvas={canvas} frame={frame} onLift={setLift}
            onDrag={(next, done) => {
              // Always calculate from the pre-drag snapshot. Invalid drops restore it.
              const result = 'row' in next
                ? placeOnRow(layout, item.binding, next.row, next.x, rows.length)
                : placeOnCanvas(layout, item.binding, next, snap)
              if (!result.ok) {
                store.liveLayout(layout)
                if (done) store.toast(result.message || '放回原处')
              } else if (done) store.dropLayout(result.next)
              else store.liveLayout(result.next)
            }}
          />
        ))}
      </div>
      <aside className="booklist">
        <h2>{store.ui.arrange ? '摆放藏书' : '架上藏书'}</h2>
        <p>{store.ui.arrange ? '拖到喜欢的位置。完成后保存在本机。' : '点书阅读，长按或拖动整理。'}</p>
        {layout.map(item => (
          <div className="catalog-line" key={item.binding}>
            {store.ui.arrange ? <>
              <b>{label(store, item.binding)}</b>
              {!canvas && <div>{([[-1,0,'↑'],[1,0,'↓'],[0,-.08,'←'],[0,.08,'→']] as const).map(([dy,dx,dir]) =>
                <button key={dir} onClick={() => apply(item.binding,item.row + dy,item.x + dx)}>{dir}</button>)}</div>}
              <button onClick={() => store.removePlacement(item.binding)}>取下</button>
            </> : <button onClick={() => store.openBinding(item.binding)}><small>{canvas ? '画布' : `0${item.row} 层`}</small>{label(store, item.binding)}</button>}
          </div>
        ))}
        {!layout.length && <p>这里还没有藏书。</p>}
        {!!available.size && <h2>待上架</h2>}
        {Array.from(available).map(([key,style]) => <div className="catalog-line" key={key}>
          <b>{label(store, key)}</b>
          <button onClick={() => mount(key,style)}>上架</button>
        </div>)}
        {!store.state.items.length && !store.ui.arrange && <button onClick={store.openLetter}>从信件开始</button>}
      </aside>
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
        dragBook(event, item, frame?.current ?? undefined, store, onDrag, onLift)
      }}
      onClick={(event) => {
        if (event.detail === 0 && !store.ui.arrange) store.openBinding(item.binding)
      }}
      aria-label={label(store, item.binding)}
      title={label(store, item.binding)}
    >
      <BookFace item={item} />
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
  if (!onDrag || !frame || event.button !== 0 || event.isPrimary === false || store.ui.dragging) return
  event.stopPropagation()
  event.preventDefault()
  const { clientX: sx, clientY: sy, pointerId, pointerType } = event
  const snapshot = store.shownLayout()
  const at = localPoint(frame, sx, sy)
  const controller = new AbortController()
  const { signal } = controller
  let dragging = false
  let timer = 0
  const arm = () => {
    if (dragging) return
    dragging = true
    store.beginArrange()
    store.setDragging(true)
    onLift?.(item.binding)
  }
  function release() {
    controller.abort()
    window.clearTimeout(timer)
    if (dragging) {
      store.setDragging(false)
      onLift?.(null)
    }
  }
  const cancel = () => {
    if (dragging) store.liveLayout(snapshot)
    release()
  }
  const far = (e: PointerEvent) => Math.hypot(e.clientX - sx, e.clientY - sy) > scene.gestures.slopCssPx
  const place = (e: PointerEvent, commit: boolean) => {
    const point = localPoint(frame, e.clientX, e.clientY)
    if (item.canvas && store.state.settings.shelfStyle === 'canvas') {
      onDrag({ ...item.canvas, x: item.canvas.x + point.x - at.x, y: item.canvas.y + point.y - at.y }, commit)
      return
    }
    const prev = scene.shelf.rows[item.row - 1] ?? scene.shelf.rows[0]
    const row = nearest(prev[2] + point.y - at.y, scene.shelf.rows)
    const def = scene.shelf.rows[row - 1]
    onDrag({ row, x: item.x + (point.x - at.x) / (def[1] - def[0]) }, commit)
  }
  if (pointerType !== 'mouse') timer = window.setTimeout(arm, scene.gestures.holdMs)
  window.addEventListener('pointermove', e => {
    if (e.pointerId !== pointerId) return
    if (!dragging && far(e)) {
      if (pointerType === 'mouse' || store.ui.arrange) arm()
      else return cancel()
    }
    if (dragging) place(e, false)
  }, { signal })
  window.addEventListener('pointerup', e => {
    if (e.pointerId !== pointerId) return
    if (!dragging && !far(e) && !store.ui.arrange) store.openBinding(item.binding)
    if (dragging && far(e)) place(e, true)
    else if (dragging) store.liveLayout(snapshot)
    release()
  }, { signal })
  window.addEventListener('pointercancel', e => { if (e.pointerId === pointerId) cancel() }, { signal })
  window.addEventListener('blur', cancel, { signal })
  window.addEventListener('resize', cancel, { signal })
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.stopImmediatePropagation()
      cancel()
    }
  }, { signal, capture: true })
}

function ZoneBar() {
  const store = useStore()
  const zones: Zone[] = ['shelf', 'desk', 'window']
  const names = { shelf: '书柜', desk: '书桌', window: '窗边' }
  return (
    <nav className="zones" aria-label="书房位置">
      {zones.map((zone) => (
        <button key={zone} type="button" aria-current={(store.ui.route === 'shelf' ? 'shelf' : store.ui.zone) === zone} onClick={() => { store.setZone(zone); store.setRoute('study') }}><Icon name={zone}/>{names[zone]}</button>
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
            <p>窗边有一把空椅子，书桌上是今天的第一封信。</p>
            <p>先读读示例里的《认知拓展》，或打开本机的书库文件夹。</p>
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
              <h2 id="letter-title">本机试建</h2>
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
            <h2 id="letter-title">打开本机书库</h2>
            <label>仓库地址（暂未接入）<input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://github.com/owner/library" /></label>
            <button type="button" onClick={() => store.refuseRemote(url)}>查看接入说明</button>
            <button type="button" onClick={() => void store.connectSample()}>连接本地公开样例</button>
            <label className="file">选择本机文件夹
              <input type="file" multiple onChange={(event) => {
                const input = event.currentTarget
                input.setAttribute('webkitdirectory', '')
                if (input.files) void store.connectFiles([...input.files]).catch(() => store.toast('文件夹读取失败，原书库未换出'))
              }} ref={(node) => node?.setAttribute('webkitdirectory', '')} />
            </label>
          </>
        ) : null}
        {(page === 'welcome' || page === 'mail') && <label className="trial-file">
          试读本机 HTML
          <input className="sr" aria-label="试读本机 HTML" type="file" accept=".html,.htm" onChange={e => {
            const file = e.target.files?.[0]
            if (file) void store.previewFile(file)
            e.target.value = ''
          }} />
          <small>仅本次打开，不加入书库</small>
        </label>}
        {page === 'welcome' && <div className="row entries">
          <button type="button" onClick={() => { setPage('create'); setConfirming(false) }}>本机试建</button>
          <button type="button" onClick={() => setPage('connect')}>打开本机书库</button>
          <button type="button" className="primary" onClick={() => void store.chooseDemo()}>体验示例书房</button>
        </div>}
        {page !== "mail" && page !== "welcome" && <button onClick={() => setPage("welcome")}>返回</button>}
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
        {!hits.length && <p>没找到相关书目。</p>}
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
  return store.state.items.find((item) => item.meta.id === store.state.deskId) ?? store.state.items.find((item) => item.meta.id === store.state.inboxUnseen[0]) ?? store.state.items[0]
}

function continueLabel(store: ReturnType<typeof useStore>) {
  const item = currentItem(store)
  if (!item) return '拆开信件'
  if (store.state.started.includes(item.meta.id) || store.state.positions[item.meta.id]) return '继续阅读'
  return item.meta.kind === 'issue' ? '打开新刊' : '开始阅读'
}

function openContinue(store: ReturnType<typeof useStore>, mode?: 'room') {
  const id = currentItem(store)?.meta.id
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
    window.removeEventListener('pointercancel', teardown)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', teardown)
  window.addEventListener('pointercancel', teardown)
}

export function ShellChrome() {
  return null
}
