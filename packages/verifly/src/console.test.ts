import { describe, expect, test } from 'bun:test'
import { createVerifly } from './client'
import { type ConsoleOtpConfig, createConsoleOtp, DEV_OTP_CODE } from './console'
import { VeriflyError } from './errors'
import type { OtpSender } from './sender'

const PHONE = '+972552345631'

const setup = (config: Partial<ConsoleOtpConfig> = {}) => {
	const lines: string[] = []
	let time = 1_000_000
	const otp = createConsoleOtp({ environment: 'test', log: line => lines.push(line), now: () => time, ...config })
	return { otp, lines, advance: (ms: number) => (time += ms) }
}

/** For config checks that must throw before the environment matters. */
const make = (config: Partial<ConsoleOtpConfig>) => () => createConsoleOtp({ environment: 'test', ...config })

const failure = async (promise: Promise<unknown>): Promise<VeriflyError> => {
	try {
		await promise
	} catch (error) {
		expect(error).toBeInstanceOf(VeriflyError)
		return error as VeriflyError
	}
	throw new Error('expected a rejection')
}

describe('environment guard', () => {
	test('refuses production', () => {
		expect(() => createConsoleOtp({ environment: 'production' })).toThrow('"production"')
	})

	test('is an allowlist: anything but development or test refuses, including nothing at all', () => {
		// Regression: the old guard only refused the exact string 'production', so unset, 'prod' or 'staging' ran.
		const refused: unknown[] = [undefined, null, '', 'prod', 'staging', 'Production', ' development', 'DEVELOPMENT', 1]
		for (const environment of refused) {
			expect(() => createConsoleOtp({ environment } as unknown as ConsoleOtpConfig)).toThrow('createConsoleOtp')
		}
		expect(() => createConsoleOtp(undefined as unknown as ConsoleOtpConfig)).toThrow('not set')
	})

	test('runs in development and test', () => {
		expect(() => createConsoleOtp({ environment: 'development', log: () => {} })).not.toThrow()
		expect(() => createConsoleOtp({ environment: 'test', log: () => {} })).not.toThrow()
	})

	test('ignores NODE_ENV entirely: only the explicit environment counts', async () => {
		const original = process.env.NODE_ENV
		try {
			process.env.NODE_ENV = 'development'
			expect(() => createConsoleOtp({ environment: 'production' })).toThrow('production')

			process.env.NODE_ENV = 'production'
			const { otp } = setup()
			await otp.start(PHONE)
			expect(await otp.verify(PHONE, DEV_OTP_CODE)).toEqual({ phone: PHONE })
		} finally {
			process.env.NODE_ENV = original
		}
	})

	test('the environment is captured at creation and cannot be changed after', async () => {
		const config: ConsoleOtpConfig = { environment: 'test', log: () => {} }
		const otp = createConsoleOtp(config)
		config.environment = 'production'
		// Nothing to re-check: the sender never looks at config again.
		await otp.start(PHONE)
		expect(await otp.verify(PHONE, DEV_OTP_CODE)).toEqual({ phone: PHONE })
	})
})

describe('start', () => {
	test('prints the code it would have sent, with the number masked', async () => {
		const { otp, lines } = setup()
		const result = await otp.start(PHONE)

		expect(result).toEqual({ phone: PHONE })
		expect(lines).toEqual([`[otp:console] SMS to +972 5x xxx xx31: code ${DEV_OTP_CODE}`])
		expect(lines[0]).not.toContain('552345631')
	})

	test('renders a per-call template, so the Hebrew text can be checked in dev', async () => {
		const { otp, lines } = setup()
		await otp.start(PHONE, { template: 'הקוד שלך ל-Acme הוא {{code}}' })
		expect(lines[0]).toEndWith(`הקוד שלך ל-Acme הוא ${DEV_OTP_CODE}`)
	})

	test('a default template and sender name are checked like the real client and show in the log line', async () => {
		const { otp, lines } = setup({ senderName: 'Acme', template: 'Your Acme code: {{code}}' })
		await otp.start(PHONE)
		await otp.start(PHONE, { template: 'Per call {{code}}' })
		expect(lines).toEqual([
			`[otp:console] SMS from Acme to +972 5x xxx xx31: Your Acme code: ${DEV_OTP_CODE}`,
			`[otp:console] SMS from Acme to +972 5x xxx xx31: Per call ${DEV_OTP_CODE}`,
		])

		expect(make({ senderName: 'ab' })).toThrow(TypeError)
		expect(make({ template: 'no placeholder' })).toThrow(TypeError)
	})

	test('refuses what the real client refuses', async () => {
		const { otp, lines } = setup()
		await expect(otp.start(PHONE, { template: 'no placeholder' })).rejects.toBeInstanceOf(TypeError)

		const error = await failure(otp.start('+97236123456'))
		expect(error.code).toBe('invalid_phone')
		expect(lines).toHaveLength(0)
	})

	test('normalizes the number the same way', async () => {
		const { otp } = setup({ defaultCountry: 'IL' })
		expect(await otp.start('055-234-5631')).toEqual({ phone: PHONE })
		// Started in national format, verified in E.164: same pending code.
		expect(await otp.verify(PHONE, DEV_OTP_CODE)).toEqual({ phone: PHONE })
	})
})

describe('verify', () => {
	test('accepts the dev code, as typed', async () => {
		const { otp } = setup()
		await otp.start(PHONE)
		expect(await otp.verify('+972 55 234 5631', ' 123 456 ')).toEqual({ phone: PHONE })
	})

	test('rejects any other code', async () => {
		const { otp } = setup()
		await otp.start(PHONE)
		expect((await failure(otp.verify(PHONE, '654321'))).code).toBe('wrong_code')
		// Still pending after a wrong guess.
		expect(await otp.verify(PHONE, DEV_OTP_CODE)).toEqual({ phone: PHONE })
	})

	test('a code is single use', async () => {
		const { otp } = setup()
		await otp.start(PHONE)
		await otp.verify(PHONE, DEV_OTP_CODE)
		expect((await failure(otp.verify(PHONE, DEV_OTP_CODE))).code).toBe('expired')
	})

	test('nothing was sent, so nothing can be verified', async () => {
		const { otp } = setup()
		expect((await failure(otp.verify(PHONE, DEV_OTP_CODE))).code).toBe('expired')
	})

	test('pending codes are per number', async () => {
		const { otp } = setup()
		await otp.start(PHONE)
		expect((await failure(otp.verify('+12015550123', DEV_OTP_CODE))).code).toBe('expired')
	})

	test('expires after ttlMs, exactly', async () => {
		const { otp, advance } = setup({ ttlMs: 60_000 })
		await otp.start(PHONE)
		advance(59_999)
		expect(await otp.verify(PHONE, DEV_OTP_CODE)).toEqual({ phone: PHONE })

		await otp.start(PHONE)
		advance(60_000)
		expect((await failure(otp.verify(PHONE, DEV_OTP_CODE))).code).toBe('expired')
	})

	test('a resend replaces the pending code and restarts the clock', async () => {
		const { otp, advance } = setup({ ttlMs: 60_000, maxAttempts: 2 })
		await otp.start(PHONE)
		await failure(otp.verify(PHONE, '000000'))
		advance(50_000)
		await otp.start(PHONE)
		advance(50_000)
		// Fresh clock and fresh attempts: one wrong guess does not lock it.
		expect((await failure(otp.verify(PHONE, '000000'))).code).toBe('wrong_code')
		expect(await otp.verify(PHONE, DEV_OTP_CODE)).toEqual({ phone: PHONE })
	})

	test('too many wrong codes drop the pending code', async () => {
		const { otp } = setup({ maxAttempts: 3 })
		await otp.start(PHONE)
		expect((await failure(otp.verify(PHONE, '000001'))).code).toBe('wrong_code')
		expect((await failure(otp.verify(PHONE, '000002'))).code).toBe('wrong_code')
		expect((await failure(otp.verify(PHONE, '000003'))).code).toBe('rate_limited')
		// Even the right code is refused now; a new one has to be requested.
		expect((await failure(otp.verify(PHONE, DEV_OTP_CODE))).code).toBe('expired')
	})

	test('malformed input is a wrong code that costs no attempt', async () => {
		const { otp } = setup({ maxAttempts: 1 })
		await otp.start(PHONE)
		for (const input of ['', 'abc', '12']) {
			expect((await failure(otp.verify(PHONE, input))).code).toBe('wrong_code')
		}
		expect(await otp.verify(PHONE, DEV_OTP_CODE)).toEqual({ phone: PHONE })
	})

	test('an invalid number is rejected before anything else', async () => {
		const { otp } = setup()
		expect((await failure(otp.verify('nope', DEV_OTP_CODE))).code).toBe('invalid_phone')
	})

	test('a malformed code is a wrong code even with nothing pending, exactly like the real client', async () => {
		// Regression: the console sender checked for a pending code first and said 'expired' here,
		// while createVerifly says 'wrong_code' without sending anything.
		const { otp } = setup()
		const real = createVerifly({
			token: 'vfy-test',
			fetch: async () => {
				throw new Error('fetch must not be called')
			},
		})
		for (const input of ['abc', '12', '']) {
			const [fromConsole, fromReal] = [
				await failure(otp.verify(PHONE, input)),
				await failure(real.verify(PHONE, input)),
			]
			expect(fromConsole.code).toBe('wrong_code')
			expect(fromReal.code).toBe('wrong_code')
		}
	})
})

describe('config', () => {
	test('a custom code replaces the default', async () => {
		const { otp, lines } = setup({ code: '٠٠٠٠' })
		await otp.start(PHONE)
		expect(lines[0]).toEndWith('code 0000')
		expect((await failure(otp.verify(PHONE, DEV_OTP_CODE))).code).toBe('wrong_code')
		expect(await otp.verify(PHONE, '0000')).toEqual({ phone: PHONE })
	})

	test('rejects settings that would make it useless', () => {
		expect(make({ code: '12' })).toThrow(TypeError)
		expect(make({ code: 'abcdef' })).toThrow(TypeError)
		expect(make({ ttlMs: 0 })).toThrow(TypeError)
		expect(make({ ttlMs: Number.NaN })).toThrow(TypeError)
		expect(make({ maxAttempts: 0 })).toThrow(TypeError)
		expect(make({ maxAttempts: 1.5 })).toThrow(TypeError)
	})

	test('satisfies OtpSender', () => {
		const sender: OtpSender = createConsoleOtp({ environment: 'development', log: () => {} })
		expect(sender.provider).toBe('console')
	})
})
