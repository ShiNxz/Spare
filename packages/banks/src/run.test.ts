import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { scrape } from './run'

const dir = mkdtempSync(join(tmpdir(), 'yitra-banks-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** A worker that prints these lines and ends. */
const worker = (lines: unknown[]) => {
	const path = join(dir, `${crypto.randomUUID()}.mjs`)
	writeFileSync(path, lines.map(line => `console.log(${JSON.stringify(JSON.stringify(line))})`).join('\n'))
	return path
}
const REAL = fileURLToPath(new URL('../worker.mjs', import.meta.url))
/** The real worker, after this code ran in its process: it replaces the network or the browser. */
const realWorker = (before: string) => {
	const stub = join(dir, `${crypto.randomUUID()}.mjs`)
	writeFileSync(stub, before)
	const path = join(dir, `${crypto.randomUUID()}.mjs`)
	writeFileSync(path, `await import(${JSON.stringify(stub)})\nawait import(${JSON.stringify(REAL)})`)
	return path
}
const input = { company: 'leumi', credentials: {}, from: '2026-01-01', onOtp: async () => '1234' }
const step = (name: string) => ({ type: 'progress', step: name })
const failed = { type: 'done', result: { success: false, errorType: 'GENERAL_ERROR', accounts: [] } }

describe('how far a login got', () => {
	test.each([
		['the site did not open', [step('INITIALIZING'), failed], 'unsent'],
		['sent, and not let in', [step('LOGGING_IN'), step('LOGIN_FAILED'), failed], 'refused'],
		['sent, and the worker died', [step('LOGGING_IN')], 'refused'],
		['in, and reading failed', [step('LOGGING_IN'), step('LOGIN_SUCCESS'), failed], 'accepted'],
	] as const)('%s', async (_name, lines, login) => {
		expect((await scrape(input, worker([...lines]))).login).toBe(login)
	})

	test('ONE ZERO: a refused login is told apart from a login that worked', async () => {
		// The real worker with a made-up network: every address answers from the table, nothing leaves the machine.
		const run = async (answers: Record<string, unknown>) => {
			const stub = join(dir, `${crypto.randomUUID()}.mjs`)
			writeFileSync(
				stub,
				`const answers = ${JSON.stringify(answers)}
				globalThis.fetch = async url => {
					const key = Object.keys(answers).find(k => String(url).endsWith(k))
					return Response.json(key ? answers[key] : {})
				}`,
			)
			const child = Bun.spawn(['node', '--import', stub, fileURLToPath(new URL('../worker.mjs', import.meta.url))], {
				stdin: 'pipe',
				stdout: 'pipe',
				stderr: 'ignore',
			})
			const credentials = { email: 'a@b.example', password: 'x', otpLongTermToken: 'token' }
			child.stdin.write(`${JSON.stringify({ company: 'oneZero', credentials, from: '2026-01-01' })}\n`)
			child.stdin.end()
			const lines = (await new Response(child.stdout).text()).trim().split('\n')
			return lines.map(line => JSON.parse(line)).map(line => line.step ?? line.result?.errorType)
		}
		const refused = await run({ '/getIdToken': { error: 'bad' } })
		expect(refused).toContain('LOGGING_IN')
		expect(refused).not.toContain('LOGIN_SUCCESS')
		expect(refused).toContain('GENERIC')
		const accepted = await run({
			'/getIdToken': { resultData: { idToken: 'i' } },
			'/sessions/token': { resultData: { accessToken: 'a' } },
		})
		expect(accepted).toContain('LOGIN_SUCCESS')
	}, 30_000)

	test('ONE ZERO: the token from a typed code comes back, also when reading the accounts then fails', async () => {
		const bank = (accounts: string) =>
			realWorker(`
			const answers = {
				'/devices/token': { deviceToken: 'd' },
				'/otp/prepare': { otpContext: 'c' },
				'/otp/verify': { otpToken: 'long-term' },
				'/getIdToken': { idToken: 'i' },
				'/sessions/token': { accessToken: 'a' },
			}
			globalThis.fetch = async url => {
				const key = Object.keys(answers).find(k => String(url).endsWith(k))
				if (key) return Response.json({ resultData: answers[key] })
				return Response.json({ data: ${accounts} })
			}`)
		let asked = 0
		const read = (accounts: string) =>
			scrape(
				{
					...input,
					company: 'oneZero',
					credentials: { email: 'a@b.example', password: 'x', phoneNumber: '+972522345678' },
					onOtp: async () => {
						asked++
						return '1234'
					},
				},
				bank(accounts),
			)
		const good = await read('{ customer: [{ portfolios: [] }] }')
		expect([good.success, good.login, good.otpLongTermToken]).toEqual([true, 'accepted', 'long-term'])
		const half = await read('{}')
		expect([half.success, half.login, half.otpLongTermToken]).toEqual([false, 'accepted', 'long-term'])
		expect(asked).toBe(2)
	}, 30_000)

	test('ONE ZERO: a wrong code is not a refused login, and a good one leaves its token', async () => {
		const read = (stopsAt: string, onOtp = async () => '1234') =>
			scrape(
				{
					...input,
					company: 'oneZero',
					credentials: { email: 'a@b.example', password: 'x', phoneNumber: '+972522345678' },
					onOtp,
				},
				realWorker(`
				const answers = {
					'/devices/token': { deviceToken: 'd' },
					'/otp/prepare': { otpContext: 'c' },
					'/otp/verify': { otpToken: 'long-term' },
					'/getIdToken': { idToken: 'i' },
				}
				globalThis.fetch = async url => {
					const key = Object.keys(answers).find(k => String(url).endsWith(k))
					return Response.json(key && key !== ${JSON.stringify(stopsAt)} ? { resultData: answers[key] } : { error: 'bad' })
				}`),
			)
		const wrongCode = await read('/otp/verify')
		expect([wrongCode.success, wrongCode.login, wrongCode.otpLongTermToken]).toEqual([false, 'unsent', null])
		const wrongPassword = await read('/getIdToken')
		expect([wrongPassword.success, wrongPassword.login, wrongPassword.otpLongTermToken]).toEqual([
			false,
			'refused',
			'long-term',
		])
		// Nobody typed one, or the details were replaced meanwhile.
		expect((await read('', () => Promise.reject(new Error('changed')))).login).toBe('unsent')
	}, 30_000)

	test('max: a login that broke while the details were on their way counts as sent', async () => {
		// The real scraper on a page that opens, and then fails inside the step that posts the password.
		const run = (bootstrap: string) =>
			scrape(
				{ ...input, company: 'max', credentials: { username: 'u', password: 'x' } },
				realWorker(`
					import { createRequire } from 'node:module'
					const require = createRequire(${JSON.stringify(REAL)})
					const { BaseScraperWithBrowser: Base } = require('israeli-bank-scrapers/lib/scrapers/base-scraper-with-browser')
					Base.prototype.navigateTo = async () => {}
					Base.prototype.initialize = async function () {
						let calls = 0
						this.page = {
							evaluate: async () => {
								if (calls++ === 0) return ${bootstrap}
								throw new Error('Max API login request failed (403)')
							},
						}
					}`),
			)
		expect((await run('{ code: 0, authenticated: false }')).login).toBe('refused')
		expect((await run('null')).login).toBe('unsent')
	}, 30_000)
})
