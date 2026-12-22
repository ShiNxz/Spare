import { describe, expect, test } from 'bun:test'
import { createVerifly, type FetchLike, type VeriflyConfig } from './client'
import { VeriflyError, type VeriflyErrorCode } from './errors'
import type { OtpSender } from './sender'

// Short on purpose: the generic "long opaque string" scrubber would not catch it, so
// these tests prove the exact-match redaction does.
const TOKEN = 'vfy-7Qx2'
const PHONE = '+972552345631'

interface Call {
	url: string
	init: RequestInit
	headers: Record<string, string>
	body: Record<string, unknown>
}

const fakeFetch = (respond: (call: Call) => Response | Promise<Response>) => {
	const calls: Call[] = []
	const fetch: FetchLike = async (url, init) => {
		const call: Call = {
			url,
			init,
			headers: init.headers as Record<string, string>,
			body: JSON.parse(String(init.body)),
		}
		calls.push(call)
		return respond(call)
	}
	return { fetch, calls }
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

const client = (fetch: FetchLike, config: Partial<VeriflyConfig> = {}) =>
	createVerifly({ token: TOKEN, fetch, ...config })

/** Awaits a rejection and hands back the VeriflyError, failing loudly on anything else. */
const failure = async (promise: Promise<unknown>): Promise<VeriflyError> => {
	try {
		await promise
	} catch (error) {
		expect(error).toBeInstanceOf(VeriflyError)
		return error as VeriflyError
	}
	throw new Error('expected a rejection')
}

const neverCalled: FetchLike = async () => {
	throw new Error('fetch must not be called')
}

describe('start', () => {
	test('posts the verifly-js contract with the bearer token', async () => {
		const { fetch, calls } = fakeFetch(() => json(200, { success: true }))
		const result = await client(fetch).start(PHONE)

		expect(result).toEqual({ phone: PHONE })
		expect(calls).toHaveLength(1)
		const [call] = calls
		expect(call?.url).toBe('https://verifly.cc/api/start')
		expect(call?.init.method).toBe('POST')
		expect(call?.headers.Authorization).toBe(`Bearer ${TOKEN}`)
		expect(call?.headers['Content-Type']).toBe('application/json')
		expect(call?.body).toEqual({ phone: PHONE, method: 'SMS', mode: 'LIVE' })
		expect(call?.init.redirect).toBe('manual')
		expect(call?.init.signal).toBeInstanceOf(AbortSignal)
	})

	test('sends the number in E.164, however it was typed', async () => {
		const { fetch, calls } = fakeFetch(() => json(200, { success: true }))
		const result = await client(fetch, { defaultCountry: 'IL' }).start('\u200e055-234-5631')

		expect(result.phone).toBe(PHONE)
		expect(calls[0]?.body.phone).toBe(PHONE)
	})

	test('passes sender name and mode, and a per-call template beats the default', async () => {
		const { fetch, calls } = fakeFetch(() => json(200, { success: true }))
		const verifly = client(fetch, {
			mode: 'SANDBOX',
			senderName: 'Acme',
			template: 'Your code is {{code}}',
		})

		await verifly.start(PHONE)
		await verifly.start(PHONE, { template: 'הקוד שלך הוא {{code}}' })

		expect(calls[0]?.body).toEqual({
			phone: PHONE,
			method: 'SMS',
			mode: 'SANDBOX',
			name: 'Acme',
			template: 'Your code is {{code}}',
		})
		expect(calls[1]?.body.template).toBe('הקוד שלך הוא {{code}}')
		expect(verifly.mode).toBe('SANDBOX')
	})

	test('a template Verifly would refuse is a caller bug, caught before any request', async () => {
		const verifly = client(neverCalled)
		await expect(verifly.start(PHONE, { template: 'no placeholder here' })).rejects.toBeInstanceOf(TypeError)
		await expect(verifly.start(PHONE, { template: `{{code}}${'x'.repeat(150)}` })).rejects.toBeInstanceOf(TypeError)
		await expect(verifly.start(PHONE, { template: '' })).rejects.toBeInstanceOf(TypeError)
	})

	test('a 2xx is a send, even with an empty or non-JSON body', async () => {
		expect(await client(async () => new Response(null, { status: 204 })).start(PHONE)).toEqual({ phone: PHONE })
		expect(await client(async () => new Response('OK', { status: 200 })).start(PHONE)).toEqual({ phone: PHONE })
	})

	test('a 2xx whose body says it failed is a failure', async () => {
		const error = await failure(
			client(async () => json(200, { success: false, message: 'Invalid phone number' })).start(PHONE),
		)
		expect(error.code).toBe('invalid_phone')
		expect(error.httpStatus).toBe(200)
	})

	test('the service refusing the number', async () => {
		const error = await failure(client(async () => json(400, { message: 'Invalid phone number' })).start(PHONE))
		expect(error.code).toBe('invalid_phone')
		expect(error.operation).toBe('start')
		expect(error.detail).toBe('HTTP 400: Invalid phone number')
	})

	test('rate limited, with Retry-After', async () => {
		const error = await failure(
			client(async () => json(429, { message: 'Too many requests' }, { 'retry-after': '30' })).start(PHONE),
		)
		expect(error.code).toBe('rate_limited')
		expect(error.httpStatus).toBe(429)
		expect(error.retryAfterSeconds).toBe(30)
	})

	test('a redirect is not followed and not a send', async () => {
		const { fetch } = fakeFetch(
			() => new Response(null, { status: 302, headers: { location: 'https://elsewhere.example/api/start' } }),
		)
		const error = await failure(client(fetch).start(PHONE))
		expect(error.code).toBe('unknown')
		expect(error.httpStatus).toBe(302)
	})
})

describe('verify', () => {
	test('posts phone and code, and resolves with the E.164 number', async () => {
		const { fetch, calls } = fakeFetch(() => json(200, { verified: true }))
		const result = await client(fetch, { defaultCountry: 'IL' }).verify('055-234-5631', '123456')

		expect(result).toEqual({ phone: PHONE })
		expect(calls[0]?.url).toBe('https://verifly.cc/api/verify')
		expect(calls[0]?.headers.Authorization).toBe(`Bearer ${TOKEN}`)
		expect(calls[0]?.body).toEqual({ phone: PHONE, code: '123456' })
	})

	test('sends the timeout option only when configured', async () => {
		const { fetch, calls } = fakeFetch(() => json(200, { verified: true }))
		await client(fetch, { verifyTimeoutSeconds: 120 }).verify(PHONE, '123456')
		expect(calls[0]?.body).toEqual({ phone: PHONE, code: '123456', timeout: 120 })
	})

	test('normalizes the code as typed before sending it', async () => {
		const { fetch, calls } = fakeFetch(() => json(200, { verified: true }))
		await client(fetch).verify(PHONE, ' ١٢٣ ٤٥٦ ')
		expect(calls[0]?.body.code).toBe('123456')
	})

	test('accepts only an explicit, code-level yes', async () => {
		const bodies = [
			true,
			{ valid: true },
			{ verified: true },
			{ approved: true },
			{ isValid: true },
			{ status: 'approved' },
			{ status: 'APPROVED', valid: true },
			{ success: true, data: { verified: true } },
			{ success: true, message: 'Code verified', verified: true },
			// Twilio Verify's approval, passed through with its extra fields.
			{ sid: 'VE123', status: 'approved', valid: true, to: PHONE, channel: 'sms', amount: null, payee: null },
		]
		for (const body of bodies) {
			expect(await client(async () => json(200, body)).verify(PHONE, '123456')).toEqual({ phone: PHONE })
		}
	})

	test("Verifly's own success shape logs the user in", async () => {
		// Verifly reports every failed check as a 4xx with success:false, so a 2xx
		// with success:true is the approval (recorded contract in verdict.ts).
		for (const body of [{ success: true }, { success: true, data: null }, { success: true, token: 'abc' }]) {
			await client(async () => json(200, body)).verify(PHONE, '123456')
		}
	})

	test('a yes next to anything that says no is not a yes: the user is not logged in', async () => {
		const cases: [unknown, VeriflyErrorCode][] = [
			[{ ok: true }, 'unknown'],
			[{ status: 'success' }, 'unknown'],
			[{ success: true, data: true }, 'unknown'],
			[{ success: true, data: false }, 'wrong_code'],
			[{ success: true, message: 'Code verified', data: false }, 'wrong_code'],
			[{ success: true, result: false }, 'unknown'],
			[{ success: true, message: 'Verification failed' }, 'unknown'],
			[{ success: true, message: 'Code is not correct' }, 'unknown'],
			[{ success: true, message: 'Code rejected' }, 'unknown'],
			[{ success: true, message: 'Invalid phone number' }, 'unknown'],
			[{ success: true, status: 'error' }, 'unknown'],
			[{ success: true, status: 'unverified' }, 'unknown'],
			[{ success: true, status: 'not_verified' }, 'unknown'],
			[{ success: true, status: 'failure' }, 'unknown'],
			[{ success: true, verified: 'false' }, 'unknown'],
			[{ success: true, valid: 0 }, 'unknown'],
			[{ status: 'success', message: 'Verification failed' }, 'unknown'],
			[{ success: true, data: { result: false } }, 'unknown'],
		]
		for (const [body, code] of cases) {
			const error = await failure(client(async () => json(200, body)).verify(PHONE, '111111'))
			expect({ body, code: error.code }).toEqual({ body, code })
		}
	})

	test('a yes next to anything that says no, or that it cannot read, is not a yes', async () => {
		const cases: [unknown, VeriflyErrorCode][] = [
			[{ verified: true, data: false }, 'wrong_code'],
			[{ verified: true, success: false }, 'wrong_code'],
			[{ status: 'approved', valid: false }, 'wrong_code'],
			[{ verified: true, status: 'error' }, 'unknown'],
			[{ verified: true, result: false }, 'unknown'],
			[{ verified: true, error: 'something' }, 'unknown'],
			[{ verified: true, message: 'Verification failed' }, 'unknown'],
			[{ verified: true, message: 'Invalid code' }, 'wrong_code'],
			[{ status: 'approved', data: { valid: false } }, 'wrong_code'],
		]
		for (const [body, code] of cases) {
			const error = await failure(client(async () => json(200, body)).verify(PHONE, '111111'))
			expect({ body, code: error.code }).toEqual({ body, code })
		}
	})

	describe('wrong code', () => {
		test('a 400 that says so', async () => {
			const error = await failure(client(async () => json(400, { message: 'Invalid code' })).verify(PHONE, '111111'))
			expect(error.code).toBe('wrong_code')
			expect(error.httpStatus).toBe(400)
			expect(error.operation).toBe('verify')
		})

		test('a 200 that says no, in any of its shapes', async () => {
			const bodies = [
				false,
				{ success: false },
				{ valid: false },
				// Twilio Verify's shape for a wrong code.
				{ status: 'pending', valid: false },
				// The request worked, the code did not. A naive `success` check would log this user in.
				{ success: true, valid: false },
				{ success: true, data: { valid: false } },
				{ success: true, message: 'Invalid code' },
				{ success: true, data: false },
			]
			for (const body of bodies) {
				const error = await failure(client(async () => json(200, body)).verify(PHONE, '111111'))
				expect(error.code).toBe('wrong_code')
			}
		})

		test('"attempts left" is still a wrong code', async () => {
			const error = await failure(
				client(async () => json(400, { message: 'Invalid code, 2 attempts left' })).verify(PHONE, '111111'),
			)
			expect(error.code).toBe('wrong_code')
			expect(error.detail).toBe('HTTP 400: Invalid code, 2 attempts left')
		})

		test('a code that cannot be one is refused without spending an attempt', async () => {
			const verifly = client(neverCalled)
			for (const code of ['', '12', 'abcdef', '12345678901', '12a456']) {
				const error = await failure(verifly.verify(PHONE, code))
				expect(error.code).toBe('wrong_code')
				expect(error.httpStatus).toBeNull()
			}
		})
	})

	test('expired', async () => {
		const cases: [number, unknown][] = [
			[400, { message: 'Code expired' }],
			[400, { error: 'CODE_EXPIRED' }],
			[410, {}],
			[404, { message: 'Verification not found' }],
			[200, { success: false, status: 'expired' }],
		]
		for (const [status, body] of cases) {
			const error = await failure(client(async () => json(status, body)).verify(PHONE, '123456'))
			expect(error.code).toBe('expired')
		}
	})

	test('rate limited', async () => {
		const cases: [number, unknown, Record<string, string>?][] = [
			[429, {}, { 'retry-after': '60' }],
			[400, { message: 'Too many attempts' }],
			[400, { code: 60202, message: 'Max check attempts reached' }],
		]
		for (const [status, body, headers] of cases) {
			const error = await failure(client(async () => json(status, body, headers)).verify(PHONE, '123456'))
			expect(error.code).toBe('rate_limited')
		}
	})

	test('fails closed on a 2xx it cannot read', async () => {
		const responses = [
			() => json(200, { message: 'OK' }),
			() => json(200, {}),
			() => json(200, 'verified'),
			() => json(200, [true]),
			() => new Response('<html>ok</html>', { status: 200, headers: { 'content-type': 'text/html' } }),
			() => new Response(null, { status: 204 }),
		]
		for (const respond of responses) {
			const error = await failure(client(async () => respond()).verify(PHONE, '123456'))
			expect(error.code).toBe('unknown')
		}
	})
})

describe('transport failures', () => {
	test('HTTP 401 is unauthorized', async () => {
		const error = await failure(client(async () => json(401, { message: 'Unauthorized' })).start(PHONE))
		expect(error.code).toBe('unauthorized')
		expect(error.httpStatus).toBe(401)
	})

	test('HTTP 403 with no body is unauthorized', async () => {
		const error = await failure(client(async () => new Response(null, { status: 403 })).verify(PHONE, '123456'))
		expect(error.code).toBe('unauthorized')
	})

	test('an AbortError is a timeout', async () => {
		const error = await failure(
			client(async () => {
				throw new DOMException('The operation was aborted.', 'AbortError')
			}).verify(PHONE, '123456'),
		)
		expect(error.code).toBe('timeout')
		expect(error.httpStatus).toBeNull()
	})

	test('the request really is cut off after timeoutMs', async () => {
		// A server that never answers: only the client's own signal ends this.
		const hang: FetchLike = (_url, init) =>
			new Promise((_resolve, reject) => {
				init.signal?.addEventListener('abort', () => reject(init.signal?.reason))
			})

		const started = performance.now()
		const error = await failure(client(hang, { timeoutMs: 30 }).start(PHONE))
		expect(error.code).toBe('timeout')
		expect(error.detail).toBe('no response within 30ms')
		expect(performance.now() - started).toBeLessThan(2_000)
	})

	test('the timeout also covers a body that never finishes', async () => {
		const trickle: FetchLike = async (_url, init) => {
			const body = new ReadableStream({
				start(controller) {
					controller.enqueue(new TextEncoder().encode('{"success":'))
					init.signal?.addEventListener('abort', () => controller.error(init.signal?.reason))
				},
			})
			return new Response(body, { status: 200 })
		}
		const error = await failure(client(trickle, { timeoutMs: 30 }).verify(PHONE, '123456'))
		expect(error.code).toBe('timeout')
	})

	test('a network failure is unavailable', async () => {
		const error = await failure(
			client(async () => {
				throw new TypeError('fetch failed')
			}).start(PHONE),
		)
		expect(error.code).toBe('unavailable')
		expect(error.detail).toBe('TypeError: fetch failed')
	})

	test('something thrown that is not an Error is still a VeriflyError', async () => {
		const error = await failure(
			client(async () => {
				throw 'boom'
			}).start(PHONE),
		)
		expect(error.code).toBe('unavailable')
	})

	test('a 5xx is unavailable, and its HTML body is never quoted', async () => {
		const html = '<html><body>502 Bad Gateway <script>secret()</script></body></html>'
		const error = await failure(
			client(
				async () => new Response(html, { status: 502, headers: { 'content-type': 'text/html; charset=utf-8' } }),
			).verify(PHONE, '123456'),
		)
		expect(error.code).toBe('unavailable')
		expect(error.httpStatus).toBe(502)
		expect(error.detail).toBe('HTTP 502, body is not JSON (text/html)')
	})

	test('a JSON 5xx is unavailable even when it blames the code', async () => {
		const error = await failure(client(async () => json(500, { message: 'Invalid code' })).verify(PHONE, '123456'))
		expect(error.code).toBe('unavailable')
	})
})

describe('invalid phone numbers never reach the network', () => {
	const bad = ['', 'abc', '123', '+97236123456', '+972501234531', '+972 55 234 5631 ext 5', '055-234-5631']

	for (const phone of bad) {
		test(JSON.stringify(phone), async () => {
			const verifly = client(neverCalled)
			for (const promise of [verifly.start(phone), verifly.verify(phone, '123456')]) {
				const error = await failure(promise)
				expect(error.code).toBe('invalid_phone')
				expect(error.httpStatus).toBeNull()
			}
		})
	}

	test('input that is not a string at all', async () => {
		const verifly = client(neverCalled)
		const error = await failure(verifly.start(972552345631 as unknown as string))
		expect(error.code).toBe('invalid_phone')
	})
})

describe('the token never leaks', () => {
	const leaks = (value: string) => value.includes(TOKEN)

	const scenarios: [string, FetchLike][] = [
		['401 echoing the token', async () => json(401, { message: `Invalid token ${TOKEN}` })],
		['400 echoing the header', async () => json(400, { error: `Bad header: Authorization: Bearer ${TOKEN}` })],
		['a 2xx failure echoing it', async () => json(200, { success: false, message: `token=${TOKEN}` })],
		['a 5xx page quoting the request', async () => new Response(`Bearer ${TOKEN}`, { status: 500 })],
		[
			'a network error quoting the header',
			async () => {
				throw new TypeError(`Invalid header value: Bearer ${TOKEN}`)
			},
		],
		[
			'a timeout',
			async () => {
				throw new DOMException(`aborted ${TOKEN}`, 'TimeoutError')
			},
		],
	]

	for (const [name, fetch] of scenarios) {
		test(name, async () => {
			const verifly = client(fetch)
			for (const promise of [verifly.start(PHONE), verifly.verify(PHONE, '123456')]) {
				const error = await failure(promise)
				expect(leaks(error.message)).toBe(false)
				expect(leaks(error.detail ?? '')).toBe(false)
				expect(leaks(JSON.stringify(error))).toBe(false)
				expect(leaks(String(error))).toBe(false)
				expect(leaks(error.stack ?? '')).toBe(false)
				expect(leaks(Bun.inspect(error))).toBe(false)
				expect(Object.values(error).some(value => typeof value === 'string' && leaks(value))).toBe(false)
			}
		})
	}

	test('nor does the code or the number the service echoes back', async () => {
		const verifly = client(async () => json(400, { message: `Code 654321 is wrong for ${PHONE}` }))
		const error = await failure(verifly.verify(PHONE, '654321'))
		const serialized = JSON.stringify(error)
		expect(serialized).not.toContain('654321')
		expect(serialized).not.toContain('552345631')
	})

	test('the client object does not carry it', () => {
		const verifly = client(neverCalled)
		expect(leaks(JSON.stringify(verifly))).toBe(false)
		expect(leaks(Bun.inspect(verifly))).toBe(false)
		expect(Object.keys(verifly).sort()).toEqual(['mode', 'provider', 'start', 'verify'])
	})

	test('nor do config errors', () => {
		for (const token of [`${TOKEN} extra`, `${TOKEN}\n${TOKEN}`, `${TOKEN}é`]) {
			try {
				createVerifly({ token })
				throw new Error('expected a config error')
			} catch (error) {
				expect(error).toBeInstanceOf(TypeError)
				expect(leaks((error as Error).message)).toBe(false)
			}
		}
	})
})

describe('config', () => {
	test('a token is required', () => {
		expect(() => createVerifly({ token: '' })).toThrow(TypeError)
		expect(() => createVerifly({ token: '   ' })).toThrow(TypeError)
		expect(() => createVerifly({ token: undefined as unknown as string })).toThrow(TypeError)
	})

	test('a token with a trailing newline from .env is trimmed, not rejected', async () => {
		const { fetch, calls } = fakeFetch(() => json(200, { success: true }))
		await createVerifly({ token: `${TOKEN}\n`, fetch }).start(PHONE)
		expect(calls[0]?.headers.Authorization).toBe(`Bearer ${TOKEN}`)
	})

	test('the base URL must be https, except for a local mock', async () => {
		expect(() => client(neverCalled, { baseUrl: 'http://verifly.cc/api' })).toThrow('https')
		expect(() => client(neverCalled, { baseUrl: 'not a url' })).toThrow(TypeError)
		expect(() => client(neverCalled, { baseUrl: 'https://user:pass@verifly.cc/api' })).toThrow(TypeError)
		expect(() => client(neverCalled, { baseUrl: 'https://verifly.cc/api?x=1' })).toThrow(TypeError)

		const { fetch, calls } = fakeFetch(() => json(200, { success: true }))
		await client(fetch, { baseUrl: 'http://localhost:4010/api///' }).start(PHONE)
		expect(calls[0]?.url).toBe('http://localhost:4010/api/start')
	})

	test('rejects option values Verifly or fetch would refuse', () => {
		expect(() => client(neverCalled, { timeoutMs: 0 })).toThrow(TypeError)
		expect(() => client(neverCalled, { timeoutMs: 1.5 })).toThrow(TypeError)
		expect(() => client(neverCalled, { timeoutMs: 120_000 })).toThrow(TypeError)
		expect(() => client(neverCalled, { mode: 'TEST' as never })).toThrow(TypeError)
		expect(() => client(neverCalled, { senderName: 'ab' })).toThrow(TypeError)
		expect(() => client(neverCalled, { senderName: 'x'.repeat(12) })).toThrow(TypeError)
		for (const senderName of ['שלום', '12345', 'a-b-c'])
			expect(() => client(neverCalled, { senderName })).toThrow(TypeError)
		expect(() => client(neverCalled, { template: 'Your code' })).toThrow('{{code}}')
		expect(() => client(neverCalled, { verifyTimeoutSeconds: 19 })).toThrow(TypeError)
		expect(() => client(neverCalled, { verifyTimeoutSeconds: 501 })).toThrow(TypeError)
	})

	test('accepts the boundaries exactly', () => {
		expect(() => client(neverCalled, { senderName: 'abc', verifyTimeoutSeconds: 20, timeoutMs: 1 })).not.toThrow()
		expect(() => client(neverCalled, { senderName: 'x'.repeat(11), verifyTimeoutSeconds: 500 })).not.toThrow()
		expect(() => client(neverCalled, { template: `{{code}}${'x'.repeat(142)}` })).not.toThrow()
	})

	test('satisfies OtpSender', () => {
		const sender: OtpSender = client(neverCalled)
		expect(sender.provider).toBe('verifly')
	})
})
