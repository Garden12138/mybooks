// This reader may share an origin. Only cache its own static, public resources.
const scope = self.registration.scope
const prefix = 'mybooks-v2:' + scope + ':'
const cacheName = prefix + '__BUILD_ID__'
const shell = ['./', './index.html', './manifest.webmanifest', './plates/tokyo-phone.png',
  './plates/tokyo-wide.png', './plates/volumes.png', './plates/folio.png',
  './plates/letter.png', './plates/tokyo-shelf.png', /*ENTRY_ASSETS*/]
const local = path => new URL(path, scope).href
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(shell.map(local))))
})
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith(prefix) && key !== cacheName)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET' || !req.url.startsWith(scope) || req.headers.has('authorization')) return
  const path = req.url.slice(scope.length)
  if (new URL(req.url).search || !(/^(assets|plates|fixtures)\//.test(path) || ['', 'index.html','manifest.webmanifest','icon-192.png','icon-512.png'].includes(path))) return
  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    try {
      const response = await fetch(req)
      if (response.ok && response.status === 200 && !response.redirected && !/no-store|private/i.test(response.headers.get('Cache-Control') || '')) {
        try { await cache.put(req, response.clone()) } catch { /* storage full, serve the network copy */ }
      }
      return response
    } catch {
      const hit = await cache.match(req)
      if (hit) return hit
      if (req.mode === 'navigate') return await cache.match(local('./index.html')) || Response.error()
      return Response.error()
    }
  })())
})
