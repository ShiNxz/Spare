'use client'

import { BRAND_NAME } from 'core'
import { Fingerprint } from 'lucide-react'
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from 'react'
import { flushSync } from 'react-dom'
import { clientApi } from '@/lib/client'
import { Art } from './art'
import { currentSubscription } from './pwa'
import { LOCK_COOKIE } from './settings/lock-cookie'
import { Button } from './ui'

/**
 * Hides the app on this device behind Face ID, a fingerprint or the device's code. It is a curtain, not a second
 * sign-in: the browser makes a passkey, and asking for it again proves that the device's owner is here. Nothing is
 * sent to the server, so it works offline. The passkey's id stays in localStorage; the cookie only says "locked", so
 * the server draws the curtain and not the amounts.
 */
const KEY = 'yitra-lock'
export const LOCK_MINUTES = [1, 5, 15] as const
export type LockMinutes = (typeof LOCK_MINUTES)[number]

interface Saved {
	id: string
	minutes: LockMinutes
}

const listeners = new Set<() => void>()
const notify = () => {
	for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
	listeners.add(listener)
	return () => void listeners.delete(listener)
}

const read = (): Saved | null => {
	try {
		const value = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null
		if (!value || typeof value.id !== 'string' || !value.id) return null
		return { id: value.id, minutes: LOCK_MINUTES.find(m => m === value.minutes) ?? 5 }
	} catch {
		return null
	}
}
const mark = (on: boolean) => {
	const secure = window.location.protocol === 'https:' ? '; secure' : ''
	// biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is missing in Safari.
	document.cookie = `${LOCK_COOKIE}=${on ? 1 : ''}; path=/; samesite=lax; max-age=${on ? 31_536_000 : 0}${secure}`
}

/** In memory only: every fresh load of the app starts locked. */
let opened = false
let asking = false
/** Once a page is locked only the owner opens it: a lock that was forgotten (signing out, here or in another tab) does not. */
let shut = false
const isLocked = () => {
	if (opened) return false
	if (read()) shut = true
	return shut
}

const encode = (bytes: ArrayBuffer) =>
	btoa(String.fromCharCode(...new Uint8Array(bytes)))
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '')
const decode = (text: string) =>
	Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0))
const random = (size: number) => crypto.getRandomValues(new Uint8Array(size))

export const lockSupported = async (): Promise<boolean> => {
	try {
		return (
			window.isSecureContext &&
			'PublicKeyCredential' in window &&
			(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
		)
	} catch {
		return false
	}
}

/** Makes the passkey (the device asks for the face or finger now) and turns the lock on. False when it was cancelled. */
export const turnOnLock = async (minutes: LockMinutes): Promise<boolean> => {
	asking = true
	try {
		const made = (await navigator.credentials.create({
			publicKey: {
				challenge: random(32),
				rp: { name: BRAND_NAME },
				user: { id: random(16), name: 'נעילת המסך', displayName: 'נעילת המסך' },
				pubKeyCredParams: [
					{ type: 'public-key', alg: -7 },
					{ type: 'public-key', alg: -257 },
				],
				authenticatorSelection: {
					authenticatorAttachment: 'platform',
					userVerification: 'required',
					residentKey: 'discouraged',
				},
				attestation: 'none',
				timeout: 60_000,
			},
		})) as PublicKeyCredential | null
		if (!made) return false
		localStorage.setItem(KEY, JSON.stringify({ id: encode(made.rawId), minutes } satisfies Saved))
		opened = true
		mark(true)
		notify()
		return true
	} catch {
		return false
	} finally {
		asking = false
	}
}

/** Asks for the face, the finger or the device's code. */
export const askOwner = async (): Promise<boolean> => {
	const saved = read()
	if (!saved || asking) return false
	asking = true
	try {
		const id = decode(saved.id)
		const got = (await navigator.credentials.get({
			publicKey: {
				challenge: random(32),
				allowCredentials: [{ type: 'public-key', id, transports: ['internal'] }],
				userVerification: 'required',
				timeout: 60_000,
			},
		})) as PublicKeyCredential | null
		if (!got || encode(got.rawId) !== saved.id) return false
		// Bit 2 of the flags: the device checked who it is, not only that somebody touched it.
		const flags = new Uint8Array((got.response as AuthenticatorAssertionResponse).authenticatorData)[32] ?? 0
		return (flags & 4) !== 0
	} catch {
		return false
	} finally {
		asking = false
	}
}

export const setLockMinutes = (minutes: LockMinutes) => {
	const saved = read()
	if (saved) localStorage.setItem(KEY, JSON.stringify({ ...saved, minutes }))
	notify()
}

/** Forgets the lock on this device: after the owner turned it off, or after signing out. */
export const clearLock = () => {
	const saved = read()
	try {
		localStorage.removeItem(KEY)
	} catch {}
	mark(false)
	if (saved) {
		// Lets the device drop the passkey too, where the browser knows how.
		const signal = (
			window.PublicKeyCredential as unknown as {
				signalUnknownCredential?: (input: { rpId: string; credentialId: string }) => Promise<void>
			}
		)?.signalUnknownCredential
		signal
			?.call(window.PublicKeyCredential, { rpId: window.location.hostname, credentialId: saved.id })
			.catch(() => undefined)
	}
	notify()
}

const minutesNow = () => read()?.minutes ?? null
/** The lock on this device: after how many minutes away, or null when it is off (and while the server renders). */
export const useLockMinutes = () => useSyncExternalStore(subscribe, minutesNow, () => null)

/**
 * Signs out: this browser's notifications first (they say amounts, and only a signed-in person can stop them), then the
 * session, the lock, and on to sign-in. False when the server did not answer.
 */
export const signOut = async (): Promise<boolean> => {
	try {
		const subscription = await currentSubscription().catch(() => null)
		if (subscription) await clientApi().me.devices.forget.post({ endpoint: subscription.endpoint })
		const res = await fetch('/api/auth/sign-out', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: '{}',
		})
		if (!res.ok) return false
		await subscription?.unsubscribe().catch(() => undefined)
	} catch {
		return false
	}
	leave()
	return true
}
/** The account or the session is gone: forget the lock and go to sign-in with a fresh page. */
export const leave = () => {
	clearLock()
	window.location.replace('/sign-in')
}

const Hint = createContext(false)
/** Tells the server's render that this device is locked (from the cookie). */
export const LockHint = ({ on, children }: { on: boolean; children: ReactNode }) => <Hint value={on}>{children}</Hint>

const Curtain = () => {
	const [busy, setBusy] = useState(false)
	const [leaving, setLeaving] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const tried = useRef(false)

	const open = useCallback(async (byTap: boolean) => {
		setBusy(true)
		setError(null)
		if (await askOwner()) {
			opened = true
			notify()
			return
		}
		setBusy(false)
		if (byTap) setError('הזיהוי לא הצליח. אפשר לנסות שוב, או להיכנס מחדש עם הטלפון')
	}, [])
	// Asked for once by itself; some browsers want a tap first, and then the button is there.
	useEffect(() => {
		const start = () => {
			if (tried.current || document.visibilityState !== 'visible' || !read()) return
			tried.current = true
			void open(false)
		}
		start()
		document.addEventListener('visibilitychange', start)
		return () => document.removeEventListener('visibilitychange', start)
	}, [open])

	return (
		<main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6 text-center">
			<span className="flex size-32 items-center justify-center rounded-full bg-act-soft">
				<Art name="pig" size={84} />
			</span>
			<div>
				<h1 className="text-[25px] font-bold">{BRAND_NAME} נעולה</h1>
				<p className="mt-1 text-mute">פותחים עם הפנים, טביעת האצבע או קוד המכשיר</p>
			</div>
			<div className="flex w-full max-w-xs flex-col gap-3">
				<Button variant="primary" size="lg" wide busy={busy} disabled={leaving} onClick={() => void open(true)}>
					{busy ? null : <Fingerprint size={24} aria-hidden="true" />}
					לפתוח
				</Button>
				<Button
					variant="quiet"
					wide
					busy={leaving}
					onClick={async () => {
						setLeaving(true)
						setError(null)
						if (await signOut()) return
						setLeaving(false)
						setError('אין חיבור לשרת, אז אי אפשר להיכנס מחדש כרגע')
					}}
				>
					להיכנס מחדש עם הטלפון
				</Button>
			</div>
			<p role="alert" className="min-h-10 max-w-xs text-sm text-bad">
				{error}
			</p>
		</main>
	)
}

/** Everything inside is taken off the page while the app is locked. */
export const AppLock = ({ children }: { children: ReactNode }) => {
	const hint = useContext(Hint)
	const locked = useSyncExternalStore(subscribe, isLocked, () => hint)
	const [covered, setCovered] = useState(false)

	useEffect(() => {
		// The cookie follows localStorage: either may be cleared alone.
		mark(read() !== null)
		let leftAt: number | null = null
		// The lock was turned off or the person signed out in another tab. What this page hides stays hidden, and the page
		// loads again: into sign-in, or open when the owner turned the lock off.
		const onStorage = () => {
			if (!read() && (isLocked() || leftAt !== null)) window.location.reload()
			else notify()
		}
		const onChange = () => {
			const saved = read()
			if (!saved && leftAt !== null && document.visibilityState === 'visible') window.location.reload()
			if (!saved || asking) return
			if (document.visibilityState === 'hidden') {
				leftAt = Date.now()
				// Before the phone takes its picture for the app switcher, where it lets us.
				flushSync(() => setCovered(true))
				return
			}
			if (leftAt !== null && Date.now() - leftAt >= saved.minutes * 60_000) {
				opened = false
				notify()
			}
			leftAt = null
			setCovered(false)
		}
		document.addEventListener('visibilitychange', onChange)
		window.addEventListener('storage', onStorage)
		return () => {
			document.removeEventListener('visibilitychange', onChange)
			window.removeEventListener('storage', onStorage)
		}
	}, [])

	if (locked) return <Curtain />
	return (
		<>
			{children}
			{covered ? (
				<div aria-hidden="true" className="fixed inset-0 z-50 flex items-center justify-center bg-bg">
					<Art name="pig" size={84} />
				</div>
			) : null}
		</>
	)
}
