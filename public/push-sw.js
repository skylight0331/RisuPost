// Minimal Web Push service worker for server-backed RisuPost browsers & iOS Safari PWAs.
self.addEventListener('install', () => {
    self.skipWaiting()
})

self.addEventListener('activate', (event) => {
    event.waitUntil(self.clients.claim())
})

self.addEventListener('push', (event) => {
    let payload = { title: 'RisuPost', body: '새 답변이 도착했습니다.', url: '/', tag: 'risupost-reply' }
    if (event.data) {
        try {
            const parsed = event.data.json()
            if (parsed && typeof parsed === 'object') {
                payload = { ...payload, ...parsed }
            }
        } catch {
            const text = event.data.text()
            if (text) payload.body = text
        }
    }
    event.waitUntil(
        self.registration.showNotification(payload.title || 'RisuPost', {
            body: payload.body || '',
            tag: payload.tag || 'risupost-reply',
            renotify: true,
            data: { url: payload.url || '/' },
        }),
    )
})

self.addEventListener('notificationclick', (event) => {
    event.notification.close()
    const targetUrl = (event.notification.data && event.notification.data.url) || '/'
    event.waitUntil((async () => {
        const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
        for (const client of list) {
            if ('focus' in client) {
                await client.focus()
                return
            }
        }
        if (self.clients.openWindow) {
            await self.clients.openWindow(targetUrl)
        }
    })())
})
