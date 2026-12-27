import { useEffect, useState } from 'react'
import { Reader } from './reader'
import { Settings } from './settings'
import { StoreProvider, useStore } from './store'
import { Study } from './study'

export function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  )
}

function Shell() {
  const store = useStore()
  const [phone, setPhone] = useState(() => window.matchMedia('(max-width: 600px) and (orientation: portrait), (max-aspect-ratio: 7/10), (max-width: 560px)').matches)
  useEffect(() => {
    const media = window.matchMedia('(max-width: 600px) and (orientation: portrait), (max-aspect-ratio: 7/10), (max-width: 560px)')
    const apply = () => setPhone(media.matches)
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [])
  useEffect(() => {
    document.body.className = `theme-${store.state.settings.theme}${store.state.settings.reducedMotion ? ' reduce' : ''}`
  }, [store.state.settings.theme, store.state.settings.reducedMotion])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement).tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (event.key === 'Escape') {
        if (store.ui.dragging || store.ui.route === 'read') return
        if (store.ui.letter) store.closeLetter()
        else if (store.ui.search) store.openSearch(false)
        else if (store.ui.notebook) store.toggleNotebook(false)
        else if (store.ui.chooser) store.closeChooser()
        else if (store.ui.arrange) store.cancelArrange()
        else if (store.ui.route !== 'study') store.setRoute('study')
      }
      if (event.key.toLowerCase() === 'o' && store.ui.route === 'study' && !store.ui.arrange && !store.ui.search && !store.ui.notebook && !store.ui.chooser) store.openLetter()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [store])
  if (!store.ui.ready) return <p className="boot">正在铺开书桌…</p>
  if (store.ui.route === 'read') return <Reader />
  if (store.ui.route === 'settings') return <Settings />
  return <Study phone={phone} />
}
