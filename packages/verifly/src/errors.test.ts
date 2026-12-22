import { describe, expect, test } from 'bun:test'
import {
	classifyFailure,
	isVeriflyError,
	parseRetryAfter,
	scrubDetail,
	summarizeBody,
	VERIFLY_ERROR_CODES,
	VeriflyError,
} from './errors'

describe('classifyFailure', () => {
	test('statuses that mean one thing whatever the body says', () => {
		expect(classifyFailure('start', 401, { message: 'Invalid phone number' })).toBe('unauthorized')
		expect(classifyFailure('verify', 429, { message: 'Invalid code' })).toBe('rate_limited')
		expect(classifyFailure('verify', 408, undefined)).toBe('timeout')
		for (const status of [500, 502, 503, 504]) {
			expect(classifyFailure('verify', status, { message: 'Invalid code' })).toBe('unavailable')
		}
	})

	test('reads the wording of a 4xx', () => {
		expect(classifyFailure('verify', 400, { message: 'Invalid code' })).toBe('wrong_code')
		expect(classifyFailure('verify', 400, { message: 'The code you entered is incorrect' })).toBe('wrong_code')
		expect(classifyFailure('verify', 400, { message: 'Code expired' })).toBe('expired')
		expect(classifyFailure('verify', 400, { error: 'Verification not found' })).toBe('expired')
		expect(classifyFailure('start', 400, { message: 'Invalid phone number' })).toBe('invalid_phone')
		expect(classifyFailure('start', 400, { message: 'Phone number is not supported' })).toBe('invalid_phone')
		expect(classifyFailure('start', 400, { message: 'Too many requests, slow down' })).toBe('rate_limited')
		expect(classifyFailure('start', 400, { message: 'Invalid token' })).toBe('unauthorized')
	})

	test('reads machine codes the same as prose', () => {
		expect(classifyFailure('verify', 400, { code: 'INVALID_CODE' })).toBe('wrong_code')
		expect(classifyFailure('verify', 400, { error: 'CODE_EXPIRED' })).toBe('expired')
		expect(classifyFailure('start', 400, { errorCode: 'RATE_LIMITED' })).toBe('rate_limited')
		expect(classifyFailure('start', 400, { error: { code: 'invalid-phone-number' } })).toBe('invalid_phone')
	})

	test('understands Twilio codes passed through, as numbers or strings', () => {
		expect(classifyFailure('verify', 400, { code: 60202 })).toBe('rate_limited')
		expect(classifyFailure('start', 400, { code: '60203' })).toBe('rate_limited')
		expect(classifyFailure('start', 400, { code: 21211, message: 'Something' })).toBe('invalid_phone')
		expect(classifyFailure('verify', 404, { code: 20404 })).toBe('expired')
	})

	test('"attempts left" is a wrong code, not a rate limit', () => {
		expect(classifyFailure('verify', 400, { message: 'Invalid code, 2 attempts left' })).toBe('wrong_code')
		expect(classifyFailure('verify', 400, { message: 'Invalid code, no attempts left' })).toBe('rate_limited')
		expect(classifyFailure('verify', 400, { message: 'Max check attempts reached' })).toBe('rate_limited')
	})

	test('"invalid or expired" is expired: a new code gets the user in, retyping never does', () => {
		expect(classifyFailure('verify', 400, { message: 'Invalid or expired code' })).toBe('expired')
	})

	test('a 401 from /verify that is about the code is the code failing, not a revoked token', () => {
		// Regression: every 401 was 'unauthorized', so a typo showed up as PROVIDER_UNAVAILABLE and a false token alarm.
		expect(classifyFailure('verify', 401, { message: 'Invalid code' })).toBe('wrong_code')
		expect(classifyFailure('verify', 401, { message: 'Code expired' })).toBe('expired')
		expect(classifyFailure('verify', 401, { message: 'Too many attempts' })).toBe('rate_limited')
		// Anything else on a 401 is still the token, and credential wording always is.
		expect(classifyFailure('verify', 401, { message: 'Invalid token' })).toBe('unauthorized')
		expect(classifyFailure('verify', 401, { message: 'Token expired' })).toBe('unauthorized')
		expect(classifyFailure('verify', 403, { message: 'API key expired' })).toBe('unauthorized')
		expect(classifyFailure('verify', 401, { message: 'Invalid phone number' })).toBe('unauthorized')
		expect(classifyFailure('verify', 401, undefined)).toBe('unauthorized')
		expect(classifyFailure('start', 401, { message: 'Invalid code' })).toBe('unauthorized')
	})

	test('lockout wording is a rate limit, not another wrong code', () => {
		// Regression: these fell through to wrong_code, so a locked-out user kept retyping.
		expect(classifyFailure('verify', 400, { message: 'Invalid code. 0 attempts remaining' })).toBe('rate_limited')
		expect(
			classifyFailure('verify', 400, { message: 'Invalid code. You have reached the maximum number of attempts' }),
		).toBe('rate_limited')
		expect(classifyFailure('verify', 400, { message: 'Wrong code, no attempts remaining' })).toBe('rate_limited')
		expect(classifyFailure('verify', 400, { message: 'Account locked, try later' })).toBe('rate_limited')
		expect(classifyFailure('verify', 400, { message: 'Out of attempts' })).toBe('rate_limited')
		// Still a wrong code while attempts remain.
		expect(classifyFailure('verify', 400, { message: 'Invalid code, 10 attempts remaining' })).toBe('wrong_code')
		expect(classifyFailure('verify', 400, { message: 'Invalid code, 1 attempt left' })).toBe('wrong_code')
	})

	test('a cancelled verification needs a new code', () => {
		expect(classifyFailure('verify', 400, { message: 'Wrong code, verification cancelled' })).toBe('expired')
		expect(classifyFailure('verify', 200, { status: 'canceled', valid: false })).toBe('expired')
	})

	test("a router's 404 is a wrong URL, not an expired code", () => {
		// Regression: 'not found' anywhere read as expired, so a bad baseUrl sent users into a request-new-code loop.
		const fastify = { message: 'Route POST:/api/verify not found', error: 'Not Found', statusCode: 404 }
		const nest = { statusCode: 404, message: 'Cannot POST /api/verify', error: 'Not Found' }
		expect(classifyFailure('verify', 404, fastify)).toBe('unknown')
		expect(classifyFailure('verify', 404, nest)).toBe('unknown')
		expect(classifyFailure('verify', 404, 'Not found')).toBe('unknown')
		expect(classifyFailure('verify', 404, { message: 'Not Found' })).toBe('unknown')
		// The service's own words still count.
		expect(classifyFailure('verify', 404, { message: 'Verification not found' })).toBe('expired')
		expect(classifyFailure('verify', 400, { message: 'No verification found for this number' })).toBe('expired')
		expect(classifyFailure('verify', 404, { message: 'Code not found' })).toBe('expired')
		expect(classifyFailure('verify', 404, { success: false })).toBe('expired')
	})

	test('code-only outcomes are never reported for /start', () => {
		// A 404 on /start is a wrong base URL, not an expired code.
		expect(classifyFailure('start', 404, { message: 'Not found' })).toBe('unknown')
		expect(classifyFailure('start', 400, { message: 'Invalid code' })).toBe('unknown')
		expect(classifyFailure('start', 404, { code: 20404 })).toBe('unknown')
	})

	test('status fallbacks when the body says nothing', () => {
		expect(classifyFailure('start', 403, undefined)).toBe('unauthorized')
		expect(classifyFailure('verify', 410, undefined)).toBe('expired')
		expect(classifyFailure('verify', 404, {})).toBe('expired')
		// An HTML 404 is a router, not the service saying nothing is pending.
		expect(classifyFailure('verify', 404, undefined)).toBe('unknown')
		// A verify 2xx that says "no" without a reason is a code that did not match.
		expect(classifyFailure('verify', 200, { success: false })).toBe('wrong_code')
		expect(classifyFailure('start', 200, { success: false })).toBe('unknown')
	})

	test('defaults to unknown rather than guessing', () => {
		expect(classifyFailure('verify', 400, undefined)).toBe('unknown')
		expect(classifyFailure('verify', 400, { success: false })).toBe('unknown')
		expect(classifyFailure('start', 422, { message: 'Validation failed' })).toBe('unknown')
		expect(classifyFailure('start', 302, undefined)).toBe('unknown')
		expect(classifyFailure('verify', 400, [1, 2, 3])).toBe('unknown')
		expect(classifyFailure('verify', 400, null)).toBe('unknown')
	})
})

describe('scrubDetail', () => {
	test('removes the secrets it is given, wherever they appear', () => {
		const out = scrubDetail('token vfy_1 rejected; header was vfy_1', ['vfy_1'])
		expect(out).not.toContain('vfy_1')
		expect(out).toContain('[redacted]')
	})

	test('removes bearer credentials and anything long and opaque', () => {
		expect(scrubDetail('Authorization: Bearer abc.def')).toBe('Authorization: Bearer [redacted]')
		// An obviously fake key-shaped value: long and opaque is what gets redacted, whatever it is. gitleaks:allow
		expect(scrubDetail('key not_a_real_key_0000000000000000 here')).toBe('key [redacted] here')
	})

	test('removes codes and phone numbers but keeps small counts', () => {
		expect(scrubDetail('Code 123456 is wrong for +972 55-234-5631')).toBe('Code [number] is wrong for [number]')
		expect(scrubDetail('Invalid code, 2 attempts left (HTTP 400)')).toBe('Invalid code, 2 attempts left (HTTP 400)')
	})

	test('removes numbers however their digits are separated', () => {
		// Regression: only one separator character was allowed between digits, so most of these leaked.
		expect(scrubDetail('Code 123456 wrong for 055 - 234 - 5631')).toBe('Code [number] wrong for [number]')
		expect(scrubDetail('code 1,2,3,4,5,6')).toBe('code [number]')
		expect(scrubDetail('code 12/34/56')).toBe('code [number]')
		expect(scrubDetail('code 123\u2013456')).toBe('code [number]')
		expect(scrubDetail('for +972 (55) 234 - 5631.')).toBe('for [number].')
		expect(scrubDetail('code ١٢٣٤٥٦')).toBe('code [number]')
	})

	test('keeps the provider codes classifyBody knows, so a contract change is visible in logs', () => {
		// Regression: every 4+ digit run became [number], Twilio codes included.
		expect(scrubDetail('Max check attempts reached / 60202')).toBe('Max check attempts reached / 60202')
		expect(scrubDetail('Not found / 20404')).toBe('Not found / 20404')
		// Only verbatim: a longer number that merely contains one is still removed.
		expect(scrubDetail('call 602020')).toBe('call [number]')
		expect(scrubDetail('call +60202')).toBe('call [number]')
		expect(scrubDetail('unknown code 99999')).toBe('unknown code [number]')
	})

	test('strips control and bidi characters that could forge a log line', () => {
		expect(scrubDetail('ok\n[ERROR] forged\u202eline\u0000')).toBe('ok [ERROR] forged line')
	})

	test('caps the length', () => {
		const out = scrubDetail('word '.repeat(200))
		expect(out.length).toBeLessThanOrEqual(200)
		expect(out.endsWith('…')).toBe(true)
	})
})

describe('summarizeBody', () => {
	test('quotes the message and the code, nothing else', () => {
		expect(summarizeBody({ message: 'Invalid code', code: 'INVALID_CODE', phone: '+972552345631' })).toBe(
			'Invalid code / INVALID_CODE',
		)
		expect(summarizeBody({ error: { message: 'Nope', code: 60202 } })).toBe('Nope / 60202')
		expect(summarizeBody('Invalid code')).toBe('Invalid code')
	})

	test('says nothing about bodies it cannot read', () => {
		expect(summarizeBody(undefined)).toBe('')
		expect(summarizeBody({ unrelated: 'x' })).toBe('')
		expect(summarizeBody([{ message: 'hidden' }])).toBe('')
	})
})

describe('parseRetryAfter', () => {
	test('reads seconds and HTTP dates', () => {
		expect(parseRetryAfter('30')).toBe(30)
		expect(parseRetryAfter(' 0 ')).toBe(0)
		const now = Date.parse('2026-09-22T10:00:00Z')
		expect(parseRetryAfter('Tue, 22 Sep 2026 10:01:30 GMT', now)).toBe(90)
		// A date already in the past means now, not a negative wait.
		expect(parseRetryAfter('Tue, 22 Sep 2026 09:00:00 GMT', now)).toBe(0)
	})

	test('ignores junk', () => {
		expect(parseRetryAfter(null)).toBeNull()
		expect(parseRetryAfter('')).toBeNull()
		expect(parseRetryAfter('-5')).toBeNull()
		expect(parseRetryAfter('1.5')).toBeNull()
		expect(parseRetryAfter('soon')).toBeNull()
	})
})

describe('VeriflyError', () => {
	test('has a fixed message per code and serialises to its public fields only', () => {
		const error = new VeriflyError('wrong_code', { operation: 'verify', httpStatus: 400, detail: 'Invalid code' })
		expect(error.message).toBe('Verifly verify failed: the code is incorrect (HTTP 400)')
		expect(error.name).toBe('VeriflyError')
		expect(error).toBeInstanceOf(Error)
		expect(JSON.parse(JSON.stringify(error))).toEqual({
			name: 'VeriflyError',
			code: 'wrong_code',
			operation: 'verify',
			httpStatus: 400,
			detail: 'Invalid code',
			retryAfterSeconds: null,
			message: 'Verifly verify failed: the code is incorrect (HTTP 400)',
		})
	})

	test('scrubs detail itself, whoever constructed it', () => {
		const error = new VeriflyError('unknown', { detail: 'Bearer abc123 for 0552345631' })
		expect(error.detail).toBe('Bearer [redacted] for [number]')
	})

	test('every code has a message', () => {
		for (const code of VERIFLY_ERROR_CODES) {
			expect(new VeriflyError(code).message).not.toContain('undefined')
		}
	})

	test('isVeriflyError narrows by code', () => {
		const error = new VeriflyError('expired')
		expect(isVeriflyError(error)).toBe(true)
		expect(isVeriflyError(error, 'expired')).toBe(true)
		expect(isVeriflyError(error, 'wrong_code')).toBe(false)
		expect(isVeriflyError(new Error('expired'))).toBe(false)
		expect(isVeriflyError({ code: 'expired' })).toBe(false)
	})
})

describe('word boundaries in the failure wording', () => {
	test('"blocked" is an invalid phone, not a lockout', () => {
		expect(classifyFailure('start', 400, { message: 'Phone number is blocked' })).not.toBe('rate_limited')
		expect(classifyFailure('start', 400, { message: 'Blocked number' })).not.toBe('rate_limited')
	})

	test('a real lockout still reads as one', () => {
		expect(classifyFailure('verify', 429, { message: 'Account locked, try later' })).toBe('rate_limited')
	})
})
