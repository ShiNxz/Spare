import { createVerifly, type VeriflyClient, type VeriflyConfig } from './client'
import {
	type ConsoleOtp,
	type ConsoleOtpConfig,
	createConsoleOtp,
	OTP_ENVIRONMENTS,
	type OtpEnvironment,
} from './console'

export interface PickOtpSenderOptions extends Omit<VeriflyConfig, 'token'> {
	/** VERIFLY_TOKEN as loaded. Absent, empty or only whitespace counts as no token. */
	token?: string | null
	/**
	 * The runtime environment from loadEnv, passed in (see OTP_ENVIRONMENTS for why
	 * this package never reads NODE_ENV itself). Required and checked even when a
	 * token is set, so a boot that forgot to wire it fails instead of guessing.
	 */
	environment: OtpEnvironment
	/** Settings only the console sender uses: the dev code, its TTL and attempts, where it logs. */
	console?: Omit<ConsoleOtpConfig, 'environment' | 'defaultCountry' | 'senderName' | 'template'>
}

const pickError = (message: string) => new Error(`pickOtpSender: ${message}`)

/**
 * The one place apps/api decides which sender runs, at boot:
 *
 * - a token is set: the real Verifly client, in any environment;
 * - no token, development or test: the console sender (fixed code, printed SMS);
 * - no token, production: throws. The console sender accepts one fixed code for
 *   every number, so falling back to it would be account takeover.
 *
 * Production also refuses SANDBOX: it sends no real SMS, and what its /verify
 * accepts is not documented, so it must not be the check guarding real accounts.
 */
export const pickOtpSender = (options: PickOtpSenderOptions): VeriflyClient | ConsoleOtp => {
	const { token, environment, console: consoleOptions, ...verifly } = options

	if (!(OTP_ENVIRONMENTS as readonly unknown[]).includes(environment)) {
		throw pickError(`environment must be one of ${OTP_ENVIRONMENTS.join(', ')}`)
	}

	const hasToken = typeof token === 'string' && token.trim().length > 0

	if (environment === 'production') {
		if (!hasToken) throw pickError('VERIFLY_TOKEN is required in production; the console sender never runs there')
		if ((verifly.mode ?? 'LIVE') !== 'LIVE') throw pickError('mode must be LIVE in production')
	}

	if (hasToken) return createVerifly({ ...verifly, token })

	return createConsoleOtp({
		...consoleOptions,
		environment,
		defaultCountry: verifly.defaultCountry,
		senderName: verifly.senderName,
		template: verifly.template,
	})
}
