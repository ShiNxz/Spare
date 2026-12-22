/*
 * Spare's service worker, hand-written and small: push notifications, what a tap on one opens, and an offline page
 * when a page cannot load. It caches nothing else (pages always load fresh, and no balance is left on the
 * device), and never touches the API.
 */
const CACHE = 'spare-offline-v2'
const OFFLINE = '/offline.html'
const SKIP = /^\/api(\/|$)/

self.addEventListener('install', event => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then(cache => cache.addAll([OFFLINE, '/icons/icon-192.png']))
			.then(() => self.skipWaiting()),
	)
})

self.addEventListener('activate', event => {
	event.waitUntil(
		(async () => {
			const names = await caches.keys()
			await Promise.all(names.filter(name => name !== CACHE).map(name => caches.delete(name)))
			// The page's own request starts while the worker wakes, so having a worker costs a page load nothing.
			if (self.registration.navigationPreload) await self.registration.navigationPreload.enable()
			await self.clients.claim()
		})(),
	)
})

/* Pages go to the network as always; only when it fails does the offline page answer. */
self.addEventListener('fetch', event => {
	const request = event.request
	if (request.mode !== 'navigate') return
	const url = new URL(request.url)
	if (url.origin !== self.location.origin || SKIP.test(url.pathname)) return
	event.respondWith(
		(async () => {
			try {
				const preloaded = await event.preloadResponse
				return preloaded || (await fetch(request))
			} catch {
				return (await caches.match(OFFLINE)) || Response.error()
			}
		})(),
	)
})

/* A path on this origin, else the front door: a push never opens another site. */
const safePath = value => (typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : '/')

/* A push carries a title, a line and where to open (lib/notifications.ts). */
self.addEventListener('push', event => {
	let data = {}
	try {
		data = event.data ? event.data.json() : {}
	} catch {
		data = { title: 'Spare', body: event.data ? event.data.text() : '' }
	}
	event.waitUntil(
		(async () => {
			await self.registration.showNotification(data.title || 'Spare', {
				body: data.body || '',
				dir: 'auto',
				icon: '/icons/icon-192.png',
				badge: '/icons/badge-96.png',
				tag: data.tag,
				renotify: Boolean(data.tag),
				data: { url: safePath(data.url) },
			})
			// The installed app's icon counts what is still on screen; the app clears it when it is opened.
			if (self.navigator.setAppBadge) {
				const shown = await self.registration.getNotifications()
				await self.navigator.setAppBadge(shown.length).catch(() => undefined)
			}
		})(),
	)
})

/* A tap opens the page the notification is about, in a window that is already open when there is one. */
self.addEventListener('notificationclick', event => {
	event.notification.close()
	const target = new URL(safePath(event.notification.data?.url), self.location.origin).href
	event.waitUntil(
		(async () => {
			const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
			const panel = windows.find(client => {
				const url = new URL(client.url)
				return url.origin === self.location.origin && !SKIP.test(url.pathname)
			})
			if (panel) {
				await panel.focus()
				try {
					await panel.navigate(target)
					return
				} catch {
					// A window this worker does not control cannot be sent elsewhere: open a new one.
				}
			}
			await self.clients.openWindow(target)
		})(),
	)
})

/* The browser replaced the subscription (it expired or was rotated): subscribe again and tell the API. */
self.addEventListener('pushsubscriptionchange', event => {
	event.waitUntil(
		(async () => {
			const old = event.oldSubscription
			const subscription =
				event.newSubscription ||
				(old?.options && (await self.registration.pushManager.subscribe(old.options).catch(() => null)))
			if (!subscription) return
			const json = subscription.toJSON()
			await fetch('/api/me/devices', {
				method: 'POST',
				credentials: 'include',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					endpoint: json.endpoint,
					p256dh: json.keys?.p256dh,
					auth: json.keys?.auth,
					installed: true,
				}),
			}).catch(() => undefined)
		})(),
	)
})
