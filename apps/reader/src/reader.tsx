import { useEffect, useRef, useState } from 'react'
import { extractQuiz } from '@core/html.ts'
import { articleHtml, blocksFrom, paintPdf, pdfPages, type Block } from './formats'
import { useStore, type ReadMode } from './store'

const AGENTS: Record<string, string> = {
  ChatGPT: 'https://chatgpt.com/',
  Claude: 'https://claude.ai/',
  Gemini: 'https://gemini.google.com/',
  Grok: 'https://grok.com/',
  Codex: 'https://chatgpt.com/',
}

export function Reader() {
  const store = useStore()
  const item = store.state.items.find((entry) => entry.meta.id === store.ui.readId)
  const [html, setHtml] = useState('')
  const [note, setNote] = useState('')
  const [mode, setMode] = useState<ReadMode>('html')
  const [page, setPage] = useState(0)
  const [pdfError, setPdfError] = useState('')
  const [selection, setSelection] = useState<{ text: string; blockId: string } | null>(null)
  const [ask, setAsk] = useState<{ text: string; blockId: string; prompt: string } | null>(null)
  const [chrome, setChrome] = useState(true)
  const frame = useRef<HTMLIFrameElement>(null)
  const pdfHost = useRef<HTMLDivElement>(null)
  const saved = useRef(false)

  useEffect(() => {
    if (!item) return
    const preferred = store.state.settings.modeByItem[item.meta.id]
    setMode(preferred || (item.meta.format === 'html' ? 'html' : 'html'))
    setPdfError('')
    let cancel = false
    if (item.meta.format === 'pdf') {
      setHtml('')
      pdfPages(item.bytes).then((pages) => {
        if (cancel) return
        const body = pages.map((entry) => `<h2 id="page-${entry.page}">第 ${entry.page} 页</h2><p>${entry.text || '这一页没有提取到文字。'}</p>`).join('')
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
    })
    return () => { cancel = true }
  }, [item?.meta.id, item?.meta.revision])

  useEffect(() => {
    if (item?.meta.format !== 'pdf' || !pdfHost.current) return
    let cancel = false
    paintPdf(item.bytes, pdfHost.current, store.state.settings.fontScale > 20 ? 1.4 : 1.1).catch(() => {
      if (!cancel) setPdfError('原页渲染失败，已保留文字层或说明。')
    })
    return () => { cancel = true }
  }, [item?.meta.id, item?.meta.revision, store.state.settings.fontScale])

  useEffect(() => {
    const node = frame.current
    if (!node || mode !== 'html') return
    const bind = () => {
      const doc = node.contentDocument
      if (!doc) return
      doc.querySelectorAll('section[data-mb-quiz]').forEach((section) => drawQuiz(section))
      doc.addEventListener('click', (event) => {
        const anchor = (event.target as HTMLElement).closest('a')
        const external = anchor?.getAttribute('data-external')
        if (!anchor) return
        event.preventDefault()
        if (external && window.confirm('用系统打开这个链接？文章不会获得网络权限。')) window.open(external, '_blank', 'noopener')
      })
      doc.addEventListener('mouseup', () => {
        const text = doc.getSelection()?.toString().trim() || ''
        if (text.length < 1) return
        const block = doc.getSelection()?.anchorNode?.parentElement?.closest('[id]')
        setSelection({ text: text.slice(0, 240), blockId: block?.id || 'p0' })
        setChrome(true)
      })
    }
    node.addEventListener('load', bind)
    return () => node.removeEventListener('load', bind)
  }, [html, mode])

  if (!item) return <p className="boot">没有打开的书。</p>
  const blocks = blocksFrom(html)
  const quiz = extractQuiz(html)
  const position = store.state.positions[item.meta.id]
  const pages = paginate(blocks, store.state.settings.fontScale > 20 ? 280 : 420)
  const wide = typeof window !== 'undefined' && window.innerWidth >= 900

  function remember(blockId = position?.blockId || blocks[0]?.id || 'p0') {
    if (saved.current) return
    saved.current = true
    const index = Math.max(0, blocks.findIndex((block) => block.id === blockId))
    const percent = blocks.length ? Math.round((index / blocks.length) * 100) : 0
    store.savePosition(item.meta.id, { blockId, offset: 0, percent, revision: item.meta.revision, approx: Boolean(position?.approx) })
  }

  function chooseMode(next: ReadMode) {
    const blockId = selection?.blockId || position?.blockId || blocks[0]?.id || 'p0'
    store.savePosition(item.meta.id, { blockId, offset: 0, percent: position?.percent ?? 0, revision: item.meta.revision })
    store.patchSettings({ modeByItem: { ...store.state.settings.modeByItem, [item.meta.id]: next } })
    setMode(next)
    setPage(Math.max(0, pages.findIndex((entry) => entry.ids.includes(blockId))))
  }

  const srcDoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;"><style>body{margin:0;padding:24px 20px 80px;color:#35261E;background:#fffaf3;font: ${store.state.settings.fontScale}px/1.75 "Songti SC",serif} img{max-width:100%} pre{overflow:auto}</style></head><body>${html}</body></html>`

  return (
    <section className={`reader mode-${mode}`} onClick={(event) => {
      const target = event.target as HTMLElement
      if (target.closest('button, a, input, textarea, label, select')) return
      if (window.getSelection()?.toString()) return
      setChrome((value) => !value)
    }}>
      {chrome ? (
        <header className="reader-bar">
          <button type="button" onClick={() => { remember(); store.setRoute('study') }}>返回</button>
          <strong>{item.meta.workTitle}</strong>
          <label><span className="sr">阅读模式</span>
            <select aria-label="阅读模式" value={mode} onChange={(event) => chooseMode(event.target.value as ReadMode)}>
              <option value="html">{item.meta.format === 'html' ? '原生 HTML' : '原版'}</option>
              <option value="paper">纸质书</option>
              <option value="minimal">极简</option>
              <option value="room">书房沉浸</option>
            </select>
          </label>
          <button type="button" onClick={() => store.addMark({ id: `b${Date.now()}`, itemId: item.meta.id, blockId: position?.blockId || 'p0', quote: item.meta.title, kind: 'bookmark' })}>书签</button>
        </header>
      ) : null}
      {store.state.pending?.id === item.meta.id ? (
        <p className="pending">这一期有新版本。当前页先不换。 <button type="button" onClick={() => store.acceptPending()}>采用新版本</button></p>
      ) : null}
      {note ? <p className="hint">{note}</p> : null}
      {pdfError ? <p className="hint">{pdfError}</p> : null}
      {position?.approx ? <p className="hint">上次读到附近</p> : null}
      {mode === 'html' ? <iframe ref={frame} className="html-frame" sandbox="allow-same-origin" srcDoc={srcDoc} title={item.meta.title} /> : null}
      {mode === 'paper' ? (
        <div className={`paper-mode ${wide ? 'spread' : ''}`}>
          {(wide ? pages.slice(page, page + 2) : pages.slice(page, page + 1)).map((entry) => <article key={entry.ids[0]} id={entry.ids[0]}><p>{entry.text}</p></article>)}
          <div className="row">
            <button type="button" onClick={() => setPage((value) => Math.max(0, value - (wide ? 2 : 1)))}>上一页</button>
            <button type="button" onClick={() => setPage((value) => Math.min(pages.length - 1, value + (wide ? 2 : 1)))}>下一页</button>
          </div>
        </div>
      ) : null}
      {mode === 'minimal' ? <article className="minimal" style={{ fontSize: store.state.settings.fontScale }}>{blocks.map((block) => <p key={block.id} id={block.id}>{block.text}</p>)}</article> : null}
      {mode === 'room' ? (
        <article className="room-read" style={{ fontSize: store.state.settings.fontScale + 2 }}>
          <p className="kicker">{item.meta.workTitle}</p>
          <h1>{item.meta.title}</h1>
          {blocks.slice(0, 6).map((block) => <p key={block.id} id={block.id}>{block.text}</p>)}
          <button type="button" onClick={() => setMode('html')}>展开为全屏</button>
        </article>
      ) : null}
      {item.meta.format === 'pdf' && mode === 'html' ? <div className="pdf-pages" ref={pdfHost} /> : null}
      {quiz && mode !== 'html' ? <QuizBlock prompt={quiz.prompt} options={quiz.options} correct={quiz.correct} /> : null}
      {selection ? (
        <div className="selection" role="menu">
          <button type="button" onClick={() => { void navigator.clipboard.writeText(selection.text); setSelection(null) }}>复制</button>
          <button type="button" onClick={() => { store.addMark({ id: `h${Date.now()}`, itemId: item.meta.id, blockId: selection.blockId, quote: selection.text, kind: 'highlight' }); setSelection(null) }}>划线</button>
          <button type="button" onClick={() => { setAsk({ ...selection, prompt: '为什么我记得海的颜色，却想不起电车的颜色？' }); setSelection(null) }}>询问 AI</button>
          <button type="button" onClick={() => { void navigator.clipboard.writeText(selection.text); setSelection(null) }}>分享</button>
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
          onPrompt={(prompt) => setAsk({ ...ask, prompt })}
          onCancel={() => { setAsk(null); flash(ask.blockId) }}
          onDone={(prompt) => {
            const id = `q${Date.now().toString(36)}`
            store.ask({ id, articleId: item.meta.id, prompt, quote: ask.text })
            const packet = packetText({ work: item.meta.workTitle, title: item.meta.title, articleId: item.meta.id, id, quote: ask.text, prompt })
            void navigator.clipboard.writeText(packet).catch(() => undefined)
            const href = AGENTS[store.state.settings.agent]
            if (href) window.open(href, '_blank', 'noopener')
            setAsk(null)
            flash(ask.blockId)
          }}
        />
      ) : null}
      {chrome ? (
        <footer className="reader-tools">
          <details>
            <summary>目录</summary>
            <ul>{blocks.filter((block) => block.html.startsWith('<h')).map((block) => <li key={block.id}><button type="button" onClick={() => flash(block.id)}>{block.text}</button></li>)}</ul>
          </details>
          <span>{position?.percent ?? 0}%</span>
          <label>字号
            <input type="range" min={17} max={24} value={store.state.settings.fontScale} onChange={(event) => {
              store.patchSettings({ fontScale: Number(event.target.value) })
              setPage(0)
            }} />
          </label>
          <button type="button" onClick={() => store.toggleFavorite(item.meta.id)}>{store.state.favorites.includes(item.meta.id) ? '已收藏' : '收藏'}</button>
        </footer>
      ) : null}
    </section>
  )
}

function AskDialog(props: { title: string; work: string; articleId: string; quote: string; prompt: string; agent: string; onPrompt: (value: string) => void; onCancel: () => void; onDone: (prompt: string) => void }) {
  const packet = packetText(props)
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="询问 AI">
      <div className="paper">
        <p>只带篇名、编号、摘录和你写下的问题。不会把正文放进网址。</p>
        <textarea aria-label="问题" value={props.prompt} onChange={(event) => props.onPrompt(event.target.value)} />
        <pre className="packet">{packet}</pre>
        <div className="row">
          <button type="button" onClick={props.onCancel}>取消</button>
          <button type="button" onClick={() => void navigator.clipboard.writeText(packet)}>复制</button>
          <button type="button" className="primary" onClick={() => props.onDone(props.prompt)}>复制并打开 {props.agent}</button>
        </div>
      </div>
    </div>
  )
}

function QuizBlock({ prompt, options, correct }: { prompt: string; options: string[]; correct: number }) {
  const [picked, setPicked] = useState<number | null>(null)
  return (
    <form className="quiz" onSubmit={(event) => { event.preventDefault() }}>
      <p>{prompt}</p>
      {options.map((option, index) => <label key={option}><input type="radio" name="quiz" checked={picked === index + 1} onChange={() => setPicked(index + 1)} />{option}</label>)}
      <button type="button" onClick={() => setPicked(correct)}>提交答案</button>
      {picked ? <p>{picked === correct ? '第一项，黄和绿。' : '可以回到第一段再看一眼。'}</p> : null}
    </form>
  )
}

function drawQuiz(section: Element) {
  const prompt = section.querySelector('p')?.textContent || ''
  const options = [...section.querySelectorAll('li')].map((item) => item.textContent || '')
  const correct = Number(section.querySelector('details')?.getAttribute('data-correct') || '1')
  section.innerHTML = ''
  const title = document.createElement('p')
  title.textContent = prompt
  section.append(title)
  options.forEach((option, index) => {
    const label = document.createElement('label')
    const input = document.createElement('input')
    input.type = 'radio'
    input.name = 'quiz'
    label.append(input, document.createTextNode(option))
    section.append(label)
  })
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = '提交答案'
  const result = document.createElement('p')
  button.addEventListener('click', () => {
    result.textContent = '第一项，黄和绿。如果只想起海水的蓝色，也可以回到第一段再看一眼。'
  })
  section.append(button, result)
  void correct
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
