/// <reference lib="webworker" />
/**
 * Service worker : app disponible hors ligne (consultation des campagnes),
 * polices et musique en cache, rappels doux via la synchro périodique.
 * Les appels à api.anthropic.com ne sont JAMAIS mis en cache.
 */
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { CacheFirst, StaleWhileRevalidate } from 'workbox-strategies'
import { ExpirationPlugin } from 'workbox-expiration'

declare let self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (string | { url: string; revision: string | null })[] }

precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')))

registerRoute(({ url }) => url.origin === 'https://fonts.googleapis.com', new StaleWhileRevalidate({ cacheName: 'polices-css' }))
registerRoute(({ url }) => url.origin === 'https://fonts.gstatic.com', new CacheFirst({ cacheName: 'polices', plugins: [new ExpirationPlugin({ maxEntries: 30, maxAgeSeconds: 365 * 86400 })] }))
registerRoute(({ url }) => url.pathname.includes('/audio/'), new CacheFirst({ cacheName: 'audio', plugins: [new ExpirationPlugin({ maxEntries: 40 })] }))

self.addEventListener('message', (e) => {
  if (e.data?.type === 'SKIP_WAITING') void self.skipWaiting()
})

/** Dernière campagne jouée, lue directement dans IndexedDB. */
function lastCampaign(): Promise<{ title: string; lastPlayedAt: number; turns: { narration: string }[] } | null> {
  return new Promise((resolve) => {
    const req = indexedDB.open('taverne')
    req.onerror = () => resolve(null)
    req.onsuccess = () => {
      try {
        const tx = req.result.transaction('campaigns', 'readonly')
        const all = tx.objectStore('campaigns').getAll()
        all.onsuccess = () => {
          const list = (all.result as { title: string; lastPlayedAt: number; turns: { narration: string }[] }[]).sort((a, b) => b.lastPlayedAt - a.lastPlayedAt)
          resolve(list[0] ?? null)
        }
        all.onerror = () => resolve(null)
      } catch {
        resolve(null)
      }
    }
  })
}

self.addEventListener('periodicsync', (event: Event) => {
  const e = event as ExtendableEvent & { tag: string }
  if (e.tag !== 'taverne-rappel') return
  e.waitUntil(
    (async () => {
      const h = new Date().getHours()
      if (h < 9 || h >= 21) return // jamais la nuit
      const c = await lastCampaign()
      if (!c || Date.now() - c.lastPlayedAt < 20 * 3600 * 1000) return
      const last = c.turns[c.turns.length - 1]?.narration ?? ''
      const sentences = last.split(/(?<=[.!?…])\s+/).filter(Boolean)
      await self.registration.showNotification(c.title, { body: sentences[sentences.length - 1] ?? 'Le narrateur vous attend.', icon: 'icon-192.png', tag: 'taverne-rappel' })
    })(),
  )
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(self.clients.openWindow(self.registration.scope))
})
