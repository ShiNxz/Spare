import { describe, expect, test } from 'bun:test'
import { createVerifly } from './client'
import { createConsoleOtp, DEV_OTP_CODE } from './console'
import { VeriflyError, type VeriflyErrorCode } from './errors'

/**
 * Verifly's real responses, recorded against the live API in SANDBOX mode on
 * 2026-09-23. If Verifly changes a shape, these are the tests that should fail
 * first. (The success body of /verify was not observable: SANDBOX never reveals
 * its code. It is assumed to match /start's.)
 */
const RECORDED = {
	startOk: { status: 200, body: { success: true } },
	wrongCode: { status: 400, body: { success: false, message: 'Invalid code' } },
	noPending: { status: 400, body: { success: false, message: 'No pending message' } },
	badPhone: { status: 400, body: { success: false, message: 'Invalid phone number' } },
	badToken: { status: 401, body: { success: false, error: 'authorization failed' } },
} as const

/**
 * Limits Verifly documents (https://verifly.cc/docs, read 2026-12-22). Not checked against the live API. apps/api
 * counts on them for wrong codes (auth.ts) and adds the daily limits Verifly does not have.
 */
const DOCUMENTED = {
	/** The code is burned after these, and the right one then fails too. */
	wrongCodesPerCode: 5,
	/** Live codes to one number, per website. Only the newest one works. */
	codesPerNumber: { max: 5, minutes: 10 },
	secondsBetweenSends: 10,
	codeSeconds: 300,
} as const

const PHONE = '+14155550123'

const respond = (recorded: { status: number; body: unknown }) =>
	createVerifly({
		token: 'test-token',
		fetch: async () =>
			new Response(JSON.stringify(recorded.body), {
				status: recorded.status,
				headers: { 'content-type': 'application/json; charset=utf-8' },
			}),
	})

const failure = async (work: Promise<unknown>): Promise<VeriflyError> => {
	try {
		await work
	} catch (error) {
		if (error instanceof VeriflyError) return error
		throw error
	}
	throw new Error('expected a VeriflyError')
}

describe('recorded Verifly contract', () => {
	test('start succeeds on its real success body', async () => {
		await respond(RECORDED.startOk).start(PHONE)
	})

	test('each recorded failure maps to the right code', async () => {
		const cases: [keyof typeof RECORDED, 'start' | 'verify', VeriflyErrorCode][] = [
			['wrongCode', 'verify', 'wrong_code'],
			['noPending', 'verify', 'expired'],
			['badPhone', 'start', 'invalid_phone'],
			['badToken', 'start', 'unauthorized'],
			['badToken', 'verify', 'unauthorized'],
		]
		for (const [name, operation, code] of cases) {
			const verifly = respond(RECORDED[name])
			const work = operation === 'start' ? verifly.start(PHONE) : verifly.verify(PHONE, '123456')
			expect({ name, operation, code: (await failure(work)).code }).toEqual({ name, operation, code })
		}
	})

	test('the development sender burns and expires a code as Verifly documents', async () => {
		let now = 0
		const otp = createConsoleOtp({ environment: 'test', log: () => undefined, now: () => now })
		await otp.start(PHONE)
		for (let i = 0; i < DOCUMENTED.wrongCodesPerCode; i++) await failure(otp.verify(PHONE, '000000'))
		expect((await failure(otp.verify(PHONE, DEV_OTP_CODE))).code).not.toBe('wrong_code')
		await otp.start(PHONE)
		now += DOCUMENTED.codeSeconds * 1000 + 1
		expect((await failure(otp.verify(PHONE, DEV_OTP_CODE))).code).toBe('expired')
	})

	test('the request carries `phone`, not `phoneNumber` (the docs snippet was wrong)', async () => {
		let sent: unknown
		const verifly = createVerifly({
			token: 'test-token',
			fetch: async (_url, init) => {
				sent = JSON.parse(String(init?.body))
				return new Response(JSON.stringify(RECORDED.startOk.body), { status: 200 })
			},
		})
		await verifly.verify(PHONE, '123456')
		expect(sent).toMatchObject({ phone: PHONE, code: '123456' })
		expect(sent).not.toHaveProperty('phoneNumber')
	})
})
