/**
 * Limits per address for routes anyone may call, and per person for the signed-in ones. In memory, one API
 * process (Seylo runs one replica), fixed windows; a restart forgets them, which only ever lets more through.
 *
 * The client's address is Better Auth's reading of X-Forwarded-For with TRUSTED_PROXIES (the hops are stripped from
 * the right, so a forged header does not move a request to a new bucket). Without one (a direct call in dev, a test)
 * every request shares one bucket, so the limits stay generous.
 */
import type { RateLimit } from 'core'
import { getIP } from 'better-auth/api'

export interface RateLimiter {
	/**
	 * Counts one request; false (and the seconds to wait) once the address is over the limit in this window. With null
	 * for the request the bucket alone is counted: one person has one allowance, whatever addresses they come from.
	 */
	take(bucket: string, request: Request | null, limit: RateLimit): { ok: true } | { ok: false; retryAfter: number }
}

/** Past this many counters the expired ones are dropped; past twice as many, all of them (a flood of addresses). */
const SWEEP_AT = 50_000

export const createRateLimiter = (options: {
	enabled: boolean
	trustedProxies: string[]
	now?: () => number
}): RateLimiter => {
	const now = options.now ?? Date.now
	const windows = new Map<string, { start: number; count: number; until: number }>()
	const addressOf = (request: Request) =>
		getIP(request, { advanced: { ipAddress: { trustedProxies: options.trustedProxies } } }) ?? 'unknown'

	const sweep = (at: number) => {
		for (const [key, window] of windows) if (window.until <= at) windows.delete(key)
		if (windows.size > SWEEP_AT * 2) windows.clear()
	}

	return {
		take(bucket, request, limit) {
			if (!options.enabled) return { ok: true }
			const at = now()
			if (windows.size > SWEEP_AT) sweep(at)
			const key = request ? `${bucket}|${addressOf(request)}` : bucket
			let window = windows.get(key)
			if (!window || window.until <= at) {
				window = { start: at, count: 0, until: at + limit.windowMs }
				windows.set(key, window)
			}
			window.count++
			if (window.count <= limit.max) return { ok: true }
			return { ok: false, retryAfter: Math.max(1, Math.ceil((window.until - at) / 1000)) }
		},
	}
}

/**
 * What one person may ask for in a minute, through the site, and as much again through AI apps. The busiest screen, the home page while a
 * bank is being read, makes 13 calls every 10 seconds.
 */
export const PERSON_LIMIT: RateLimit = { windowMs: 60_000, max: 300 }

/** Runs one person's heavy work a few at a time. More than that waits its turn: nobody is refused, and others get in. */
export type Turns = <T>(userId: string, work: () => Promise<T>) => Promise<T>

export const createTurns = (most = 3): Turns => {
	const lines = new Map<string, { running: number; waiting: (() => void)[] }>()
	return async (userId, work) => {
		const line = lines.get(userId) ?? { running: 0, waiting: [] }
		lines.set(userId, line)
		// Whoever ends hands its place over, so the count does not move.
		if (line.running >= most) await new Promise<void>(resolve => line.waiting.push(resolve))
		else line.running++
		try {
			return await work()
		} finally {
			const next = line.waiting.shift()
			if (next) next()
			else if (--line.running === 0) lines.delete(userId)
		}
	}
}
