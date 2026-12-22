/**
 * Web Push (VAPID) to a person's devices: the installed app, or the browser where they turned notifications
 * on. Endpoints are held to the browsers' own push services when they are saved and again before each send (core
 * isPushEndpoint), so a send never reaches an address inside our network.
 */
import { isPushEndpoint, PUSH_DEVICES_MAX } from 'core'
import { and, type Database, desc, eq, inArray, notInArray, type PushDevice, pushDevices, sql } from 'db'
import webpush from 'web-push'
import type { ApiEnv } from '../env'
import type { Logger } from './logger'

export interface PushMessage {
	title: string
	body: string
	/** A path in the app, opened when the notification is tapped. */
	url: string
	/** Notifications with the same tag replace each other on the device. */
	tag?: string
}

/** One device's answer: delivered, gone for good (deleted), refused this once, or worth another try later. */
type Outcome = 'sent' | 'gone' | 'refused' | 'retry'

/** Sends one encrypted payload; throws what web-push throws (`statusCode` on an HTTP answer). */
export type PushTransport = (
	device: Pick<PushDevice, 'endpoint' | 'p256dh' | 'auth'>,
	payload: string,
	vapid: NonNullable<ApiEnv['vapid']>,
) => Promise<unknown>

const webPushTransport: PushTransport = (device, payload, vapid) =>
	webpush.sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, payload, {
		vapidDetails: vapid,
		// A day late still says something; after that it is noise.
		TTL: 86_400,
		timeout: 10_000,
		urgency: 'high',
	})

/** After this many failed sends in a row a device is dropped. */
const MAX_FAILURES = 5

export interface PushSender {
	/** The public VAPID key the browser subscribes with; null when push is off (no keys in the environment). */
	publicKey: string | null
	/**
	 * Sends to each device its own message . `retry` is true when nothing was
	 * delivered and at least one device may take it later (the push service was down, or answered 429 or 5xx).
	 */
	send(
		devices: PushDevice[],
		messageFor: (device: PushDevice) => PushMessage,
	): Promise<{ sent: number; retry: boolean }>
}

export const createPushSender = (deps: {
	db: Database
	vapid: ApiEnv['vapid']
	logger: Logger
	transport?: PushTransport
}): PushSender => {
	const transport = deps.transport ?? webPushTransport
	const vapid = deps.vapid

	const sendOne = async (device: PushDevice, message: PushMessage): Promise<Outcome> => {
		if (!vapid) return 'refused'
		if (!isPushEndpoint(device.endpoint)) {
			await deps.db.delete(pushDevices).where(eq(pushDevices.id, device.id))
			return 'gone'
		}
		try {
			await transport(device, JSON.stringify(message), vapid)
			await deps.db
				.update(pushDevices)
				.set({ failures: 0, lastSentAt: new Date() })
				.where(eq(pushDevices.id, device.id))
			return 'sent'
		} catch (error) {
			const status = (error as { statusCode?: unknown }).statusCode
			const code = typeof status === 'number' ? status : null
			// 404 and 410: the browser unsubscribed or the subscription expired. Everything else counts toward the limit.
			if (code === 404 || code === 410 || device.failures + 1 >= MAX_FAILURES) {
				await deps.db.delete(pushDevices).where(eq(pushDevices.id, device.id))
				deps.logger.info('push device dropped', { deviceId: device.id, status: code })
				return 'gone'
			}
			await deps.db
				.update(pushDevices)
				.set({ failures: sql`${pushDevices.failures} + 1` })
				.where(eq(pushDevices.id, device.id))
			deps.logger.info('push send failed', { deviceId: device.id, status: code })
			return code === null || code === 429 || code >= 500 ? 'retry' : 'refused'
		}
	}

	return {
		publicKey: vapid?.publicKey ?? null,
		send: async (devices, messageFor) => {
			const outcomes = await Promise.all(devices.map(device => sendOne(device, messageFor(device))))
			const sent = outcomes.filter(outcome => outcome === 'sent').length
			return { sent, retry: sent === 0 && outcomes.includes('retry') }
		},
	}
}

/** The first 16 hex of the endpoint's SHA-256: the app tells "this device" apart without the endpoint itself. */
export const endpointKey = (endpoint: string): string =>
	new Bun.CryptoHasher('sha256').update(endpoint).digest('hex').slice(0, 16)

export const deviceView = (device: PushDevice) => ({
	id: device.id,
	key: endpointKey(device.endpoint),
	label: device.label,
	lastSentAt: device.lastSentAt?.toISOString() ?? null,
	createdAt: device.createdAt.toISOString(),
})

export const listDevices = (db: Database, userId: string) =>
	db.select().from(pushDevices).where(eq(pushDevices.userId, userId)).orderBy(desc(pushDevices.createdAt))

/**
 * Saves a browser's subscription for this person. The same endpoint signed in as someone else moves to this person
 * (one browser, one owner). Past PUSH_DEVICES_MAX the oldest of their devices go.
 */
export const saveDevice = async (
	db: Database,
	userId: string,
	input: { endpoint: string; p256dh: string; auth: string; label: string | null },
): Promise<PushDevice> => {
	const values = { userId, ...input, failures: 0 }
	const [saved] = await db
		.insert(pushDevices)
		.values(values)
		.onConflictDoUpdate({ target: pushDevices.endpoint, set: values })
		.returning()
	if (!saved) throw new Error('push device not saved')
	const keep = await db
		.select({ id: pushDevices.id })
		.from(pushDevices)
		.where(eq(pushDevices.userId, userId))
		.orderBy(desc(pushDevices.createdAt))
		.limit(PUSH_DEVICES_MAX)
	await db.delete(pushDevices).where(
		and(
			eq(pushDevices.userId, userId),
			notInArray(
				pushDevices.id,
				keep.map(row => row.id),
			),
		),
	)
	return saved
}

/** Removes this person's devices by id or by endpoint (sign-out forgets the browser it ran in). */
export const removeDevices = async (
	db: Database,
	userId: string,
	which: { ids?: string[]; endpoint?: string },
): Promise<number> => {
	const where = which.endpoint
		? and(eq(pushDevices.userId, userId), eq(pushDevices.endpoint, which.endpoint))
		: and(eq(pushDevices.userId, userId), inArray(pushDevices.id, which.ids ?? []))
	const removed = await db.delete(pushDevices).where(where).returning({ id: pushDevices.id })
	return removed.length
}

const BROWSERS: [RegExp, string][] = [
	[/EdgA?\//, 'Edge'],
	[/SamsungBrowser\//, 'Samsung Internet'],
	[/OPR\//, 'Opera'],
	[/Firefox\/|FxiOS\//, 'Firefox'],
	[/Chrome\/|CriOS\//, 'Chrome'],
	[/Safari\//, 'Safari'],
]
const SYSTEMS: [RegExp, string][] = [
	[/iPhone/, 'iPhone'],
	[/iPad/, 'iPad'],
	[/Android/, 'Android'],
	[/Mac OS X|Macintosh/, 'macOS'],
	[/Windows/, 'Windows'],
	[/CrOS/, 'ChromeOS'],
	[/Linux/, 'Linux'],
]

/** "Chrome on macOS", "Safari on iPhone (app)": the list's name for a device, from its User-Agent. */
export const deviceLabel = (userAgent: string | null, installed: boolean): string => {
	const ua = userAgent ?? ''
	const browser = BROWSERS.find(([pattern]) => pattern.test(ua))?.[1] ?? 'Browser'
	const system = SYSTEMS.find(([pattern]) => pattern.test(ua))?.[1]
	return `${browser}${system ? ` on ${system}` : ''}${installed ? ' (app)' : ''}`
}
