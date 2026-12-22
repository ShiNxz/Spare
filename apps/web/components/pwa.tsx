'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { clientApi } from '@/lib/client'

/**
 * The site as an app: the service worker (public/sw.js), the install prompt, and this browser's push subscription.
 * iPhone and iPad take push only in the installed app (Add to Home Screen), so the page tells them to install first.
 */

/** Chrome's and Edge's install event; not in TypeScript's DOM types. */
interface InstallPrompt extends Event {
	prompt(): Promise<void>
	userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: InstallPrompt | null = null
const listeners = new Set<() => void>()
const notify = () => {
	for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
	listeners.add(listener)
	return () => void listeners.delete(listener)
}

/** Whether the browser offers to install the app now, and the call that asks. */
export const useInstallPrompt = () => {
	const available = useSyncExternalStore(
		subscribe,
		() => deferred !== null,
		() => false,
	)
	const install = async () => {
		const prompt = deferred
		if (!prompt) return false
		await prompt.prompt()
		const { outcome } = await prompt.userChoice
		deferred = null
		notify()
		return outcome === 'accepted'
	}
	return { available, install }
}

export const isStandalone = () =>
	window.matchMedia('(display-mode: standalone)').matches ||
	(navigator as Navigator & { standalone?: boolean }).standalone === true

/** iPhone and iPad, Safari or any other browser there (all run on WebKit, and none but the installed app gets push). */
export const isIos = () =>
	/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

const register = () => navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })

const bytesOf = (base64url: string) => {
	const raw = atob(
		base64url
			.replace(/-/g, '+')
			.replace(/_/g, '/')
			.padEnd(Math.ceil(base64url.length / 4) * 4, '='),
	)
	return Uint8Array.from(raw, c => c.charCodeAt(0))
}

const sameKey = (key: ArrayBuffer | null | undefined, base64url: string) => {
	if (!key) return false
	const a = new Uint8Array(key)
	const b = bytesOf(base64url)
	return a.length === b.length && a.every((byte, i) => byte === b[i])
}

/** This browser's push subscription, if it has one. */
export const currentSubscription = async (): Promise<PushSubscription | null> => {
	if (!pushSupported()) return null
	const registration = await navigator.serviceWorker.getRegistration('/')
	return (await registration?.pushManager.getSubscription()) ?? null
}

const save = (subscription: PushSubscription) => {
	const { keys } = subscription.toJSON()
	return clientApi().me.devices.post({
		endpoint: subscription.endpoint,
		p256dh: keys?.p256dh ?? '',
		auth: keys?.auth ?? '',
		installed: isStandalone(),
	})
}

/**
 * Asks for permission (from a tap: Safari refuses otherwise), subscribes with the server's key and saves the device.
 * A subscription made with another key could never take our sends, so it is replaced.
 */
export const turnOnPush = async (publicKey: string) => {
	const permission = await Notification.requestPermission()
	if (permission !== 'granted') return { permission, error: null }
	const registration = await register()
	await navigator.serviceWorker.ready
	let subscription = await registration.pushManager.getSubscription()
	if (subscription && !sameKey(subscription.options.applicationServerKey, publicKey)) {
		await subscription.unsubscribe()
		subscription = null
	}
	subscription ??= await registration.pushManager.subscribe({
		userVisibleOnly: true,
		applicationServerKey: bytesOf(publicKey),
	})
	const res = await save(subscription)
	return { permission, error: res.error }
}

/** Stops push in this browser: the API forgets it, then the browser drops the subscription. */
export const turnOffPush = async () => {
	const subscription = await currentSubscription()
	if (!subscription) return
	await clientApi()
		.me.devices.forget.post({ endpoint: subscription.endpoint })
		.catch(() => undefined)
	await subscription.unsubscribe().catch(() => undefined)
}

/**
 * On every page: the service worker, the install event, the app badge cleared once the app is looked at.
 */
export const PwaRuntime = () => {
	useEffect(() => {
		if (!('serviceWorker' in navigator)) return
		register().catch(() => undefined)
		const onPrompt = (event: Event) => {
			deferred = event as InstallPrompt
			notify()
		}
		const onInstalled = () => {
			deferred = null
			notify()
		}
		const clearBadge = () => {
			if (document.visibilityState === 'visible' && 'clearAppBadge' in navigator)
				navigator.clearAppBadge().catch(() => undefined)
		}
		clearBadge()
		window.addEventListener('beforeinstallprompt', onPrompt)
		window.addEventListener('appinstalled', onInstalled)
		document.addEventListener('visibilitychange', clearBadge)
		return () => {
			window.removeEventListener('beforeinstallprompt', onPrompt)
			window.removeEventListener('appinstalled', onInstalled)
			document.removeEventListener('visibilitychange', clearBadge)
		}
	}, [])

	return null
}
