import { useEffect, useMemo, useRef, useState } from 'react'
import { extractQuiz } from '@core/html.ts'
import { escapeHtml, indexBlocks, articleHtml, blocksFrom, paintPdf, pdfPages, type Block } from './formats'
import { useStore, type ReadMode } from './store'

const AGENTS: Record<string, string> = {
  ChatGPT: 'https://chatgpt.com/',
  Claude: 'https://claude.ai/',
  Gemini: 'https://gemini.google.com/',
  Grok: 'https://grok.com/',
}

export function Reader() {
  const store = useStore()
  const preview = !!store.ui.preview
  const item = store.ui.preview ?? store.state.items.find((entry) => entry.meta.id === store.ui.readId)
  const [html, setHtml] = useState('')
  const [note, setNote] = useState('')
  const [mode, setMode] = useState<ReadMode>(() => item && !preview ? store.state.settings.modeByItem[item.meta.id] || 'html' : 'html')
  const [page, setPage] = useState(0)
  const [pdfError, setPdfError] = useState('')
  const [selection, setSelection] = useState<{ text: string; blockId: string } | null>(null)
  const [ask, setAsk] = useState<{ text: string; blockId: string; prompt: string } | null>(null)
  const [chrome, setChrome] = useState(true)
  const frame = useRef<HTMLIFrameElement>(null)
  const pdfHost = useRef<HTMLDivElement>(null)
  const [copyMessage,setCopyMessage] = useState('')

  useEffect(() => {
    if (!item) return
    const preferred = !preview && store.state.settings.modeByItem[item.meta.id]
    setMode(preferred || 'html')
    setPdfError('')
    let cancel = false
    if (item.meta.format === 'pdf') {
      setHtml('')
      pdfPages(item.bytes).then((pages) => {
        if (cancel) return
        const body = pages.map((entry) => `<h2 id="page-${entry.page}">第 ${entry.page} 页</h2><p>${escapeHtml(entry.text) || '这一页没有提取到文字。'}</p>`).join('')
        setHtml(body || '<p>没有文字层。</p>')
        if (!pages.some((entry) => entry.text)) setPdfError('当前无法划词，可以手写问题。原页仍可查看。')
      }).catch(() => {
        if (!cancel) setPdfError('文字提取失败。可以手写问题，原页仍可查看。')
      })
      return () => { cancel = true }
    }
    articleHtml(item.meta.format, item.bytes).then((result) => {
      if (cancel) return
      setHtml(result.html)
      setNote(result.note || '')
    }).catch(() => { if (!cancel) setHtml('<p>正文暂时无法解析。</p>') })
    return () => { cancel = true }
  }, [item?.meta.id, item?.meta.revision])

  useEffect(() => {
    if (item?.meta.format !== 'pdf' || !pdfHost.current) return
    let cancel = false
    paintPdf(item.bytes, pdfHost.current, store.state.settings.fontScale > 20 ? 1.4 : 1.1).catch(() => {
      if (!cancel) setPdfError('原页渲染失败，已保留文字层或说明。')
    })
    return () => { cancel = true }
  }, [item?.meta.id, item?.meta.revision, mode, store.state.settings.fontScale])

  const blocks = useMemo(() => blocksFrom(html), [html])
  const quiz = useMemo(() => extractQuiz(html), [html])
  const position = item && !preview ? store.state.positions[item.meta.id] : undefined
  const pages = paginate(blocks, store.state.settings.fontScale > 20 ? 280 : 420)
  const wide = window.innerWidth >= 900
  const [progress, setProgress] = useState(position?.percent ?? 0)
  const root = useRef<HTMLElement>(null)
  const cursor = useRef(position?.blockId || '')
  const percent = useRef(position?.percent ?? 0)
  const last = useRef('')
  const restored = useRef(false)
  const updateProgress = (id: string, value: number) => {
    cursor.current = id
    percent.current = value
    setProgress(value)
  }
  function track(scroller: Element | null, source: ParentNode) {
    if (!scroller || !blocks.length || !restored.current) return
    const y = source === root.current ? 85 : 20
    const nodes = source.querySelectorAll<HTMLElement>('[data-mb-block]')
    const current = Array.from(nodes).find(n => n.getBoundingClientRect().bottom > y) || nodes[nodes.length - 1]
    const range = scroller.scrollHeight - scroller.clientHeight
    const value = range > 0 ? Math.min(100, Math.max(0, Math.round(scroller.scrollTop * 100 / range))) : 0
    if (current) updateProgress(current.id, value)
  }
  function remember() {
    if (!item || preview || !html) return
    const blockId = cursor.current || blocks[0]?.id || 'p0'
    const key = blockId + ':' + percent.current
    if (key === last.current) return
    last.current = key
    store.savePosition(item.meta.id, { blockId, offset: 0, percent: percent.current, revision: item.meta.revision })
  }
  function leave() {
    remember()
    store.setRoute('study')
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (ask) setAsk(null)
      else if (selection) setSelection(null)
      else leave()
    }
    const saveHidden = () => { if (document.hidden) remember() }
    window.addEventListener('keydown', onKey)
    document.addEventListener('visibilitychange', saveHidden)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('visibilitychange', saveHidden)
    }
  })

  function jump(id: string) {
    if (mode === 'paper') {
      const at = pages.findIndex(p => p.ids.includes(id))
      if (at >= 0) turn(at - (wide ? at % 2 : 0))
    } else flash(id)
    const details = root.current?.querySelector('footer details')
    details?.removeAttribute('open')
  }
  function selected(doc: Document) {
    const sel = doc.getSelection()
    const text = sel?.toString().trim()
    const anchor = sel?.anchorNode
    const block = (anchor?.nodeType === 1 ? anchor as Element : anchor?.parentElement)?.closest('[data-mb-block]')
    if (!text || !block) return
    setSelection({ text: text.slice(0, 240), blockId: block.id })
    setChrome(true)
  }
  function restore(source: ParentNode) {
    const node = Array.from(source.querySelectorAll<HTMLElement>('[data-mb-block]')).find(n => n.id === cursor.current)
    if (node && (percent.current || node.id !== blocks[0]?.id)) node.scrollIntoView({ block: 'start' })
    restored.current = true
  }
  useEffect(() => {
    if (!html || mode === 'html') return
    if (mode === 'paper') {
      const at = Math.max(0, pages.findIndex(p => p.ids.includes(cursor.current)))
      setPage(at - (wide ? at % 2 : 0))
    } else if (root.current) restore(root.current)
  }, [html, mode, store.state.settings.fontScale])
  function loadFrame() {
    const doc = frame.current?.contentDocument
    if (!doc?.body || !html) return
    indexBlocks(doc)
    doc.querySelectorAll('section[data-mb-quiz="single"]').forEach((section,index) => drawQuiz(section,index))
    doc.addEventListener('click', event => {
      const anchor = (event.target as HTMLElement).closest('a')
      if (!anchor) return
      event.preventDefault()
      const fragment = anchor.getAttribute('href')
      if (fragment?.startsWith('#')) doc.getElementById(fragment.slice(1))?.scrollIntoView()
      const url = anchor.getAttribute('data-external')
      if (url && /^https?:\/\//i.test(url) && window.confirm('在新标签页打开这个链接？')) window.open(url, '_blank', 'noopener,noreferrer')
    })
    doc.addEventListener('selectionchange', () => selected(doc))
    doc.addEventListener('scroll', () => track(doc.scrollingElement, doc), { passive: true })
    doc.addEventListener('keydown', e => { if (e.key === 'Escape') leave() })
    restore(doc)
  }
  function chooseMode(next: ReadMode) {
    if (!item || next === mode) return
    remember()
    if (!preview) store.patchSettings({ modeByItem: { ...store.state.settings.modeByItem, [item.meta.id]: next } })
    restored.current = false
    setSelection(null)
    setMode(next)
  }
  function turn(at: number) {
    if (at < 0 || at >= pages.length) return
    setPage(at)
    updateProgress(pages[at].ids[0], Math.round(at * 100 / Math.max(1,pages.length - 1)))
    root.current?.scrollTo(0,0)
  }
  if (!item) return <button onClick={leave}>回到书房</button>

  const srcDoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;"><style>body{max-width:38em;margin:auto;padding:clamp(18px,5vw,60px) 22px 88px;overflow-wrap:anywhere;color:#35261E;background:#fffaf3;font: ${store.state.settings.fontScale}px/1.75 "Songti SC",serif} img{max-width:100%} pre{overflow:auto}body{font-size:${store.state.settings.fontScale}px!important}section[data-mb-quiz]{padding:1.2em;background:#f3ecdc;border-radius:6px}section[data-mb-quiz] label{display:block;padding:8px}section[data-mb-quiz] button{padding:10px 18px;border:0;background:#254b59;color:white;border-radius:20px;font:inherit}a[data-external]{cursor:pointer;color:#265c75;text-decoration:underline}</style></head><body>${html}</body></html>`

  return (
    <section ref={root} className={`reader mode-${mode} ${item.meta.format === 'pdf' ? 'is-pdf' : ''}`}
      onPointerUp={() => selected(document)}
      onTouchEnd={() => window.setTimeout(() => selected(document),100)}
      onScroll={e => { if (mode === 'room' || mode === 'minimal') track(e.currentTarget,e.currentTarget) }} onClick={(event) => {
      const target = event.target as HTMLElement
      if (target.closest('button, a, input, textarea, label, select')) return
      if (window.getSelection()?.toString()) return
      if (mode === 'html') return
      setChrome((value) => !value)
    }}>
      {chrome ? (
        <header className="reader-bar">
          <button type="button" onClick={leave}>返回</button>
          <strong>{item.meta.workTitle}</strong>
          <label><span className="sr">阅读模式</span>
            <select aria-label="阅读模式" value={mode} onChange={(event) => chooseMode(event.target.value as ReadMode)}>
              <option value="html">{item.meta.format === 'html' ? '原生 HTML' : '原版'}</option>
              <option value="paper">纸质书</option>
              <option value="minimal">极简</option>
              <option value="room">书房沉浸</option>
            </select>
          </label>
          {!preview && <button type="button" onClick={() => store.addMark({ id: `b${Date.now()}`, itemId: item.meta.id, blockId: cursor.current || blocks[0]?.id || 'p0', quote: item.meta.title, kind: 'bookmark' })}>书签</button>}
        </header>
      ) : null}
      {store.state.pending?.id === item.meta.id ? (
        <p className="pending">这一期有新版本。当前页先不换。 <button type="button" onClick={() => store.acceptPending()}>采用新版本</button></p>
      ) : null}
      {preview && <p className="hint">临时试读 · 不保存正文与阅读记录</p>}
      {note ? <p className="hint">{note}</p> : null}
      {pdfError ? <p className="hint">{pdfError}</p> : null}
      {position?.approx ? <p className="hint">上次读到附近</p> : null}
      {mode === 'html' && html ? <iframe ref={frame} onLoad={loadFrame} className="html-frame" sandbox="allow-same-origin" srcDoc={srcDoc} title={item.meta.title} /> : null}
      {mode === 'paper' ? (
        <div style={{ fontSize:store.state.settings.fontScale }} className={`paper-mode ${wide ? 'spread' : ''}`}>
          {(wide ? pages.slice(page, page + 2) : pages.slice(page, page + 1)).map((entry) => <article key={entry.ids[0]} data-mb-block="" id={entry.ids[0]}><p>{entry.text}</p></article>)}
          <div className="row">
            <button type="button" onClick={() => turn(page - (wide ? 2 : 1))} disabled={page === 0}>上一页</button>
            <button type="button" onClick={() => turn(page + (wide ? 2 : 1))} disabled={page + (wide ? 2 : 1) >= pages.length}>下一页</button>
          </div>
        </div>
      ) : null}
      {mode === 'minimal' ? <article className="minimal" style={{ fontSize: store.state.settings.fontScale }}>{blocks.map((block) => <p key={block.id} data-mb-block="" id={block.id}>{block.text}</p>)}</article> : null}
      {mode === 'room' ? (
        <article className="room-read" style={{ fontSize: store.state.settings.fontScale + 2 }}>
          <p className="kicker">{item.meta.workTitle}</p>
          <h1>{item.meta.title}</h1>
          {blocks.filter((b,i) => i !== 0 || b.text !== item.meta.title).map((block) => <p key={block.id} data-mb-block="" id={block.id}>{block.text}</p>)}
          <button type="button" onClick={() => chooseMode('html')}>展开为全屏</button>
        </article>
      ) : null}
      {item.meta.format === 'pdf' && mode === 'html' ? <div className="pdf-pages" ref={pdfHost} /> : null}
      {quiz && mode !== 'html' && (mode !== 'paper' || page + (wide ? 2 : 1) >= pages.length) ? <QuizBlock prompt={quiz.prompt} options={quiz.options} correct={quiz.correct} /> : null}
      {selection ? (
        <div className="selection" role="menu">
          <button type="button" onClick={() => { void navigator.clipboard?.writeText(selection.text).then(() => setSelection(null)).catch(() => setCopyMessage('请使用系统复制')) }}>复制</button>
          {!preview && <button type="button" onClick={() => { store.addMark({ id: `h${Date.now()}`, itemId: item.meta.id, blockId: selection.blockId, quote: selection.text, kind: 'highlight' }); setSelection(null) }}>划线</button>}
          <button type="button" onClick={() => { setCopyMessage(''); setAsk({ ...selection, prompt: '这段话我还没理解。可以拆开讲一下，并举个具体例子吗？' }); setSelection(null) }}>询问 AI</button>

        </div>
      ) : null}
      {ask ? (
        <AskDialog
          title={item.meta.title}
          work={item.meta.workTitle}
          articleId={item.meta.id}
          quote={ask.text}
          prompt={ask.prompt}
          agent={store.state.settings.agent}
          onPrompt={(prompt) => { setCopyMessage(''); setAsk({ ...ask, prompt }) }}
          onCancel={() => { setAsk(null); flash(ask.blockId) }}
          message={copyMessage}
          onDone={async (prompt) => {
            const id = `q${Date.now().toString(36)}`
            const packet = packetText({ work: item.meta.workTitle, title: item.meta.title, articleId: item.meta.id, id, quote: ask.text, prompt })
            try {
              await navigator.clipboard.writeText(packet)
            } catch {
              setCopyMessage('复制受限，请手动选中上方内容复制。')
              return
            }
            if (!preview) store.ask({ id, articleId: item.meta.id, prompt, quote: ask.text })
            setCopyMessage('已复制。请在目标应用粘贴并发送。')
          }}
        />
      ) : null}
      {chrome ? (
        <footer className="reader-tools">
          <details>
            <summary>目录</summary>
            <ul>{blocks.filter((block) => block.html.startsWith('<h')).map((block) => <li key={block.id}><button type="button" onClick={() => jump(block.id)}>{block.text}</button></li>)}</ul>
          </details>
          <span>{progress}%</span>
          <label>字号
            <input type="range" min={17} max={24} value={store.state.settings.fontScale} onChange={(event) => {
              store.patchSettings({ fontScale: Number(event.target.value) })
            }} />
          </label>
          {!preview && <button type="button" onClick={() => store.toggleFavorite(item.meta.id)}>{store.state.favorites.includes(item.meta.id) ? '已收藏' : '收藏'}</button>}
        </footer>
      ) : null}
    </section>
  )
}

function AskDialog(props: { message: string; title: string; work: string; articleId: string; quote: string; prompt: string; agent: string; onPrompt: (value: string) => void; onCancel: () => void; onDone: (prompt: string) => void }) {
  const packet = packetText({ ...props, id: 'preview' })
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="询问 AI">
      <div className="paper">
        <p>只带篇名、编号、摘录和你写下的问题。不会把正文放进网址。</p>
        <textarea aria-label="问题" value={props.prompt} onChange={(event) => props.onPrompt(event.target.value)} />
        <pre className="packet">{packet}</pre>
        <div className="row">
          <button type="button" onClick={props.onCancel}>取消</button>
          {props.message && <p role="status">{props.message}</p>}
          {props.message.startsWith('已复制') && AGENTS[props.agent] && <a href={AGENTS[props.agent]} target="_blank" rel="noopener noreferrer">打开 {props.agent} ↗</a>}
          <button type="button" className="primary" disabled={props.message.startsWith("已复制")} onClick={() => props.onDone(props.prompt)}>{props.agent === 'Codex' ? '复制给本地 Codex' : '复制提问'}</button>
        </div>
      </div>
    </div>
  )
}

function QuizBlock({ prompt, options, correct }: { prompt: string; options: string[]; correct: number }) {
  const [submitted, setSubmitted] = useState(false)
  const [picked, setPicked] = useState<number | null>(null)
  return (
    <form className="quiz" onSubmit={(event) => { event.preventDefault() }}>
      <p>{prompt}</p>
      {options.map((option, index) => <label key={option}><input type="radio" name="quiz" checked={picked === index + 1} onChange={() => {setPicked(index + 1); setSubmitted(false)}} />{option}</label>)}
      <button type="button" disabled={!picked} onClick={() => setSubmitted(true)}>提交答案</button>
      {submitted ? <p role="status">{feedback(picked, correct, options.length)}</p> : null}
    </form>
  )
}

function feedback(picked: number | null, correct: number, count: number) {
  if (!picked) return '请先选择一项。'
  if (!Number.isInteger(correct) || correct < 1 || correct > count) return '本题未提供有效答案。'
  return picked === correct ? '答对了。' : '再想一想，也可以回到原文找线索。'
}

function drawQuiz(section: Element, group: number) {
  const prompt = section.querySelector('p')?.textContent || ''
  const options = [...section.querySelectorAll('li')].map((item) => item.textContent || '')
  const correct = Number(section.querySelector('details')?.getAttribute('data-correct') || '0')
  section.innerHTML = ''
  const title = document.createElement('p')
  title.textContent = prompt
  section.append(title)
  options.forEach((option, index) => {
    const label = document.createElement('label')
    const input = document.createElement('input')
    input.type = 'radio'
    input.name = 'quiz' + group
    input.value = String(index + 1)
    input.onchange = () => { result.textContent = '' }
    label.append(input, document.createTextNode(option))
    section.append(label)
  })
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = '提交答案'
  const result = document.createElement('p')
  button.addEventListener('click', () => {
    const selected = section.querySelector<HTMLInputElement>('input:checked')
    result.textContent = feedback(Number(selected?.value), correct, options.length)
  })
  section.append(button, result)
  result.setAttribute("role","status")
}

function paginate(blocks: Block[], size: number) {
  const pages: { ids: string[]; text: string }[] = []
  let current = { ids: [] as string[], text: '' }
  for (const block of blocks) {
    if (current.text && current.text.length + block.text.length > size) {
      pages.push(current)
      current = { ids: [], text: '' }
    }
    current.ids.push(block.id)
    current.text += `${block.text}\n\n`
  }
  if (current.text) pages.push(current)
  return pages.length ? pages : [{ ids: ['empty'], text: '这一篇没有可重排的正文。' }]
}

function packetText(input: { work: string; title: string; articleId: string; id: string; quote: string; prompt: string }) {
  return `[MYBOOKS]\n篇名　《${input.work}》／${input.title}\n文章 ID　${input.articleId}\n问题 ID　${input.id || 'preview'}\n原文摘录　「${input.quote}」\n我的问题　${input.prompt}\n请结合这个具体例子讲解，并给我一个可以自己做的小练习。`
}

function flash(id: string) {
  const node = document.getElementById(id) || document.querySelector('iframe')?.contentDocument?.getElementById(id)
  node?.scrollIntoView({ block: 'center' })
}
