/**
 * Sign-in and sign-up are one step: a phone number and an SMS code through Verifly (the console sender with a fixed
 * code in dev). Any valid number gets a user of its own on its first verified code.
 *
 * Better Auth runs under /api/auth on the web's origin (the web's proxy forwards /api), so the cookie stays there. It
 * is also the OAuth server for AI apps that connect over MCP (@better-auth/mcp).
 */
import { mcp } from '@better-auth/mcp'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError, createAuthMiddleware, getIP } from 'better-auth/api'
import { phoneNumber } from 'better-auth/plugins/phone-number'
import { AppError, authModelEntity, BRAND_NAME, errorBody, newId } from 'core'
import {
	accounts,
	type Database,
	eq,
	oauthAccessTokens,
	oauthClientAssertions,
	oauthClientResources,
	oauthClients,
	oauthConsents,
	oauthRefreshTokens,
	oauthResources,
	sessions,
	type User,
	users,
	verifications,
} from 'db'
import { Elysia } from 'elysia'
import {
	isValidPhone,
	isVeriflyError,
	normalizeCode,
	type OtpSender,
	phoneCountry,
	pickOtpSender,
	toE164,
} from 'verifly'
import type { ApiEnv } from './env'
import { afterRestore } from './lib/backup'
import type { Logger } from './lib/logger'
import { ACCESS_TOKEN_PREFIX, mcpResource, OAUTH_SCOPES, REFRESH_TOKEN_PREFIX } from './lib/mcp/oauth'
import { PERSON_LIMIT, type RateLimiter } from './lib/rate-limit'
import type { Secrets } from './lib/secrets'
import { DAY, HOUR, opensAt, record, reserve, usedIn } from './lib/usage'

export interface SessionUser {
	id: string
	name: string
	phoneNumber?: string | null
}

/** What routes use of Better Auth: narrow on purpose, its inferred type can't be emitted in declarations. */
export interface Auth {
	handler(request: Request): Promise<Response>
	getSession(headers: Headers): Promise<{ user: SessionUser; session: { id: string } } | null>
	oauthConsent(
		headers: Headers,
		body: { accept: boolean; scope?: string; oauthQuery: string },
	): Promise<{ url: string }>
	oauthServerMetadata(): Promise<Record<string, unknown>>
}

/** `972501234567@phone.invalid`: Better Auth wants a unique email, phone-only people have none. */
export const placeholderEmail = (phone: string) => `${phone.replace(/\D/g, '')}@phone.invalid`

const smsTemplate = (phone: string) =>
	phone.startsWith('+972') ? `קוד הכניסה שלך ל-${BRAND_NAME}: {{code}}` : `Your ${BRAND_NAME} sign-in code: {{code}}`

/** Better Auth endpoints closed over HTTP: no passwords, no email, only a phone. */
const DISABLED_PATHS = [
	'/sign-up/email',
	'/sign-in/email',
	'/change-email',
	'/send-verification-email',
	'/verify-email',
	'/sign-in/phone-number',
	'/phone-number/request-password-reset',
	'/phone-number/reset-password',
	'/update-user',
	'/delete-user',
]

const refuse = (status: 'BAD_REQUEST' | 'TOO_MANY_REQUESTS' | 'SERVICE_UNAVAILABLE', code: string, message: string) =>
	new APIError(status, { code, message })

const providerError = (error: unknown, logger: Logger) => {
	if (!isVeriflyError(error)) return error
	// The person sees why; the log has to say it too, or a refused send looks like one that went out.
	if (error.code === 'invalid_phone' || error.code === 'rate_limited')
		logger.warn('verifly refused', {
			code: error.code,
			operation: error.operation,
			status: error.httpStatus,
			detail: error.detail,
			retryAfterSeconds: error.retryAfterSeconds,
		})
	if (error.code === 'invalid_phone')
		return refuse('BAD_REQUEST', 'INVALID_PHONE_NUMBER', 'That number cannot get an SMS. Check it and try again.')
	if (error.code === 'rate_limited')
		return refuse('TOO_MANY_REQUESTS', 'TOO_MANY_ATTEMPTS', 'Too many tries for this number. Wait a few minutes.')
	logger.error('verifly failed', {
		code: error.code,
		operation: error.operation,
		status: error.httpStatus,
		detail: error.detail,
	})
	return refuse('SERVICE_UNAVAILABLE', 'SMS_UNAVAILABLE', 'The SMS service did not answer. Try again in a minute.')
}

/**
 * Sign-in SMS we pay for. Verifly has limits of its own (its contract test lists them), but none per day. Ten a day,
 * with Verifly's five tries for each code, also leaves at most 50 guesses a day at one person's code.
 */
const SMS_LIMITS = { numberHour: 5, numberDay: 10, addressDay: 20, addressKnownDay: 200 }
/** Development and tests sign the same few numbers in again and again, and send nothing. */
const LOOSE_SMS_LIMITS: typeof SMS_LIMITS = {
	numberHour: 10_000,
	numberDay: 10_000,
	addressDay: 10_000,
	addressKnownDay: 10_000,
}

const refuseSms = (reason: 'sms_address' | 'sms_number' | 'sms_total', windowMs: number, message: string) =>
	new APIError('TOO_MANY_REQUESTS', { code: 'RATE_LIMITED', message, params: { reason, retryAt: opensAt(windowMs) } })

/**
 * Counts one SMS to this number before it is sent, or refuses it. The counters hold a hash of the number and of the
 * address, never the thing itself.
 *
 * Known and accepted: the answers tell who has an account. A number from a closed country, or a new one after the
 * address or the day is used up, is refused with the reason, and a number with an account is not. Saying "sent" to
 * everyone would hide it, and leave a new person waiting for a code that never comes. What is left is slow and loud:
 * every number found costs its owner a real SMS, and one address gets 200 a day.
 *
 * Answers with how to give the count back when Verifly refused and no SMS went out. The address keeps its count: it is
 * what bounds how often someone can make us ask.
 */
const allowSms = async (
	{ env, db, logger, secrets }: { env: ApiEnv; db: Database; logger: Logger; secrets: Secrets },
	phone: string,
	headers: Headers | undefined,
): Promise<() => Promise<void>> => {
	const at = Date.now()
	const number = secrets.tag(`phone/${phone}`)
	const limits = env.production ? SMS_LIMITS : LOOSE_SMS_LIMITS
	const [known] = await db.select({ id: users.id }).from(users).where(eq(users.phoneNumber, phone))
	// The country and the daily total hold only new numbers: strangers must not lock out people who have an account.
	if (!known) {
		const country = phoneCountry(phone)
		if (!country || !env.signup.countries.includes(country))
			throw new APIError('FORBIDDEN', { code: 'FORBIDDEN', message: 'New accounts are not open to this country.' })
	}
	// Numbers with an account have an allowance of their own on each address, far larger: someone else behind it (a
	// mobile carrier, an office) does not lock them out, and still nobody can go over numbers without end to learn who
	// has an account. The address first: one that is over its limit must not use up what the number has left. With no
	// readable address everyone would share one allowance, so only the other limits hold then.
	const address = headers && getIP(headers, { advanced: { ipAddress: { trustedProxies: env.trustedProxies } } })
	const addressKey = `sms:address${known ? '-known' : ''}:${secrets.tag(`address/${address}`)}`
	const addressMax = known ? limits.addressKnownDay : limits.addressDay
	if (address && !(await reserve(db, addressKey, { windowMs: DAY, max: addressMax }, 1, at)))
		throw refuseSms('sms_address', DAY, 'Too many codes were asked for from this address today.')
	for (const [name, windowMs, max] of [
		['hour', HOUR, limits.numberHour],
		['day', DAY, limits.numberDay],
	] as const)
		if (!(await reserve(db, `sms:sent-${name}:${number}`, { windowMs, max }, 1, at))) {
			// Nothing was sent: asking again and again for one number must not use the address up for the others.
			if (address) await record(db, addressKey, DAY, -1, at)
			// The next hour does not help when the day is used up too.
			const dayUsed = (await usedIn(db, `sms:sent-day:${number}`, DAY, at)) >= limits.numberDay
			throw refuseSms(
				'sms_number',
				dayUsed ? DAY : windowMs,
				'Too many codes were sent to this number. Try again later.',
			)
		}
	if (!known && !(await reserve(db, 'sms:new', { windowMs: DAY, max: env.signup.smsDailyMax }, 1, at))) {
		logger.error('daily SMS limit for new numbers reached', { max: env.signup.smsDailyMax })
		throw refuseSms('sms_total', DAY, 'No more new accounts can be opened today.')
	}
	return async () => {
		await record(db, `sms:sent-hour:${number}`, HOUR, -1, at)
		await record(db, `sms:sent-day:${number}`, DAY, -1, at)
		if (!known) await record(db, 'sms:new', DAY, -1, at)
	}
}

/** Verifly answers 4xx before it sends. After a 5xx or no answer the SMS may be on its way, so that one stays counted. */
const notSent = (error: unknown) =>
	isVeriflyError(error) &&
	error.code !== 'timeout' &&
	error.httpStatus !== null &&
	error.httpStatus >= 400 &&
	error.httpStatus < 500

export const createAuth = (
	env: ApiEnv,
	db: Database,
	logger: Logger,
	secrets: Secrets,
	options: { sms?: OtpSender } = {},
): Auth => {
	const sms: OtpSender =
		options.sms ??
		pickOtpSender({
			token: env.verifly.token,
			environment: env.runtime,
			mode: env.verifly.mode,
			// Carriers take Latin letters and digits only.
			senderName: BRAND_NAME,
			defaultCountry: 'IL',
		})

	const auth = betterAuth({
		appName: BRAND_NAME,
		baseURL: env.webUrl,
		basePath: '/api/auth',
		secret: env.authSecret,
		trustedOrigins: [env.webUrl],
		disabledPaths: DISABLED_PATHS,
		database: drizzleAdapter(db, {
			provider: 'pg',
			schema: {
				users,
				sessions,
				accounts,
				verifications,
				oauthClients,
				oauthAccessTokens,
				oauthRefreshTokens,
				oauthConsents,
				oauthClientAssertions,
				oauthResources,
				oauthClientResources,
			},
		}),
		user: { modelName: 'users' },
		session: { modelName: 'sessions', expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
		account: { modelName: 'accounts' },
		verification: { modelName: 'verifications' },
		hooks: {
			// Better Auth's verify moves a signed-in user to the number it verifies (`updatePhoneNumber`): not offered here,
			// so that door stays shut.
			before: createAuthMiddleware(async ctx => {
				if (
					ctx.path === '/phone-number/verify' &&
					(ctx.body as { updatePhoneNumber?: unknown } | undefined)?.updatePhoneNumber
				)
					throw refuse('BAD_REQUEST', 'PHONE_CHANGE_REFUSED', 'A phone number cannot be changed.')
			}),
		},
		advanced: {
			cookiePrefix: 'spare',
			useSecureCookies: env.production,
			defaultCookieAttributes: { sameSite: 'lax' },
			ipAddress: { trustedProxies: env.trustedProxies },
			database: { generateId: ({ model }) => newId(authModelEntity(model)) },
		},
		rateLimit: {
			enabled: env.runtime !== 'test',
			window: 60,
			max: 60,
			customRules: {
				// Loose on a developer's machine, where every tab and script comes from one address and nothing is sent.
				'/phone-number/send-otp': { window: 60, max: env.production ? 3 : 100 },
				'/phone-number/verify': { window: 60, max: env.production ? 10 : 100 },
			},
		},
		telemetry: { enabled: false },
		plugins: [
			phoneNumber({
				otpLength: 6,
				expiresIn: 300,
				phoneNumberValidator: phone => isValidPhone(phone) && toE164(phone) === phone,
				signUpOnVerification: { getTempEmail: placeholderEmail, getTempName: () => '' },
				sendOTP: async ({ phoneNumber: phone }, ctx) => {
					const giveBack = await allowSms(
						{ env, db, logger, secrets },
						phone,
						ctx?.headers ?? ctx?.request?.headers,
					).catch(error => {
						if (error instanceof APIError)
							logger.warn('sign-in SMS not sent', { code: error.body?.code, reason: error.body?.params?.reason })
						throw error
					})
					try {
						await sms.start(phone, { template: smsTemplate(phone) })
						// Without the number. Past this line a code that never arrives is Verifly's or the carrier's to explain.
						logger.info('sign-in SMS accepted by the sender')
					} catch (error) {
						if (notSent(error)) await giveBack()
						throw providerError(error, logger)
					}
				},
				verifyOTP: async ({ phoneNumber: phone, code }) => {
					const clean = normalizeCode(code)
					if (!clean) return false
					try {
						await sms.verify(phone, clean)
						return true
					} catch (error) {
						if (isVeriflyError(error) && (error.code === 'wrong_code' || error.code === 'expired')) return false
						throw providerError(error, logger)
					}
				},
			}),
			mcp({
				resource: mcpResource(env.webUrl),
				loginPage: '/api/oauth/sign-in',
				consentPage: '/oauth/consent',
				scopes: OAUTH_SCOPES,
				grantTypes: ['authorization_code', 'refresh_token'],
				disableJwtPlugin: true,
				allowDynamicClientRegistration: true,
				allowUnauthenticatedClientRegistration: true,
				clientRegistrationDefaultApplicationType: 'infer',
				refreshTokenReuseInterval: 0,
				prefix: { opaqueAccessToken: ACCESS_TOKEN_PREFIX, refreshToken: REFRESH_TOKEN_PREFIX },
				rateLimit: {
					token: { window: 60, max: 600 },
					authorize: { window: 60, max: 60 },
					register: { window: 60, max: 30 },
					revoke: { window: 60, max: 120 },
				},
				schema: {
					oauthClient: { modelName: 'oauthClients' },
					oauthAccessToken: { modelName: 'oauthAccessTokens' },
					oauthRefreshToken: { modelName: 'oauthRefreshTokens' },
					oauthConsent: { modelName: 'oauthConsents' },
					oauthClientAssertion: { modelName: 'oauthClientAssertions' },
					oauthResource: { modelName: 'oauthResources' },
					oauthClientResource: { modelName: 'oauthClientResources' },
				},
			}),
		],
	})

	return {
		handler: request => auth.handler(request),
		getSession: async headers => {
			const found = await auth.api.getSession({ headers })
			return found ? { user: found.user, session: { id: found.session.id } } : null
		},
		oauthConsent: async (headers, body) => {
			const forwarded = new Headers({ ...Object.fromEntries(headers), accept: 'application/json' })
			forwarded.delete('content-length')
			const result: unknown = await auth.api.oauth2Consent({
				headers: forwarded,
				request: new Request(`${env.webUrl}/api/auth/oauth2/consent`, { method: 'POST', headers: forwarded }),
				body: { accept: body.accept, scope: body.scope, oauth_query: body.oauthQuery },
			})
			const answer = (result instanceof Response ? await result.json() : result) as { url?: string } | null
			if (!answer?.url) throw new Error('Better Auth gave no address after consent')
			return { url: answer.url }
		},
		oauthServerMetadata: async () => (await auth.api.getOAuthServerConfig()) as unknown as Record<string, unknown>,
	}
}

export interface Viewer {
	user: User
}

/** The guard as a macro, per route so Eden keeps the 401 in each route's error union: `auth: true` resolves `viewer`. */
export const authPlugin = ({ auth, db, limiter }: { auth: Auth; db: Database; limiter: RateLimiter }) =>
	new Elysia({ name: 'auth' }).macro({
		auth: {
			async resolve({ request, status }) {
				const found = await auth.getSession(request.headers)
				if (found && !limiter.take(`person:${found.user.id}`, null, PERSON_LIMIT).ok) throw new AppError('RATE_LIMITED')
				const [user] = found ? await db.select().from(users).where(eq(users.id, found.user.id)) : []
				if (!user) return status(401, errorBody('UNAUTHORIZED'))
				if (request.method !== 'GET' && !request.url.endsWith('/me/restore')) await afterRestore(user.id)
				const viewer: Viewer = { user }
				return { viewer }
			},
		},
	})
