import { VeriflyError } from './errors'
import { normalizeCode } from './input'
import { type CountryCode, maskPhone, toE164 } from './phone'
import {
	assertSenderName,
	assertTemplate,
	type OtpSender,
	renderTemplate,
	type StartOptions,
	type StartResult,
	type VerifyResult,
} from './sender'

/**
 * An OtpSender for local development: no token, no SMS. It prints the text it
 * would have sent and accepts one fixed code, which is what lets auth work
 * before VERIFLY_TOKEN exists.
 *
 * It keeps the real service's rules (same phone validation, same code
 * validation, one pending code per number, single use, expiry, limited
 * attempts) so the wrong-code, expired and resend states of the UI can be
 * exercised in dev, and a flow that only works against the console sender
 * cannot ship.
 */
export const DEV_OTP_CODE = '123456'

/**
 * The runtime environment as the app loaded it (loadEnv's NODE_ENV), passed in.
 *
 * Never read from process.env in this package: `bun build` replaces
 * `process.env.NODE_ENV` with a constant at build time. The old guard was built
 * without NODE_ENV set, so "development" was baked into the API binary and a
 * production deploy without VERIFLY_TOKEN accepted 123456 for every number.
 */
export const OTP_ENVIRONMENTS = ['development', 'test', 'production'] as const
export type OtpEnvironment = (typeof OTP_ENVIRONMENTS)[number]

/** An allowlist, not a denylist: unset, 'staging', 'prod' or ' development' all refuse. */
const CONSOLE_ENVIRONMENTS: ReadonlySet<unknown> = new Set<OtpEnvironment>(['development', 'test'])

export interface ConsoleOtpConfig {
	/**
	 * Required. Only 'development' and 'test' are accepted; anything else throws
	 * here, at creation, so a misconfigured deploy fails at boot.
	 */
	environment: OtpEnvironment
	/** The only code that passes. 4-10 digits. */
	code?: string
	/** How long a sent code stays valid. */
	ttlMs?: number
	/** Wrong codes allowed before the pending code is dropped and a new one must be requested. */
	maxAttempts?: number
	defaultCountry?: CountryCode
	/** Checked like createVerifly's, so a sender name that fails there fails here too. Shown in the log line. */
	senderName?: string
	/** Default SMS text with `{{code}}`, checked like createVerifly's. A per-call template wins. */
	template?: string
	/** Where the "SMS" goes. */
	log?: (line: string) => void
	/** Injected in tests to move time. */
	now?: () => number
}

export interface ConsoleOtp extends OtpSender {
	readonly provider: 'console'
}

const DEFAULT_TTL_MS = 5 * 60_000
const DEFAULT_MAX_ATTEMPTS = 5

const describeEnvironment = (value: unknown): string => {
	if (typeof value === 'string') return JSON.stringify(value.slice(0, 32))
	return value === undefined || value === null ? 'not set' : `of type ${typeof value}`
}

/**
 * A fixed code that always passes is a login bypass for every account, so this
 * refuses at creation unless the app said, explicitly, that it runs in
 * development or test. The environment is captured once and cannot change after.
 */
export const createConsoleOtp = (config: ConsoleOtpConfig): ConsoleOtp => {
	const environment: unknown = config?.environment
	if (!CONSOLE_ENVIRONMENTS.has(environment)) {
		throw new Error(
			`createConsoleOtp: refusing to run with environment ${describeEnvironment(environment)}. ` +
				'It accepts one fixed code for every number, so it only runs in development or test. ' +
				'Use createVerifly with VERIFLY_TOKEN.',
		)
	}

	const code = normalizeCode(config.code ?? DEV_OTP_CODE)
	if (!code) throw new TypeError('createConsoleOtp: code must be 4-10 digits')

	const ttlMs = config.ttlMs ?? DEFAULT_TTL_MS
	const maxAttempts = config.maxAttempts ?? DEFAULT_MAX_ATTEMPTS
	if (!(ttlMs > 0)) throw new TypeError('createConsoleOtp: ttlMs must be positive')
	if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
		throw new TypeError('createConsoleOtp: maxAttempts must be a positive whole number')
	}

	const senderName =
		config.senderName === undefined ? undefined : assertSenderName(config.senderName, 'createConsoleOtp')
	const defaultTemplate =
		config.template === undefined ? undefined : assertTemplate(config.template, 'createConsoleOtp')

	const { defaultCountry } = config
	const log = config.log ?? ((line: string) => console.info(line))
	const now = config.now ?? Date.now

	/** E.164 -> the pending code's state. One per number: a resend replaces it, as on the real service. */
	const pending = new Map<string, { expiresAt: number; attempts: number }>()

	const requirePhone = (operation: 'start' | 'verify', phone: string): string => {
		const e164 = toE164(phone, defaultCountry)
		if (!e164) throw new VeriflyError('invalid_phone', { operation, detail: 'rejected before sending' })
		return e164
	}

	const start = async (phone: string, options: StartOptions = {}): Promise<StartResult> => {
		const e164 = requirePhone('start', phone)
		// Validated like the real client, so a template that works here also works live.
		const template = options.template === undefined ? defaultTemplate : assertTemplate(options.template, 'start')

		pending.set(e164, { expiresAt: now() + ttlMs, attempts: 0 })

		// Masked like any other log line; the code is the point of this sender, the number is not.
		const text = template ? renderTemplate(template, code) : `code ${code}`
		const from = senderName ? ` from ${senderName}` : ''
		log(`[otp:console] SMS${from} to ${maskPhone(e164)}: ${text}`)

		return { phone: e164 }
	}

	const verify = async (phone: string, input: string): Promise<VerifyResult> => {
		// Same order as createVerifly (number, then code format, then the pending code), so both
		// senders report the same error for the same input.
		const e164 = requirePhone('verify', phone)

		// Malformed input never reaches the real service, so it costs no attempt here either.
		const normalized = normalizeCode(input)
		if (!normalized) throw new VeriflyError('wrong_code', { operation: 'verify', detail: 'malformed, not sent' })

		const entry = pending.get(e164)
		if (!entry || entry.expiresAt <= now()) {
			pending.delete(e164)
			throw new VeriflyError('expired', { operation: 'verify' })
		}

		if (normalized !== code) {
			entry.attempts += 1
			if (entry.attempts >= maxAttempts) {
				pending.delete(e164)
				throw new VeriflyError('rate_limited', { operation: 'verify' })
			}
			throw new VeriflyError('wrong_code', { operation: 'verify' })
		}

		pending.delete(e164)
		return { phone: e164 }
	}

	return { provider: 'console', start, verify }
}
