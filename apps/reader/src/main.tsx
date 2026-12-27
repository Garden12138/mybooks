import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles.css'
import './study.css'

document.documentElement.style.setProperty('--room-image', `url("${import.meta.env.BASE_URL}plates/tokyo-wide.png")`)
const root = document.getElementById('root')
if (!root) throw new Error('missing root')
createRoot(root).render(<App />)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined)
  })
}
