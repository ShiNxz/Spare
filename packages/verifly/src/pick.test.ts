import { describe, expect, test } from 'bun:test'
import type { FetchLike } from './client'
import { DEV_OTP_CODE, type OtpEnvironment } from './console'
import { type PickOtpSenderOptions, pickOtpSender } from './pick'

const PHONE = '+972552345631'
const TOKEN = 'vfy-7Qx2'

const ok: FetchLike = async () => new Response(JSON.stringify({ verified: true }), { status: 200 })
const quiet = { log: () => {} }

const pick = (options: Partial<PickOtpSenderOptions> & { environment: OtpEnvironment }) =>
	pickOtpSender({ console: quiet, fetch: ok, ...options })

describe('pickOtpSender', () => {
	test('a token means the real client, in every environment', () => {
		for (const environment of ['development', 'test', 'production'] as const) {
			const sender = pick({ token: TOKEN, environment })
			expect(sender.provider).toBe('verifly')
		}
	})

	test('no token in development or test means the console sender', async () => {
		for (const environment of ['development', 'test'] as const) {
			for (const token of [undefined, null, '', '   \n']) {
				const sender = pick({ token, environment })
				expect(sender.provider).toBe('console')
			}
		}

		const sender = pick({ environment: 'development' })
		await sender.start(PHONE)
		expect(await sender.verify(PHONE, DEV_OTP_CODE)).toEqual({ phone: PHONE })
	})

	test('no token in production throws at boot instead of falling back to the fixed code', () => {
		// Regression: the fallback to the console sender was account takeover for every phone user.
		for (const token of [undefined, null, '', '   ']) {
			expect(() => pick({ token, environment: 'production' })).toThrow('VERIFLY_TOKEN is required in production')
		}
	})

	test('production refuses SANDBOX', () => {
		expect(() => pick({ token: TOKEN, environment: 'production', mode: 'SANDBOX' })).toThrow('LIVE')
		expect(pick({ token: TOKEN, environment: 'production', mode: 'LIVE' }).provider).toBe('verifly')
		expect(pick({ token: TOKEN, environment: 'development', mode: 'SANDBOX' }).provider).toBe('verifly')
	})

	test('an environment it does not know throws, token or not', () => {
		for (const environment of [undefined, '', 'prod', 'staging', 'Production', ' test']) {
			for (const token of [TOKEN, undefined]) {
				expect(() => pickOtpSender({ token, environment } as unknown as PickOtpSenderOptions)).toThrow('environment')
			}
		}
	})

	test('passes the shared settings to whichever sender it builds', async () => {
		const lines: string[] = []
		const dev = pickOtpSender({
			environment: 'test',
			defaultCountry: 'IL',
			senderName: 'Acme',
			template: 'Acme code {{code}}',
			console: { log: line => lines.push(line), code: '4321' },
		})
		expect(await dev.start('055-234-5631')).toEqual({ phone: PHONE })
		expect(lines).toEqual(['[otp:console] SMS from Acme to +972 5x xxx xx31: Acme code 4321'])

		const bodies: unknown[] = []
		const live = pickOtpSender({
			token: TOKEN,
			environment: 'production',
			defaultCountry: 'IL',
			senderName: 'Acme',
			template: 'Acme code {{code}}',
			fetch: async (_url, init) => {
				bodies.push(JSON.parse(String(init.body)))
				return new Response(null, { status: 204 })
			},
		})
		expect(await live.start('055-234-5631')).toEqual({ phone: PHONE })
		expect(bodies).toEqual([
			{ phone: PHONE, method: 'SMS', mode: 'LIVE', name: 'Acme', template: 'Acme code {{code}}' },
		])
	})

	test('settings the real client would refuse are refused by the console sender too', () => {
		expect(() => pick({ environment: 'development', senderName: 'ab' })).toThrow(TypeError)
		expect(() => pick({ environment: 'development', template: 'no placeholder' })).toThrow(TypeError)
	})
})
