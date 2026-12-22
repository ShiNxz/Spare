/**
 * The API's environment, read and checked once at boot. Errors name keys, never values.
 */
import { createECDH, hkdfSync } from 'node:crypto'
import { isIP } from 'node:net'
import { PRODUCTION_URL } from 'core'
import { type SealKey, parseSealKeys } from 'core/crypto'
import { type CountryCode, isCountry, VERIFLY_MODES, type VeriflyMode } from 'verifly'

export type Runtime = 'development' | 'test' | 'production'

export interface ApiEnv {
	runtime: Runtime
	production: boolean
	databaseUrl: string
	port: number
	/** The public origin that serves the app and the API under /api. */
	webUrl: string
	authSecret: string
	sealKeys: SealKey[]
	verifly: { token: string | null; mode: VeriflyMode }
	/**
	 * Who may get a sign-in SMS without having an account yet: numbers of these countries (SIGNUP_COUNTRIES), and at
	 * most this many messages a day together (SMS_DAILY_MAX). People who have an account are under neither.
	 */
	signup: { countries: CountryCode[]; smsDailyMax: number }
	/** What Claude may cost a day, in micro-dollars: one person (AI_DAILY_USD) and everyone (AI_DAILY_USD_TOTAL). */
	aiBudget: AiBudget
	/** ANTHROPIC_API_KEY: turns the money manager on for the people who agree to it. Null: the app says it is not set up. */
	anthropicKey: string | null
	/**
	 * Networks whose hops in X-Forwarded-For are ours (Seylo's proxy, a load balancer). The client's address is
	 * the last hop outside them; without this Better Auth sees two hops, finds no address, and puts every visitor in
	 * one shared rate-limit bucket (three OTP sends a minute for everyone).
	 */
	trustedProxies: string[]
	/**
	 * Web Push's VAPID pair (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY) and who push services may contact (VAPID_SUBJECT):
	 * when neither key is set, a pair made from the auth secret. The api serves the public key to the app and sends the
	 * first one; the jobs send the rest, so both must carry the same values.
	 */
	vapid: { publicKey: string; privateKey: string; subject: string } | null
}

export interface AiBudget {
	person: number
	total: number
}
export const DEFAULT_AI_BUDGET: AiBudget = { person: 2_000_000, total: 10_000_000 }

export class EnvError extends Error {
	constructor(readonly keys: string[]) {
		super(`api: missing or invalid environment: ${keys.join(', ')}`)
		this.name = 'EnvError'
	}
}

/** Loopback and private networks: the proxy in front of the API runs on one of them. TRUSTED_PROXIES replaces it. */
export const DEFAULT_TRUSTED_PROXIES = [
	'127.0.0.0/8',
	'::1/128',
	'10.0.0.0/8',
	'172.16.0.0/12',
	'192.168.0.0/16',
	'fc00::/7',
]

const isCidr = (value: string): boolean => {
	const [address, bits, extra] = value.split('/')
	if (!address || bits === undefined || extra !== undefined || !/^\d{1,3}$/.test(bits)) return false
	const version = isIP(address)
	return version !== 0 && Number(bits) <= (version === 4 ? 32 : 128)
}

const originOf = (value: string | undefined): string | null => {
	if (!value) return null
	try {
		const url = new URL(value)
		if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
		return url.origin
	} catch {
		return null
	}
}

/** Bytes of a base64url value, or null when it is not one. */
const base64urlBytes = (value: string): number | null =>
	/^[A-Za-z0-9_-]+$/.test(value) ? Buffer.from(value, 'base64url').length : null

/**
 * A push key pair made from the auth secret, for an install that set none: the same secret gives the same pair in the
 * api and in the jobs, so notifications work with nothing to fill in. Changing the secret signs everyone out anyway.
 */
const vapidFrom = (secret: string) => {
	const ecdh = createECDH('prime256v1')
	for (let round = 0; ; round++) {
		const key = Buffer.from(hkdfSync('sha256', secret, 'spare', `vapid ${round}`, 32))
		try {
			// Refused about once in 2^32: a number outside the curve's order.
			ecdh.setPrivateKey(key)
			return { publicKey: ecdh.getPublicKey('base64url'), privateKey: key.toString('base64url') }
		} catch {}
	}
}

/** A P-256 public key (65 bytes, uncompressed) and private key (32 bytes), base64url, as `web-push` makes them. */
const readVapid = (source: Record<string, string | undefined>, bad: string[]): ApiEnv['vapid'] => {
	const publicKey = source.VAPID_PUBLIC_KEY?.trim() ?? ''
	const privateKey = source.VAPID_PRIVATE_KEY?.trim() ?? ''
	const subject =
		source.VAPID_SUBJECT?.trim() ||
		(originOf(source.WEB_URL)?.startsWith('https:') ? (originOf(source.WEB_URL) as string) : PRODUCTION_URL)
	if (!publicKey && !privateKey) {
		const secret = source.BETTER_AUTH_SECRET ?? ''
		return secret.length < 32 ? null : { ...vapidFrom(secret), subject }
	}
	if (base64urlBytes(publicKey) !== 65) bad.push('VAPID_PUBLIC_KEY')
	if (base64urlBytes(privateKey) !== 32) bad.push('VAPID_PRIVATE_KEY')
	if (!/^(mailto:[^\s@]+@[^\s@]+|https:\/\/[^\s/]+.*)$/.test(subject)) bad.push('VAPID_SUBJECT')
	return { publicKey, privateKey, subject }
}

export const loadEnv = (source: Record<string, string | undefined> = process.env): ApiEnv => {
	const bad: string[] = []
	const runtime = (source.NODE_ENV ?? 'development') as Runtime
	if (!['development', 'test', 'production'].includes(runtime)) bad.push('NODE_ENV')
	const production = runtime === 'production'

	const databaseUrl = source.DATABASE_URL ?? ''
	if (!databaseUrl) bad.push('DATABASE_URL')

	const port = Number(source.API_PORT ?? 4601)
	if (!Number.isInteger(port) || port < 1 || port > 65535) bad.push('API_PORT')

	const webUrl = originOf(source.WEB_URL) ?? ''
	if (!webUrl || (production && !webUrl.startsWith('https://'))) bad.push('WEB_URL')

	const authSecret = source.BETTER_AUTH_SECRET ?? ''
	if (authSecret.length < 32) bad.push('BETTER_AUTH_SECRET')

	let sealKeys: SealKey[] = []
	try {
		sealKeys = parseSealKeys(source.SEAL_KEYS ?? '')
	} catch {
		bad.push('SEAL_KEYS')
	}

	const token = source.VERIFLY_TOKEN?.trim() || null
	const mode = (source.VERIFLY_MODE ?? 'LIVE') as VeriflyMode
	if (!VERIFLY_MODES.includes(mode)) bad.push('VERIFLY_MODE')
	if (production && !token) bad.push('VERIFLY_TOKEN')

	const trustedProxies = source.TRUSTED_PROXIES?.trim()
		? source.TRUSTED_PROXIES.split(',')
				.map(value => value.trim())
				.filter(Boolean)
		: DEFAULT_TRUSTED_PROXIES
	if (!trustedProxies.every(isCidr)) bad.push('TRUSTED_PROXIES')

	const countries = (source.SIGNUP_COUNTRIES?.trim() || 'IL').split(',').map(value => value.trim().toUpperCase())
	if (!countries.every(isCountry)) bad.push('SIGNUP_COUNTRIES')
	const amount = (key: string, fallback: number) => {
		const text = source[key]?.trim()
		if (!text) return fallback
		const value = Number(text)
		if (!Number.isFinite(value) || value < 0) bad.push(key)
		return value
	}
	// Outside production no SMS is paid for, and many made-up people sign up.
	const smsDailyMax = Math.floor(amount('SMS_DAILY_MAX', production ? 200 : 100_000))
	const aiBudget: AiBudget = {
		person: Math.round(amount('AI_DAILY_USD', DEFAULT_AI_BUDGET.person / 1e6) * 1e6),
		total: Math.round(amount('AI_DAILY_USD_TOTAL', DEFAULT_AI_BUDGET.total / 1e6) * 1e6),
	}

	const vapid = readVapid(source, bad)

	if (bad.length > 0) throw new EnvError(bad)
	return {
		runtime,
		production,
		databaseUrl,
		port,
		webUrl,
		authSecret,
		sealKeys,
		verifly: { token, mode },
		signup: { countries: countries.filter(isCountry), smsDailyMax },
		aiBudget,
		anthropicKey: source.ANTHROPIC_API_KEY?.trim() || null,
		trustedProxies,
		vapid,
	}
}
