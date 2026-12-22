import {
	classifyFailure,
	isRecord,
	parseRetryAfter,
	scrubDetail,
	summarizeBody,
	VeriflyError,
	type VeriflyErrorCode,
	type VeriflyOperation,
} from './errors'
import { normalizeCode } from './input'
import { type CountryCode, toE164 } from './phone'
import {
	assertSenderName,
	assertTemplate,
	type OtpSender,
	type StartOptions,
	type StartResult,
	type VerifyResult,
} from './sender'
import { verifyVerdict } from './verdict'

/**
 * Client for verifly.cc, the owner's SMS OTP service.
 *
 * Mirrors the HTTP contract of verifly-js 1.3.0, which it replaces: POST /start
 * with { phone, name?, template?, method, mode } and POST /verify with
 * { phone, code, timeout? }, under https://verifly.cc/api, with a Bearer token.
 * What it fixes: that package read the token from env at import time, had no
 * request timeout, and threw raw AxiosErrors carrying the token.
 *
 * Nothing is retried. A second /start sends a second SMS, and a second /verify
 * can burn one of the user's attempts; the user retrying is the retry.
 */
export const VERIFLY_BASE_URL = 'https://verifly.cc/api'
export const DEFAULT_TIMEOUT_MS = 8_000
const MAX_TIMEOUT_MS = 60_000

export const VERIFLY_MODES = ['LIVE', 'SANDBOX'] as const
export type VeriflyMode = (typeof VERIFLY_MODES)[number]

/** The range verifly-js accepted for /verify's `timeout`. */
export const VERIFY_TIMEOUT_SECONDS = { min: 20, max: 500 } as const

/** Just what the client calls, so a test fake does not have to implement all of `typeof fetch`. */
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>

export interface VeriflyConfig {
	/** Passed in, never read from env here, so each app decides where it comes from. */
	token: string
	baseUrl?: string
	/** Per request, covering the connection, the response and its body. */
	timeoutMs?: number
	/** SANDBOX runs the flow without sending a real SMS. */
	mode?: VeriflyMode
	/** Sender shown on the SMS (Verifly's `name`): 3-11 Latin letters, digits and spaces. */
	senderName?: string
	/** Default SMS text with `{{code}}`, 3-150 characters. A per-call template wins. */
	template?: string
	/**
	 * Sent as /verify's `timeout`, 20-500. verifly-js documents it only as "Timeout
	 * in seconds"; it reads as the oldest code the check accepts. Omitted, the
	 * service's default applies.
	 */
	verifyTimeoutSeconds?: number
	/** Country assumed for numbers typed without a `+` or international prefix. */
	defaultCountry?: CountryCode
	/** Injected in tests. Defaults to the global fetch, looked up per call. */
	fetch?: FetchLike
}

export interface VeriflyClient extends OtpSender {
	readonly provider: 'verifly'
	readonly mode: VeriflyMode
}

interface Reply {
	status: number
	/** Parsed JSON, or undefined when the body was empty or not JSON. */
	body: unknown
	/** Kept only to say "empty" or "not JSON" in a detail; never logged. */
	rawLength: number
	contentType: string | null
	retryAfter: string | null
}

/** A 2xx from /start is a send, unless the body says otherwise in so many words. */
const saysFailure = (body: unknown): boolean =>
	body === false || (isRecord(body) && (body.success === false || body.ok === false))

const isOk = (status: number) => status >= 200 && status < 300

const parseJson = (text: string): unknown => {
	if (!text) return undefined
	try {
		return JSON.parse(text)
	} catch {
		return undefined
	}
}

const configError = (message: string) => new TypeError(`createVerifly: ${message}`)

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

const resolveBaseUrl = (value: string): string => {
	let url: URL
	try {
		url = new URL(value)
	} catch {
		throw configError('baseUrl is not a valid URL')
	}

	// The token rides on every request, so plain http is allowed only to a local mock.
	const local = url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname)
	if (url.protocol !== 'https:' && !local) throw configError('baseUrl must use https')
	if (url.username || url.password || url.search || url.hash) {
		throw configError('baseUrl must not carry credentials, a query or a fragment')
	}

	return url.href.replace(/\/+$/, '')
}

export const createVerifly = (config: VeriflyConfig): VeriflyClient => {
	// Trimmed because a token pasted into .env often brings a trailing newline along.
	const token = typeof config.token === 'string' ? config.token.trim() : ''
	if (!token) throw configError('a token is required (pickOtpSender falls back to the console sender in development)')
	// fetch throws on a header value with spaces or control characters, and that error may quote the value.
	if (!/^[\x21-\x7e]+$/.test(token)) throw configError('the token contains characters a header cannot carry')

	const baseUrl = resolveBaseUrl(config.baseUrl ?? VERIFLY_BASE_URL)

	const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS
	if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) {
		throw configError(`timeoutMs must be a whole number from 1 to ${MAX_TIMEOUT_MS}`)
	}

	const mode = config.mode ?? 'LIVE'
	if (!VERIFLY_MODES.includes(mode)) throw configError(`mode must be one of ${VERIFLY_MODES.join(', ')}`)

	const senderName = config.senderName === undefined ? undefined : assertSenderName(config.senderName, 'createVerifly')
	const defaultTemplate = config.template === undefined ? undefined : assertTemplate(config.template, 'createVerifly')

	const verifyTimeout = config.verifyTimeoutSeconds
	if (
		verifyTimeout !== undefined &&
		(!Number.isInteger(verifyTimeout) ||
			verifyTimeout < VERIFY_TIMEOUT_SECONDS.min ||
			verifyTimeout > VERIFY_TIMEOUT_SECONDS.max)
	) {
		const { min, max } = VERIFY_TIMEOUT_SECONDS
		throw configError(`verifyTimeoutSeconds must be a whole number from ${min} to ${max}`)
	}

	const { defaultCountry } = config
	const fetchImpl: FetchLike = config.fetch ?? ((url, init) => fetch(url, init))

	const requirePhone = (operation: VeriflyOperation, phone: string): string => {
		const e164 = toE164(phone, defaultCountry)
		if (!e164) throw new VeriflyError('invalid_phone', { operation, detail: 'rejected before sending' })
		return e164
	}

	const transportError = (operation: VeriflyOperation, error: unknown): VeriflyError => {
		const name = isRecord(error) && typeof error.name === 'string' ? error.name : ''
		// AbortSignal.timeout rejects with TimeoutError; an abort from anywhere else is still no answer in time.
		if (name === 'TimeoutError' || name === 'AbortError') {
			return new VeriflyError('timeout', { operation, detail: `no response within ${timeoutMs}ms` })
		}

		const message = error instanceof Error ? `${error.name}: ${error.message}` : 'request failed'
		return new VeriflyError('unavailable', { operation, detail: scrubDetail(message, [token]) })
	}

	const describe = (reply: Reply): string => {
		const summary = summarizeBody(reply.body)
		if (summary) return `HTTP ${reply.status}: ${summary}`
		if (reply.rawLength === 0) return `HTTP ${reply.status}, empty body`
		if (reply.body === undefined) {
			const type = reply.contentType?.split(';')[0]?.trim()
			return `HTTP ${reply.status}, body is not JSON${type ? ` (${type})` : ''}`
		}
		return `HTTP ${reply.status}`
	}

	const failure = (operation: VeriflyOperation, reply: Reply, code?: VeriflyErrorCode): VeriflyError =>
		new VeriflyError(code ?? classifyFailure(operation, reply.status, reply.body), {
			operation,
			httpStatus: reply.status,
			detail: scrubDetail(describe(reply), [token]),
			retryAfterSeconds: parseRetryAfter(reply.retryAfter),
		})

	const request = async (operation: VeriflyOperation, payload: Record<string, unknown>): Promise<Reply> => {
		let response: Response
		let text: string
		try {
			response = await fetchImpl(`${baseUrl}/${operation}`, {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${token}`,
					'Content-Type': 'application/json',
					Accept: 'application/json',
				},
				body: JSON.stringify(payload),
				// Never follow: not every runtime drops Authorization on a cross-origin redirect.
				redirect: 'manual',
				signal: AbortSignal.timeout(timeoutMs),
			})
			// Inside the try: the timeout also covers a body that trickles in.
			text = await response.text()
		} catch (error) {
			throw transportError(operation, error)
		}

		return {
			status: response.status,
			body: parseJson(text),
			rawLength: text.length,
			contentType: response.headers.get('content-type'),
			retryAfter: response.headers.get('retry-after'),
		}
	}

	const start = async (phone: string, options: StartOptions = {}): Promise<StartResult> => {
		const e164 = requirePhone('start', phone)
		const template = options.template === undefined ? defaultTemplate : assertTemplate(options.template, 'start')

		const reply = await request('start', {
			phone: e164,
			method: 'SMS',
			mode,
			...(senderName ? { name: senderName } : {}),
			...(template ? { template } : {}),
		})

		if (isOk(reply.status) && !saysFailure(reply.body)) return { phone: e164 }
		throw failure('start', reply)
	}

	const verify = async (phone: string, code: string): Promise<VerifyResult> => {
		const e164 = requirePhone('verify', phone)
		const normalized = normalizeCode(code)
		if (!normalized) throw new VeriflyError('wrong_code', { operation: 'verify', detail: 'malformed, not sent' })

		const reply = await request('verify', {
			phone: e164,
			code: normalized,
			...(verifyTimeout === undefined ? {} : { timeout: verifyTimeout }),
		})

		if (!isOk(reply.status)) throw failure('verify', reply)

		// verdict.ts is the only place that can approve a code. Fail closed: a 2xx it cannot read is not a login.
		const verdict = verifyVerdict(reply.body)
		if (verdict === 'approved') return { phone: e164 }
		throw failure('verify', reply, verdict === 'unclear' ? 'unknown' : undefined)
	}

	// The token lives only in this closure: printing or serialising the client can never show it.
	return { provider: 'verifly', mode, start, verify }
}
