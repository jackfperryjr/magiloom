// L4NT3RN PWA service worker. Provides installability and Web Push. It does NOT
// cache the app shell — the client needs a live WebSocket to be useful, so there's
// no meaningful offline mode; keeping it cache-free avoids stale-bundle headaches.

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

// A pass-through fetch handler (no caching) — its presence helps installability
// across browsers.
self.addEventListener('fetch', () => { /* default network handling */ })

// The standalone mission control page (?control=1) shows no toasts and can't open a
// prompt, so an alert must neither be held back for it nor be sent to it.
const isGame = (client) => !new URL(client.url).searchParams.has('control')

// Web Push: the server (magiserver push.ts) sends { title, body, tag, url? } when a
// user's alert rule matches, even while this PWA is closed. `url` (game prompts)
// names the session the prompt came from: ./?prompt=<conn>.
self.addEventListener('push', (event) => {
  let data = { title: 'L4NT3RN', body: '' }
  try { if (event.data) data = event.data.json() } catch { /* keep default */ }
  event.waitUntil((async () => {
    // Don't double-notify: if a window is focused, the in-app toast already
    // covers this (mentions/whispers/custom alerts all show live in the app).
    const clients = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(isGame)
    if (clients.some((c) => c.focused || c.visibilityState === 'visible')) return
    await self.registration.showNotification(data.title || 'L4NT3RN', {
      body: data.body || '',
      tag: data.tag,
      data: { url: data.url || '' },
      icon: './android-chrome-192x192.png',
      badge: './android-chrome-192x192.png',
    })
  })())
})

// A running app is focused and told which session to open (App.tsx); with none
// running, the app is opened with it in the URL.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || ''
  let conn = ''
  try { conn = new URL(url, self.registration.scope).searchParams.get('prompt') || '' } catch { /* none */ }
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((all) => {
      const clients = all.filter(isGame)
      for (const c of clients) {
        if ('focus' in c) {
          if (conn) c.postMessage({ type: 'open-prompt', conn })
          return c.focus()
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url || './')
    }),
  )
})
