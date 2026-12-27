import { useState } from 'react'
import { useStore, type ShelfStyle } from './store'

export function Settings() {
  const store = useStore()
  const [safety, setSafety] = useState(false)
  const layout = store.state.layouts[store.state.settings.shelfStyle]
  return (
    <section className="settings">
      <header className="topbar">
        <button type="button" onClick={() => store.setRoute('study')}>返回书房</button>
        <strong>设置</strong>
      </header>
      <div className="settings-body">
        <h2>书房</h2>
        <label>书柜风格
          <select value={store.state.settings.shelfStyle} onChange={(event) => store.setStyle(event.target.value as ShelfStyle)}>
            <option value="minimal">极简现代</option>
            <option value="skeuo">拟物实体</option>
            <option value="canvas">自由画布</option>
            <option value="library">私人图书馆</option>
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={store.state.settings.reducedMotion} onChange={(event) => store.patchSettings({ reducedMotion: event.target.checked })} />减弱动画</label>
        <label className="check"><input type="checkbox" checked={store.state.settings.offline} onChange={(event) => store.patchSettings({ offline: event.target.checked })} />模拟断网</label>
        <h2>布局与同步</h2>
        <p className="hint">当前只保存在本机。以下同步选项用于预览，尚未连接 GitHub。</p>
        {(['content', 'progress', 'layout', 'prefs'] as const).map((key) => (
          <label key={key} className="check">
            <input type="checkbox" checked={store.state.settings.sync[key]} onChange={(event) => store.patchSettings({ sync: { ...store.state.settings.sync, [key]: event.target.checked } })} />
            {key === 'content' ? '出版内容' : key === 'progress' ? '阅读进度与划线' : key === 'layout' ? '书柜布局' : '阅读器偏好'}
          </label>
        ))}
        <p>历史模拟时间：{store.state.settings.lastSyncAt ?? '从未连接远端'}。未同步 {store.state.outbox.length}。</p>
        <button type="button" onClick={() => store.syncNow()}>查看连接状态</button>
        <button type="button" onClick={() => void store.runLab()}>重放两台设备的示例</button>
        {store.ui.lab ? <p>{store.ui.lab}</p> : null}
        <button type="button" onClick={() => download('layout.json', JSON.stringify({ shelfStyle: store.state.settings.shelfStyle, placements: layout }, null, 2))}>复制布局模板</button>
        <label className="file">导入模板，不打开同步
          <input type="file" accept="application/json" onChange={async (event) => {
            const file = event.target.files?.[0]
            if (file) store.applyTemplate(await file.text())
          }} />
        </label>
        <details><summary>开发演练 · 虚构数据</summary>
        <div className="row">
          <button type="button" onClick={() => void store.deliver('demo-day-01')}>重投第一期</button>
          <button type="button" onClick={() => void store.deliver('demo-day-02')}>投递第二期</button>
          <button type="button" onClick={() => void store.reviseCurrent()}>修订正在读的第一期</button>
          <button type="button" onClick={() => store.brokenUpdate()}>模拟半篇失败</button>
        </div>
        <button type="button" onClick={() => setSafety(true)}>查看样本说明</button>
        {safety ? <pre className="packet">{'<script> 与外链请求不会执行。样本只在这个页面说明。'}</pre> : null}

        <button type="button" onClick={() => void store.importLegacyBundled()}>导入虚构旧记录</button>
        <label className="file">导入其他旧记录
          <input type="file" accept="application/json" onChange={async (event) => {
            const file = event.target.files?.[0]
            if (file) store.importLegacyText(await file.text())
          }} />
        </label>
        </details>
        <h2>询问 AI</h2>
        <label className="check"><input type="checkbox" checked={store.state.settings.memoryConsent} onChange={(event) => store.patchSettings({ memoryConsent: event.target.checked })} />允许把确认过的问题留在本机队列</label>
        <button type="button" onClick={() => store.clearQuestions()}>清除本地待办</button>
        <p className="hint">没有连接记忆库。关闭后不会上传。问题 {store.state.questions.length} 条，掌握情况保持未知。</p>
        <label>默认 Agent
          <select value={store.state.settings.agent} onChange={(event) => store.patchSettings({ agent: event.target.value })}>
            {['ChatGPT', 'Claude', 'Gemini', 'Grok', 'Codex'].map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
        <h2>本机</h2>
        <p>存储：{store.ui.storage === 'idb' ? 'IndexedDB' : '仅本次内存'}。目标可见性按本地模拟记录为 {store.state.visibility}。</p>
        <button type="button" onClick={() => store.disconnect()}>断开连接</button>
        <button type="button" onClick={() => { if (window.confirm('将移除本机书库及阅读记录，确定继续吗？')) store.wipe() }}>移除本机副本</button>
        <h2>命令</h2>
        <pre className="packet">{`npm run dev\nnpm test\nnpm run mybooks -- init --library /tmp/mybooks-trial --local`}</pre>
      </div>
      {store.ui.toast && <p className="toast" role="status">{store.ui.toast}</p>}
    </section>
  )
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}
