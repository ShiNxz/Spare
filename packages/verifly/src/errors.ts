/**
 * Every failure an OTP sender can report: one class with a discriminated `code`.
 * apps/api maps the code onto its own API errors (PHONE_INVALID, OTP_INVALID,
 * OTP_EXPIRED, RATE_LIMITED, PROVIDER_UNAVAILABLE), so nothing outside this
 * package ever reads a Verifly response.
 *
 * Nothing here may carry the token or the raw response. verifly-js threw raw
 * AxiosErrors whose `config.headers` held the Bearer token, straight into every
 * log that printed them. So `detail` is built from a few whitelisted body fields
 * and scrubbed, and there is deliberately no `cause`.
 */
export const VERIFLY_ERROR_CODES = [
	'invalid_phone', // not a mobile number we can text, or the service refused it
	'rate_limited', // too many sends or checks for this number or account
	'wrong_code', // the code does not match
	'expired', // nothing pending for this number: expired, already used or never sent
	'unauthorized', // the token is wrong or revoked
	'unavailable', // network failure or a 5xx
	'timeout', // no answer within timeoutMs
	'unknown', // anything we could not classify; never treated as success
] as const

export type VeriflyErrorCode = (typeof VERIFLY_ERROR_CODES)[number]
export type VeriflyOperation = 'start' | 'verify'

/** Fixed per code, so error trackers group them and nothing variable ends up in a message. */
const MESSAGES: Record<VeriflyErrorCode, string> = {
	invalid_phone: 'the phone number cannot receive a code',
	rate_limited: 'too many attempts',
	wrong_code: 'the code is incorrect',
	expired: 'the code has expired or was never sent',
	unauthorized: 'the API token was rejected',
	unavailable: 'the service is unavailable',
	timeout: 'the service did not answer in time',
	unknown: 'unexpected response',
}

export interface VeriflyErrorInit {
	operation?: VeriflyOperation | null
	httpStatus?: number | null
	detail?: string | null
	retryAfterSeconds?: number | null
}

export class VeriflyError extends Error {
	override readonly name = 'VeriflyError'
	readonly code: VeriflyErrorCode
	readonly operation: VeriflyOperation | null
	/** Status of Verifly's response; null when there was none (rejected input, network failure, timeout). */
	readonly httpStatus: number | null
	/** Short, scrubbed hint for logs. Never shown to users. */
	readonly detail: string | null
	/** From Retry-After, when the service sent one. */
	readonly retryAfterSeconds: number | null

	constructor(code: VeriflyErrorCode, init: VeriflyErrorInit = {}) {
		const status = init.httpStatus ? ` (HTTP ${init.httpStatus})` : ''
		super(`Verifly${init.operation ? ` ${init.operation}` : ''} failed: ${MESSAGES[code]}${status}`)
		this.code = code
		this.operation = init.operation ?? null
		this.httpStatus = init.httpStatus ?? null
		// Scrubbed here as well as by the caller, so no construction site can forget.
		this.detail = init.detail ? scrubDetail(init.detail) || null : null
		this.retryAfterSeconds = init.retryAfterSeconds ?? null
	}

	toJSON() {
		return {
			name: this.name,
			code: this.code,
			operation: this.operation,
			httpStatus: this.httpStatus,
			detail: this.detail,
			retryAfterSeconds: this.retryAfterSeconds,
			message: this.message,
		}
	}
}

export const isVeriflyError = (value: unknown, code?: VeriflyErrorCode): value is VeriflyError =>
	value instanceof VeriflyError && (code === undefined || value.code === code)

export const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Verifly runs on Twilio and may pass Twilio's error codes through. Only the ones
 * whose meaning is unambiguous are listed.
 */
const PROVIDER_CODES: Record<number, VeriflyErrorCode> = {
	20404: 'expired', // no pending verification: expired, approved or never started
	60202: 'rate_limited', // max check attempts reached
	60203: 'rate_limited', // max send attempts reached
	21211: 'invalid_phone', // invalid "To" number
	21614: 'invalid_phone', // not a mobile number
	60205: 'invalid_phone', // SMS is not supported by landline
	60410: 'invalid_phone', // prefix blocked for fraud
}

const MAX_DETAIL_LENGTH = 200

/**
 * A run of digits and the separators people put between them, in any script:
 * "123456", "+972 (55) 234-5631", "055 - 234 - 5631", "1,2,3,4,5,6", "12/34/56".
 * Separators may repeat, because a single-character rule let "055 - 234 - 5631"
 * through as three short numbers. Linear: every repetition must end on a digit.
 */
const NUMBER_RUN = /\+?\p{Nd}(?:[\s.,/()\-\u2010-\u2015\u2212]*\p{Nd})*/gu

/**
 * The provider codes classifyBody understands, kept verbatim so a contract
 * change shows up in logs. Only as a bare run of exactly these digits: a phone
 * number never is one, and an echoed OTP would have to be one of these seven
 * values to survive, which is a risk worth the signal.
 */
const KEPT_NUMBERS: ReadonlySet<string> = new Set(Object.keys(PROVIDER_CODES))

const scrubNumber = (run: string): string => {
	const digits = run.replace(/\P{Nd}/gu, '')
	if (digits.length < 4) return run
	return KEPT_NUMBERS.has(run) ? run : '[number]'
}

/**
 * Makes a piece of service text safe to log: removes the given secrets, anything
 * that looks like a credential, and every number with 4+ digits, which is either
 * the code or the phone number (the known provider codes above excepted). Short
 * numbers survive, so "2 attempts left" still reads.
 */
export const scrubDetail = (text: string, secrets: readonly string[] = []): string => {
	let out = text
	for (const secret of secrets) {
		if (secret.length > 0) out = out.split(secret).join('[redacted]')
	}

	out = out
		// Control and bidi formatting characters: a crafted body could otherwise rewrite the log line around it.
		.replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
		.replace(/bearer\s+\S+/gi, 'Bearer [redacted]')
		.replace(/[\w.~+/=-]{24,}/g, '[redacted]')
		.replace(NUMBER_RUN, scrubNumber)
		.replace(/\s+/g, ' ')
		.trim()

	return out.length > MAX_DETAIL_LENGTH ? `${out.slice(0, MAX_DETAIL_LENGTH - 1)}…` : out
}

/** Fields worth quoting from an error body. Anything else in it is never read. */
const MESSAGE_FIELDS = ['message', 'error', 'error_description', 'detail', 'reason'] as const
const CODE_FIELDS = ['code', 'errorCode', 'error_code', 'status', 'type'] as const

const stringsOf = (body: unknown, fields: readonly string[]): string[] => {
	if (!isRecord(body)) return typeof body === 'string' ? [body] : []

	const layers = [body, body.error, body.data].filter(isRecord)
	const out: string[] = []
	for (const layer of layers) {
		for (const field of fields) {
			const value = layer[field]
			if (typeof value === 'string' && value.trim()) out.push(value.trim())
			else if (typeof value === 'number' && Number.isFinite(value)) out.push(String(value))
		}
	}
	return [...new Set(out)]
}

/** The service's own words about a failure: its message, then its code. Unscrubbed. */
export const summarizeBody = (body: unknown): string => {
	const message = stringsOf(body, MESSAGE_FIELDS)[0]
	const code = stringsOf(body, CODE_FIELDS)[0]
	return [...new Set([message, code].filter(Boolean))].join(' / ')
}

/** Words about our token or account. On a 401 or 403 they outrank everything else. */
const CREDENTIAL_WORDS = /unauthori[sz]ed|forbidden|api ?key|token|credential/

/**
 * Wording, in priority order. Rate limits come first because "too many attempts"
 * outranks anything else in the same sentence. Expired beats wrong code for
 * "invalid or expired code": someone told to request a new code gets in, someone
 * told to retype an expired one never does.
 */
const KEYWORDS: readonly (readonly [VeriflyErrorCode, RegExp])[] = [
	[
		'rate_limited',
		/too many|rate ?limit|throttl|slow down|quota|\blocked\b|(attempts?|tries|retries) (limit|exceeded|reached|exhausted)|max(imum)? (number of )?(\w+ )?(attempts|tries|retries)|\b(no|0|zero) (more )?(\w+ )?(attempts?|tries|retries) (left|remaining)|out of (attempts|tries)/,
	],
	// Not a bare "not found": a router's JSON 404 ("Route POST:/api/verify not found") is a wrong URL, not an expired code.
	// Cancelled is here, not under wrong code: nothing is pending any more, so the user needs a new code.
	[
		'expired',
		/expire|no longer valid|no (pending|active)\b|not started|\b(verification|code|otp|pin)s? (was |is )?not found|no verification|already (used|verified|approved)|cancel+ed/,
	],
	[
		'wrong_code',
		/\b(invalid|wrong|incorrect|bad|mismatch\w*)\b.{0,24}\b(code|otp|pin)\b|\b(code|otp|pin)\b.{0,32}\b(invalid|wrong|incorrect|not valid|does not match|did not match|mismatch)/,
	],
	[
		'invalid_phone',
		/(invalid|bad|unsupported|not a valid|blocked|landline)( mobile| phone)? (phone|number)|(phone|number) (is )?(invalid|not valid|not supported|unsupported|blocked|unreachable)/,
	],
	['unauthorized', CREDENTIAL_WORDS],
]

/** Codes that only make sense when checking a code. A 404 on /start is a wrong URL, not an expired code. */
const VERIFY_ONLY = new Set<VeriflyErrorCode>(['expired', 'wrong_code'])

/** Outcomes of the check itself, as opposed to the request or the account failing. */
const CHECK_OUTCOMES: ReadonlySet<VeriflyErrorCode> = new Set(['wrong_code', 'expired', 'rate_limited'])

/** The body's message and code fields as one lowercase string. "INVALID_CODE" and "invalid-code" read as "invalid code". */
const wordsOf = (body: unknown): string =>
	[...stringsOf(body, MESSAGE_FIELDS), ...stringsOf(body, CODE_FIELDS)].join(' | ').toLowerCase().replace(/[_-]+/g, ' ')

/** What the body's own words say went wrong, or null when they say nothing we recognise. */
export const classifyBody = (operation: VeriflyOperation, body: unknown): VeriflyErrorCode | null => {
	const allowed = (code: VeriflyErrorCode) => operation === 'verify' || !VERIFY_ONLY.has(code)

	for (const value of stringsOf(body, CODE_FIELDS)) {
		const code = PROVIDER_CODES[Number(value)]
		if (code && allowed(code)) return code
	}

	const text = wordsOf(body)
	if (!text) return null

	for (const [code, pattern] of KEYWORDS) {
		if (allowed(code) && pattern.test(text)) return code
	}
	return null
}

/**
 * A failed response -> error code. `body` is the parsed JSON, or undefined when
 * the body was empty or not JSON (a proxy's HTML error page, say). A 2xx only
 * gets here when the body itself said the call failed.
 */
export const classifyFailure = (operation: VeriflyOperation, status: number, body: unknown): VeriflyErrorCode => {
	// On 401 and 403, any word about credentials wins: "Token expired" is our token, not the user's code.
	const aboutCredentials = (status === 401 || status === 403) && CREDENTIAL_WORDS.test(wordsOf(body))
	if (aboutCredentials) return 'unauthorized'
	if (status === 401) {
		// /start just worked with this same token, so a 401 from /verify whose body is about the code is the
		// code failing (many OTP APIs answer a wrong code with 401). Anything else is the token.
		const said = operation === 'verify' ? classifyBody(operation, body) : null
		return said && CHECK_OUTCOMES.has(said) ? said : 'unauthorized'
	}
	if (status === 429) return 'rate_limited'
	if (status === 408) return 'timeout'
	// Whatever a 5xx body says, the service is what failed; it is usually an HTML page anyway.
	if (status >= 500) return 'unavailable'

	const fromBody = classifyBody(operation, body)
	if (fromBody) return fromBody

	if (status === 403) return 'unauthorized'
	if (operation === 'verify') {
		// The service answered the check and said no, without saying why.
		if (status >= 200 && status < 300) return 'wrong_code'
		if (status === 410) return 'expired'
		// Nothing pending to check against, but only from a JSON body with no words of its own. A router's 404
		// (HTML, or JSON like Fastify's "Route POST:/api/verify not found") means a wrong URL and stays unknown.
		if (status === 404 && isRecord(body) && !summarizeBody(body)) return 'expired'
	}

	// A 400 we cannot read stays unknown: if the contract drifted, it should page someone, not tell users they mistyped.
	return 'unknown'
}

/** Retry-After as seconds from now: either delta-seconds or an HTTP date. */
export const parseRetryAfter = (header: string | null | undefined, now = Date.now()): number | null => {
	const value = header?.trim()
	if (!value) return null

	if (/^\d+$/.test(value)) return Number(value)
	// Date.parse reads "-5" and "1.5" as dates; an HTTP date always spells out its day and month.
	if (!/[a-z]/i.test(value)) return null

	const date = Date.parse(value)
	return Number.isNaN(date) ? null : Math.max(0, Math.ceil((date - now) / 1000))
}
