/** Limits on what the API may cost and keep: SMS, Claude, OAuth registrations. INTEGRATION=1, as app.integration.test.ts. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
	alerts,
	bankAccounts,
	eq,
	goalDeposits,
	goals,
	householdMembers,
	households,
	listItems,
	merchantRules,
	oauthClients,
	oauthConsents,
	profiles,
	pushDevices,
	recurrings,
	sql,
	transactions,
	usageCounters,
	type User,
	users,
} from 'db'
import { AppError, addDays, addMonths, cycleOf, merchantKeyOf, today } from 'core'
import { type OtpSender, VeriflyError } from 'verifly'
import { createTestDatabase, type TestDatabase } from '../../../packages/db/src/test-database'
import { createAuth } from './auth'
import { createDeps } from './deps'
import { type ApiEnv, EnvError, loadEnv } from './env'
import { ask, type ClaudeRequest, costOf, hasContact, review, reviewDue } from './lib/ai'
import { addManual, addRecurring, addToList, cashAccount, createGoal, decideRecurring } from './lib/actions'
import { refreshPerson } from './lib/finance'
import { pushAlerts } from './lib/digest'
import { pruneOAuth } from './lib/mcp/connections'
import { TOOLS } from './lib/mcp/tools'
import { householdView } from './lib/people'
import { createPushSender } from './lib/push'
import { createRateLimiter, createTurns } from './lib/rate-limit'
import { sayRecurringSame } from './lib/same'
import { DAY, opensAt, record, usedIn } from './lib/usage'
import { createApp } from './server'

const run = process.env.INTEGRATION === '1' ? describe : describe.skip
const WEB = 'http://localhost:4600'
const SOURCE = {
	NODE_ENV: 'test',
	DATABASE_URL: 'postgres://x@127.0.0.1:1/x',
	WEB_URL: WEB,
	BETTER_AUTH_SECRET: 'x'.repeat(40),
	SEAL_KEYS: `k1:${Buffer.alloc(32, 7).toString('base64')}`,
}

describe('limits without a database', () => {
	test('environment: safe defaults, and mistakes are named', () => {
		const production = { ...SOURCE, NODE_ENV: 'production', WEB_URL: 'https://a.example', VERIFLY_TOKEN: 't' }
		expect(loadEnv(production).signup).toEqual({ countries: ['IL'], smsDailyMax: 200 })
		expect(loadEnv(production).aiBudget).toEqual({ person: 2_000_000, total: 10_000_000 })
		const set = loadEnv({ ...production, SIGNUP_COUNTRIES: 'il, us', SMS_DAILY_MAX: '7', AI_DAILY_USD: '0.5' })
		expect(set.signup).toEqual({ countries: ['IL', 'US'], smsDailyMax: 7 })
		expect(set.aiBudget.person).toBe(500_000)
		for (const [key, value] of [
			['SIGNUP_COUNTRIES', 'UK'],
			['SMS_DAILY_MAX', 'many'],
			['AI_DAILY_USD', '-1'],
			['AI_DAILY_USD_TOTAL', 'x'],
		] as const)
			expect(() => loadEnv({ ...production, [key]: value })).toThrow(new EnvError([key]))
	})

	test('cost of an answer in micro-dollars', () => {
		const usage = {
			input_tokens: 100,
			output_tokens: 10,
			cache_read_input_tokens: 1000,
			cache_creation_input_tokens: 20,
		}
		expect(costOf(usage as never)).toBe(400 + 200 + 200 + 100)
		expect(costOf({ ...usage, iterations: [usage, usage] } as never)).toBe(1800)
		expect(costOf({ ...usage, cache_read_input_tokens: 1, cache_creation_input_tokens: null } as never)).toBe(601)
	})

	test('a report with an address or a phone number is caught, amounts and days are not', () => {
		for (const text of [
			'החשבון נחסם, יש להתקשר ל-052-1234567',
			'טלפון 0521234567 ₪',
			'להתקשר +972 52 123 4567',
			'להתקשר (03) 123.45.67',
			'חייגו *2345',
			'חייגו 2345*',
			'1-700-123-456',
			'05\u200f2123\u200f4567',
			'https://evil.example/x',
			'www.evil',
			'כנסו ל-bank-release.com',
			'כנסו לבנק.קום',
			'כנסו ל-בנק.com',
			'052/123/4567',
			'052,123,4567',
			'0,52,123,456,7',
			'052, 123, 4567',
			'052:123:4567',
			'052_123_4567',
			'052 123 4567 ₪',
			'חייגו *2345 ₪',
			'\u0660\u0665\u0662\u0661\u0662\u0663\u0664\u0665\u0666\u0667',
			'1700-123456 ₪',
			'2025-2026-1234',
			'052•123•4567',
			'052|123|4567',
			'052+123+4567',
			'052~123~4567',
			'052=123=4567',
			'052 -- 123 -- 4567',
			'כנסו ל-bank-release . com',
			'9725/2123/4567',
			'1-700-12-34:56',
			'1-700-123 10:30',
			'05:21-23:45 67',
			'052 123 4567 ₪',
			'052, 123, 4567',
			'0312 34567 ₪',
			'0521 234567 ₪',
			'0521, 234, 567 ₪',
			'972 0521 2,345 ₪',
		])
			expect([text, hasContact(text)]).toEqual([text, true])
		for (const text of [
			'שילמת 1,250 ₪ ב-14.3',
			'חיוב של 123456 ש"ח ב-14.03.2026',
			'₪1,234,567 נכנסו ב-2026-03-14',
			'3 חיובים של 49.90 ₪, 59.90 ₪ ו-69.90 ₪ בין 1.12 ל-15.12',
			'עלייה של 12% ב-2026',
			'בין 14.12-20.12 ירדו 1,000',
			'בין 1200-1500 ₪',
			'בין 1,200 - 1,500 ₪ בחודש',
			'צפי של 12000-15000 ש"ח',
			'בשנים 2025-2026',
			'ב-1200-1500 ₪, לעומת ב-2024-2025',
			'מ-03/2026 עד 10/2026',
			'ב-03.12, 1,250 ₪',
			'חיובים של 49.90, 59.90, 69.90',
			'החיוב כפול.כדאי לבדוק',
			'החיוב כפול. Netflix גבו פעמיים',
			'בין 10:30-12:45',
			'בין 09:30-12:45',
			'בשעה 09:30',
			'בשנים 2024/2025',
			'מחירים של 1200/1300/1400',
			'בין 3500-4200 בחודש',
			'חיובים של 49.90 59.90 69.90 ₪',
			'ירד מ-0 ₪ ל-1,250 ₪',
			'עמלה של 0.50 ₪, 1,250 ₪ ו-300 ₪',
			'הכרטיס שמסתיים ב-0421, 1,250 ₪',
			'כרטיס 0421 (1,250 ₪) חויב',
			'כרטיס 0421: 3,200 ₪',
			'כרטיס 0421 - 1,250.90 ₪',
			'כרטיס 0099, 300 ₪',
			'כרטיס 0421, 12,500 ₪',
			'חיוב ב-08:30, 250 ₪',
		])
			expect([text, hasContact(text)]).toEqual([text, false])
	})
})

run('limits', () => {
	let base: TestDatabase
	let env: ApiEnv
	let deps: ReturnType<typeof createDeps>
	const sent: string[] = []
	const sms = {
		provider: 'fake',
		start: async (phone: string) => {
			sent.push(phone)
			return { phone }
		},
		verify: async (phone: string) => ({ phone }),
	}
	const appWith = (change: Partial<ApiEnv>, sender: OtpSender = sms) => {
		const own = { ...env, ...change }
		return createApp({ ...deps, env: own, auth: createAuth(own, base.db, deps.logger, deps.secrets, { sms: sender }) })
	}
	const send = async (app: ReturnType<typeof createApp>, phoneNumber: string, address?: string) => {
		const response = await app.handle(
			new Request(`${WEB}/api/auth/phone-number/send-otp`, {
				method: 'POST',
				headers: {
					origin: WEB,
					'content-type': 'application/json',
					...(address ? { 'x-forwarded-for': `${address}, 10.0.0.1` } : {}),
				},
				body: JSON.stringify({ phoneNumber }),
			}),
		)
		return { status: response.status, data: await response.json() }
	}
	/** An Israeli mobile number of its own for each test. */
	const phone = (n: number) => `+97255234${String(5700 + n)}`
	const number = (phoneNumber: string) => deps.secrets.tag(`phone/${phoneNumber}`)
	const person = async (phoneNumber: string, name = 'נועה'): Promise<User> => {
		const [user] = await base.db
			.insert(users)
			.values({ id: crypto.randomUUID(), name, email: `${phoneNumber}@phone.invalid`, phoneNumber })
			.returning()
		if (!user) throw new Error('no user')
		await base.db.insert(profiles).values({ userId: user.id, aiEnabled: true })
		return user
	}
	const home = async (...members: User[]) => {
		const [household] = await base.db
			.insert(households)
			.values({ name: 'הבית', ownerId: members[0]?.id ?? '' } as never)
			.returning()
		if (!household) throw new Error('no household')
		await base.db.insert(householdMembers).values(members.map(m => ({ userId: m.id, householdId: household.id })))
	}
	const usage = { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
	const uses = (...calls: [string, Record<string, unknown>][]) => ({
		stop_reason: 'tool_use',
		content: calls.map(([name, input], i) => ({ type: 'tool_use', id: `t${i}`, name, input })),
		usage,
	})
	const says = (text: string) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }], usage })
	/** A Claude that gives these replies in turn, and keeps what it was asked. */
	const fake = (...replies: unknown[]) => {
		const requests: ClaudeRequest[] = []
		return {
			requests,
			claude: async (request: ClaudeRequest) => {
				requests.push(structuredClone(request))
				const next = replies.shift()
				if (!next) throw new Error('no reply')
				return (typeof next === 'function' ? await next() : next) as never
			},
		}
	}
	const results = (request: ClaudeRequest | undefined) =>
		(request?.messages.at(-1)?.content ?? []) as { content: string; is_error?: boolean }[]

	beforeAll(async () => {
		base = await createTestDatabase('limits')
		await base.migrate()
		env = loadEnv({ ...SOURCE, DATABASE_URL: base.url })
		deps = createDeps(env, { db: base.db })
	})
	afterAll(async () => base?.drop())

	test('SMS: five an hour to one number, from any address, also side by side', async () => {
		const app = appWith({ production: true })
		const all = await Promise.all(Array.from({ length: 9 }, (_, i) => send(app, phone(1), `203.0.113.${i + 1}`)))
		expect(all.filter(r => r.status === 200).length).toBe(5)
		expect(sent.filter(p => p === phone(1)).length).toBe(5)
		const refused = await send(app, phone(1), '203.0.113.50')
		expect(refused.status).toBe(429)
		expect(refused.data).toMatchObject({ code: 'RATE_LIMITED', params: { reason: 'sms_number' } })
		const wait = new Date(refused.data.params.retryAt).getTime() - Date.now()
		expect(wait).toBeGreaterThan(0)
		expect(wait).toBeLessThanOrEqual(3_600_000)
	})

	test('SMS: a send Verifly refused is not counted against the number, one that may have gone out is', async () => {
		let status = 400
		const failing = {
			provider: 'test',
			start: async () => {
				throw new VeriflyError('unknown', { operation: 'start', httpStatus: status })
			},
			verify: async (phone: string) => ({ phone }),
		}
		const app = appWith({ production: true }, failing)
		const total = await usedIn(base.db, 'sms:new', DAY)
		for (let i = 0; i < 7; i++) expect((await send(app, phone(5), '203.0.113.55')).status).toBe(503)
		expect(await usedIn(base.db, `sms:sent-day:${number(phone(5))}`, DAY)).toBe(0)
		expect(await usedIn(base.db, 'sms:new', DAY)).toBe(total)
		// The address still pays, so nobody can make us ask Verifly without end.
		expect(await usedIn(base.db, `sms:address:${deps.secrets.tag('address/203.0.113.55')}`, DAY)).toBe(7)
		expect((await send(appWith({ production: true }), phone(5), '203.0.113.55')).status).toBe(200)
		status = 502
		for (let i = 0; i < 4; i++) expect((await send(app, phone(5), '203.0.113.55')).status).toBe(503)
		expect((await send(app, phone(5), '203.0.113.55')).data.params.reason).toBe('sms_number')
	})

	test('SMS: ten a day to one number', async () => {
		await record(base.db, `sms:sent-day:${number(phone(2))}`, DAY, 9)
		const app = appWith({ production: true })
		expect((await send(app, phone(2), '203.0.113.60')).status).toBe(200)
		expect((await send(app, phone(2), '203.0.113.61')).status).toBe(429)
	})

	test('SMS: twenty a day from one address, which then uses up nobody’s number', async () => {
		const app = appWith({ production: true })
		// One /64 is one address.
		for (let i = 0; i < 20; i++) expect((await send(app, phone(100 + i), `2001:db8:1:2::${i + 1}`)).status).toBe(200)
		expect((await send(app, phone(130), '2001:db8:1:2::99')).data.params.reason).toBe('sms_address')
		expect(await usedIn(base.db, `sms:sent-day:${number(phone(130))}`, DAY)).toBe(0)
		expect((await send(app, phone(130), '2001:db8:1:3::1')).status).toBe(200)
		// Whoever used the address up does not lock out a person who has an account behind it.
		await person(phone(131))
		expect((await send(app, phone(131), '2001:db8:1:2::99')).status).toBe(200)
	})

	test('SMS: two hundred a day from one address to numbers with an account, so nobody can look for them', async () => {
		const app = appWith({ production: true })
		const [address, other] = ['203.0.113.90', '203.0.113.91']
		for (const n of [140, 141, 142]) await person(phone(n))
		await record(base.db, `sms:address-known:${deps.secrets.tag(`address/${address}`)}`, DAY, 194)
		// Asking for one number over and over uses up only what was sent.
		for (let i = 0; i < 12; i++) expect((await send(app, phone(140), address)).status).toBe(i < 5 ? 200 : 429)
		expect((await send(app, phone(141), address)).status).toBe(200)
		expect((await send(app, phone(142), address)).data.params.reason).toBe('sms_address')
		expect(await usedIn(base.db, `sms:sent-day:${number(phone(142))}`, DAY)).toBe(0)
		expect((await send(app, phone(142), other)).status).toBe(200)
		// New numbers there have their own twenty.
		expect((await send(app, phone(143), address)).status).toBe(200)
	})

	test('SMS: when the hour and the day are both used up, the time told is the next day', async () => {
		const app = appWith({ production: true })
		await record(base.db, `sms:sent-day:${number(phone(4))}`, DAY, 5)
		for (let i = 0; i < 5; i++) expect((await send(app, phone(4), '203.0.113.95')).status).toBe(200)
		const refused = await send(app, phone(4), '203.0.113.95')
		expect(refused.data.params).toEqual({ reason: 'sms_number', retryAt: opensAt(DAY) })
	})

	test('SMS: a new number only from the allowed countries, an account from anywhere', async () => {
		const british = '+447400123456'
		const app = appWith({ production: true })
		const refused = await send(app, british, '203.0.113.70')
		expect([refused.status, refused.data.code]).toEqual([403, 'FORBIDDEN'])
		expect(sent).not.toContain(british)
		const open = appWith({ production: true, signup: { countries: ['IL', 'GB'], smsDailyMax: 200 } })
		expect((await send(open, british, '203.0.113.70')).status).toBe(200)
		await person(british)
		expect((await send(app, british, '203.0.113.70')).status).toBe(200)
	})

	test('SMS: the daily total stops new numbers, not people with an account', async () => {
		const used = await usedIn(base.db, 'sms:new', DAY)
		const app = appWith({ production: true, signup: { countries: ['IL'], smsDailyMax: used + 1 } })
		expect((await send(app, phone(200), '203.0.113.80')).status).toBe(200)
		expect((await send(app, phone(201), '203.0.113.80')).data.params.reason).toBe('sms_total')
		await person(phone(202))
		expect((await send(app, phone(202), '203.0.113.80')).status).toBe(200)
	})

	test('SMS: no counter keeps the number or the address', async () => {
		const app = appWith({ production: true })
		expect((await send(app, phone(203), '198.51.100.7')).status).toBe(200)
		const keys = (await base.db.select().from(usageCounters)).map(c => c.key).join()
		expect(keys).toContain('sms:sent-day:')
		expect(keys).not.toContain(phone(203).slice(1))
		expect(keys).not.toContain('198.51.100')
	})

	test('SMS: development signs the same number in as often as it likes', async () => {
		const app = appWith({})
		for (let i = 0; i < 25; i++) expect((await send(app, phone(3))).status).toBe(200)
	})

	test('AI: the day’s allowance is counted, and stops an answer under way', async () => {
		const user = await person(phone(300))
		const { claude, requests } = fake(uses(['get_budgets', {}]), says('לא אמור להגיע'))
		// One request costs 6,000 micro-dollars here.
		const budget = { person: 6_000, total: 1_000_000 }
		const error = await ask({ db: base.db, claude, logger: deps.logger, budget }, user, 'מה המצב?').catch(e => e)
		expect(error).toMatchObject({ code: 'RATE_LIMITED', params: { reason: 'ai_budget' } })
		expect(requests.length).toBe(1)
		expect(await usedIn(base.db, `ai:person:${user.id}`, DAY)).toBe(6_000)
		expect(await usedIn(base.db, 'ai:everyone', DAY)).toBe(6_000)

		// The review is under it too, and so is everyone together.
		const other = await person(phone(301))
		const next = fake(says('done'))
		const total = { person: 1_000_000, total: 6_000 }
		await expect(
			review({ db: base.db, claude: next.claude, logger: deps.logger, budget: total }, other),
		).rejects.toThrow('limit for today')
		expect(next.requests.length).toBe(0)
	})

	test('AI: a review the allowance refused is still due, and the round goes on or stops', async () => {
		// Only these people are due here.
		await base.db.update(profiles).set({ aiEnabled: false })
		const people: User[] = []
		for (let i = 0; i < 3; i++) people.push(await person(phone(320 + i)))
		await base.db.update(profiles).set({ onboardedAt: new Date() }).where(eq(profiles.aiEnabled, true))
		const at = async () =>
			Promise.all(
				people.map(async p => {
					const [row] = await base.db.select().from(profiles).where(eq(profiles.userId, p.id))
					return row?.aiReviewedAt != null
				}),
			)
		const [first, second] = people as [User, User]
		await expect(
			review({ db: base.db, claude: fake().claude, logger: deps.logger, budget: { person: 0, total: 1 } }, first),
		).rejects.toThrow('limit for today')
		expect(await at()).toEqual([false, false, false])

		const used = await usedIn(base.db, 'ai:everyone', DAY)
		const stopped = fake(says('done'))
		await reviewDue({
			db: base.db,
			claude: stopped.claude,
			logger: deps.logger,
			budget: { person: 1_000_000, total: used },
		})
		expect([stopped.requests.length, await at()]).toEqual([0, [false, false, false]])

		// The first used up their own day: they stay due, and take nobody's place.
		await base.db
			.update(profiles)
			.set({ aiReviewedAt: new Date(0) })
			.where(eq(profiles.userId, second.id))
		await record(base.db, `ai:person:${first.id}`, DAY, 10_000)
		const going = fake(says('done'), says('done'))
		await reviewDue(
			{ db: base.db, claude: going.claude, logger: deps.logger, budget: { person: 10_000, total: used + 1_000_000 } },
			2,
		)
		expect(going.requests.length).toBe(2)
		const rows = await base.db.select().from(profiles).where(eq(profiles.aiEnabled, true))
		const since = Date.now() - 60_000
		const reviewed = rows.filter(r => (r.aiReviewedAt?.getTime() ?? 0) > since).map(r => r.userId)
		expect(reviewed.sort()).toEqual(
			people
				.slice(1)
				.map(p => p.id)
				.sort(),
		)
	})

	test('AI: a review the allowance cut is still due, unless it already told something', async () => {
		const reviewedAt = async (user: User) => {
			const [row] = await base.db.select().from(profiles).where(eq(profiles.userId, user.id))
			return row?.aiReviewedAt ?? null
		}
		const cut = async (user: User, first: unknown) => {
			const { claude, requests } = fake(first, says('done'))
			const budget = { person: 6_000, total: 1_000_000 }
			await expect(review({ db: base.db, claude, logger: deps.logger, budget }, user)).rejects.toThrow(
				'limit for today',
			)
			expect(requests.length).toBe(1)
		}
		const [silent, told] = [await person(phone(330)), await person(phone(331))]
		await cut(silent, uses(['get_budgets', {}]))
		expect(await reviewedAt(silent)).toBeNull()
		await cut(told, uses(['report', { title: 'חיוב כפול', body: '1,250 ₪ ירדו פעמיים', urgent: false }]))
		expect(await reviewedAt(told)).not.toBeNull()
	})

	test('AI: the route answers RATE_LIMITED with the reason, and says it when it happens half way', async () => {
		const number = phone(302)
		const { claude } = fake(uses(['get_budgets', {}]))
		const own = { ...env, aiBudget: { person: 6_000, total: 1_000_000 } }
		const app = createApp({
			...deps,
			env: own,
			claude,
			auth: createAuth(own, base.db, deps.logger, deps.secrets, { sms }),
		})
		const call = async (method: string, path: string, cookie = '', body?: unknown) => {
			const response = await app.handle(
				new Request(`${WEB}/api${path}`, {
					method,
					headers: { origin: WEB, cookie, 'content-type': 'application/json' },
					...(body ? { body: JSON.stringify(body) } : {}),
				}),
			)
			return { response, status: response.status, data: await response.json() }
		}
		await call('POST', '/auth/phone-number/send-otp', '', { phoneNumber: number })
		const { response } = await call('POST', '/auth/phone-number/verify', '', { phoneNumber: number, code: '123456' })
		const cookie = response.headers
			.getSetCookie()
			.map(c => c.split(';')[0])
			.join('; ')
		await call('PATCH', '/me', cookie, { aiEnabled: true })
		expect((await call('POST', '/ai/ask', cookie, { question: 'היי' })).status).toBe(200)
		let state = await call('GET', '/ai', cookie)
		for (let i = 0; i < 100 && state.data.waiting; i++) {
			await Bun.sleep(20)
			state = await call('GET', '/ai', cookie)
		}
		expect(state.data).toMatchObject({ error: 'RATE_LIMITED', errorReason: 'ai_budget' })
		expect(new Date(state.data.errorRetryAt).getTime()).toBeGreaterThan(Date.now())
		const refused = await call('POST', '/ai/ask', cookie, { question: 'היי' })
		expect(refused.status).toBe(429)
		expect(refused.data.error).toMatchObject({ code: 'RATE_LIMITED', params: { reason: 'ai_budget' } })
	})

	test('AI: turning it off stops an answer under way', async () => {
		const user = await person(phone(303))
		const off = async () => {
			await base.db.update(profiles).set({ aiEnabled: false }).where(eq(profiles.userId, user.id))
			return uses(['get_budgets', {}])
		}
		const { claude, requests } = fake(off, says('x'))
		const error = await ask({ db: base.db, claude, logger: deps.logger }, user, 'מה המצב?').catch(e => e)
		expect(error.code).toBe('AI_OFF')
		expect(requests.length).toBe(1)
		await expect(review({ db: base.db, claude, logger: deps.logger }, user)).rejects.toThrow('off')
		expect(requests.length).toBe(1)
	})

	test('AI: in a household it writes nothing others see; alone, and over MCP, it does', async () => {
		const [a, b] = [await person(phone(304)), await person(phone(305), 'דן')]
		await home(a, b)
		const shared = await createGoal(base.db, a.id, { name: 'טיול', target: 100_000, shared: true })
		const own = await createGoal(base.db, a.id, { name: 'מחשב', target: 100_000 })
		const cash = await cashAccount(base.db, a.id)
		await base.db.update(bankAccounts).set({ visibility: 'shared' }).where(eq(bankAccounts.id, cash.id))
		const { claude, requests } = fake(
			uses(
				['add_to_shopping_list', { name: 'יתרה 12,345' }],
				['create_goal', { name: 'משכורת 20,000', target: 1, shared: true }],
				['record_goal_deposit', { goal_id: shared.id, amount: 123 }],
				['add_cash', { name: 'יתרה 12,345', amount: -1 }],
				['record_goal_deposit', { goal_id: own.id, amount: 5 }],
				['create_goal', { name: 'שלי', target: 10 }],
			),
			says('סיימתי'),
		)
		await ask({ db: base.db, claude, logger: deps.logger }, a, 'תעדכן')
		expect(results(requests[1]).map(r => r.is_error === true)).toEqual([true, true, true, true, false, false])
		expect(results(requests[1])[0]?.content).toContain('only the person can do it')
		expect((await base.db.select().from(listItems)).length).toBe(0)
		expect((await base.db.select().from(goalDeposits)).map(d => d.goalId)).toEqual([own.id])
		expect((await base.db.select().from(goals)).map(g => g.name).sort()).toEqual(['טיול', 'מחשב', 'שלי'].sort())

		// A private account still marks purchases shared by a rule for the shop, or for everything bought from it.
		await base.db.update(bankAccounts).set({ visibility: 'private' }).where(eq(bankAccounts.id, cash.id))
		await base.db.insert(merchantRules).values({ userId: a.id, merchantKey: 'סופר', shared: true })
		const cashCalls = async () => {
			const next = fake(
				uses(
					['add_cash', { name: 'סופר 12345', amount: -1 }],
					['add_cash', { name: 'יתרה 98765', amount: -1 }],
					['add_cash', { name: 'מתנה', amount: 50 }],
				),
				says('סיימתי'),
			)
			await ask({ db: base.db, claude: next.claude, logger: deps.logger }, a, 'תרשום')
			return results(next.requests[1]).map(r => r.is_error === true)
		}
		expect(await cashCalls()).toEqual([true, false, false])
		await base.db.update(bankAccounts).set({ autoShare: true }).where(eq(bankAccounts.id, cash.id))
		expect(await cashCalls()).toEqual([true, true, false])
		const written = await base.db.select().from(transactions).where(eq(transactions.userId, a.id))
		expect(written.filter(t => t.shared)).toEqual([])
		expect(written.length).toBe(3)

		const alone = await person(phone(306))
		const single = fake(uses(['add_to_shopping_list', { name: 'חלב' }]), says('הוספתי'))
		await ask({ db: base.db, claude: single.claude, logger: deps.logger }, alone, 'תוסיף חלב')
		expect(results(single.requests[1])[0]?.is_error).toBeUndefined()

		const add = TOOLS.find(t => t.name === 'add_to_shopping_list')
		await add?.run({ db: base.db, user: a, by: 'user' }, { name: 'לחם' })
		expect((await base.db.select().from(listItems)).map(i => i.name).sort()).toEqual(['חלב', 'לחם'].sort())
		await addToList(base.db, b.id, { name: 'ביצים' })
	})

	test('AI: a payment it added like a shared one never renames that one for the household', async () => {
		const [a, b] = [await person(phone(340)), await person(phone(341), 'דן')]
		await home(a, b)
		const now = today()
		const cash = await cashAccount(base.db, a.id)
		const charges = [4, 3, 2, 1].map(n => addDays(addMonths(now, -n), 5))
		await base.db.insert(transactions).values(
			charges.map(on => ({
				userId: a.id,
				accountId: cash.id,
				externalKey: on,
				bookedOn: on,
				chargedOn: on,
				amount: -5_500,
				description: 'נטפליקס',
				merchantKey: merchantKeyOf('נטפליקס'),
				category: 'subscriptions',
				kind: 'expense',
				source: 'bank',
			})) as never,
		)
		await refreshPerson(base.db, a.id)
		const bills = async () => (await householdView(base.db, b.id, cycleOf(now, 1)))?.bills.map(bill => bill.name)
		const mine = () => base.db.select().from(recurrings).where(eq(recurrings.userId, a.id))
		const [bill] = await mine()
		await decideRecurring(base.db, a.id, bill?.id ?? '', { shared: true })
		expect(await bills()).toEqual(['נטפליקס'])
		const { claude, requests } = fake(
			uses([
				'add_recurring',
				{ name: 'נטפליקס יתרה 98,765', amount: -55, cadence: 'monthly', next: bill?.nextOn, category: 'other' },
			]),
			says('סיימתי'),
		)
		await ask({ db: base.db, claude, logger: deps.logger }, a, 'תוסיף')
		expect(results(requests[1])[0]?.is_error).toBeUndefined()
		expect(await bills()).toEqual(['נטפליקס'])
		// Also once the person says it is the same payment: only a name the person chose moves to the shared one.
		const typed = (await mine()).find(r => r.id !== bill?.id)
		await sayRecurringSame(base.db, a.id, typed?.id ?? '', bill?.id ?? '')
		expect((await mine()).find(r => r.id === typed?.id)?.matchedId).toBe(bill?.id)
		expect(await bills()).toEqual(['נטפליקס'])
	})

	test('a comment’s words and writer never reach the model', async () => {
		const user = await person(phone(307))
		await base.db.insert(alerts).values([
			{ userId: user.id, kind: 'comment', key: 'c1', title: 'INJECT-TITLE', body: 'INJECT-BODY', level: 'low' },
			{ userId: user.id, kind: 'household', key: 'h1', title: 'INJECT-NAME', body: 'INJECT-BODY', level: 'high' },
			{ userId: user.id, kind: 'weekly', key: 'w1', title: 'סיכום', body: 'שבוע רגיל', level: 'low' },
		] as never)
		const { claude, requests } = fake(uses(['list_alerts', {}]), says('done'))
		await review({ db: base.db, claude, logger: deps.logger }, user)
		const seen = results(requests[1])[0]?.content ?? ''
		expect(seen).not.toContain('INJECT')
		expect(seen).toContain('New comment')
		expect(seen).toContain('שבוע רגיל')
	})

	test('the review cannot send a phone number or an address as its own advice', async () => {
		const user = await person(phone(308))
		const { claude, requests } = fake(
			uses(
				['report', { title: 'החשבון נחסם', body: 'יש להתקשר ל-052-1234567', urgent: true }],
				['report', { title: 'חיוב כפול', body: '1,250 ₪ ירדו פעמיים ב-14.3', urgent: false }],
			),
			says('done'),
		)
		expect(await review({ db: base.db, claude, logger: deps.logger }, user)).toBe(1)
		expect(results(requests[1])[0]?.is_error).toBe(true)
		const rows = await base.db.select().from(alerts).where(eq(alerts.userId, user.id))
		expect(rows.map(r => r.title)).toEqual(['חיוב כפול'])
	})

	test('AI: a goal of a partner who has the manager off stays out of it', async () => {
		const [a, b] = [await person(phone(400)), await person(phone(401), 'דן')]
		await home(a, b)
		await createGoal(base.db, a.id, { name: 'שלי', target: 100_000 })
		await createGoal(base.db, b.id, { name: 'הפתעה לנועה', target: 777_700, shared: true })
		await base.db.update(profiles).set({ aiEnabled: false }).where(eq(profiles.userId, b.id))
		const seen = async () => {
			const { claude, requests } = fake(uses(['list_goals', {}]), says('הנה'))
			await ask({ db: base.db, claude, logger: deps.logger }, a, 'מה היעדים?', true)
			return JSON.stringify(results(requests[1]))
		}
		const off = await seen()
		expect(off).toContain('שלי')
		expect(off).not.toContain('הפתעה')
		expect(off).not.toContain('7777')
		await base.db.update(profiles).set({ aiEnabled: true }).where(eq(profiles.userId, b.id))
		expect(await seen()).toContain('הפתעה')
	})

	describe('one person does not hold the others up', () => {
		const vapid = { publicKey: 'p', privateKey: 'q', subject: 'mailto:a@b.example' }
		const pusher = () => {
			const titles: string[] = []
			const push = createPushSender({
				db: base.db,
				vapid,
				logger: deps.logger,
				transport: async (_device, payload) => titles.push(JSON.parse(payload).title),
			})
			return { titles, push }
		}
		const device = (user: User, endpoint = `https://fcm.googleapis.com/${user.id}`) =>
			base.db.insert(pushDevices).values({ userId: user.id, endpoint, p256dh: 'p', auth: 'a' })
		const tell = (user: User, count: number, over: Partial<typeof alerts.$inferInsert>) =>
			base.db.insert(alerts).values(
				Array.from({ length: count }, (_, i) => ({
					userId: user.id,
					kind: 'missing_recurring' as const,
					key: `${over.title}:${i}`,
					title: 'x',
					body: 'x',
					...over,
				})),
			)
		const noon = new Date(`${today()}T10:00:00Z`)
		const night = new Date(`${today()}T01:00:00Z`)

		test('alerts that are never pushed, or not now, take no place in the round', async () => {
			for (const [now, kind] of [
				[noon, 'missing_recurring'],
				[night, 'comment'],
			] as const) {
				await base.db.delete(alerts)
				const [many, one] = [
					await person(phone(now === noon ? 410 : 411)),
					await person(phone(now === noon ? 412 : 413)),
				]
				await device(many)
				await device(one)
				const createdAt = new Date(now.getTime() - 3_600_000)
				await tell(many, 120, { title: 'low', kind, createdAt })
				await tell(one, 1, { title: 'דחוף', kind: 'connection', level: 'high', createdAt: now })
				const { titles, push } = pusher()
				await pushAlerts({ db: base.db, push, logger: deps.logger }, now)
				expect(titles).toEqual(['דחוף'])
			}
		})

		test('many urgent alerts of one person go ten a round, and the other person’s goes with the first', async () => {
			await base.db.delete(alerts)
			const [many, one] = [await person(phone(414)), await person(phone(415))]
			await device(many)
			await device(one)
			const createdAt = new Date(noon.getTime() - 3_600_000)
			await tell(many, 120, { title: 'הרבה', kind: 'connection', level: 'high', createdAt })
			await tell(one, 1, { title: 'אחד', kind: 'connection', level: 'high', createdAt: noon })
			const { titles, push } = pusher()
			await pushAlerts({ db: base.db, push, logger: deps.logger }, noon)
			expect(titles.filter(t => t === 'אחד').length).toBe(1)
			expect(titles.length).toBe(11)
			await base.db.delete(alerts)
		})

		test('a push address that only looks like a push service is refused, and one already saved is dropped', async () => {
			const { titles, push } = pusher()
			const phoneNumber = phone(416)
			const own = appWith({})
			const app = createApp({
				...deps,
				env,
				push,
				auth: createAuth(env, base.db, deps.logger, deps.secrets, { sms }),
			})
			await send(own, phoneNumber)
			const post = (path: string, body: unknown, cookie = '') =>
				app.handle(
					new Request(`${WEB}/api${path}`, {
						method: 'POST',
						headers: { origin: WEB, cookie, 'content-type': 'application/json' },
						body: JSON.stringify(body),
					}),
				)
			const signed = await post('/auth/phone-number/verify', { phoneNumber, code: '123456' })
			const cookie = signed.headers
				.getSetCookie()
				.map(c => c.split(';')[0])
				.join('; ')
			const add = (endpoint: string) =>
				post('/me/devices', { endpoint, p256dh: 'p', auth: 'a', installed: false }, cookie)
			const inside = "https://169.254.169.254'.push.apple.com/x"
			expect((await add(inside)).status).toBe(422)
			expect(titles).toEqual([])
			expect((await add('https://web.push.apple.com/x')).status).toBe(200)
			expect(titles.length).toBe(1)
			const saved = await person(phone(417))
			await device(saved, inside)
			const rows = await base.db.select().from(pushDevices).where(eq(pushDevices.userId, saved.id))
			expect(await push.send(rows, () => ({ title: 'x', body: 'x', url: '/' }))).toEqual({ sent: 0, retry: false })
			expect(titles.length).toBe(1)
			expect((await base.db.select().from(pushDevices).where(eq(pushDevices.userId, saved.id))).length).toBe(0)
		})

		test('300 requests a minute for one person from all addresses together, and nobody else is refused', async () => {
			let now = 0
			const app = createApp({
				...deps,
				auth: {
					...deps.auth,
					getSession: async headers => ({
						user: { id: headers.get('cookie') ?? '', name: '' },
						session: { id: 's' },
					}),
				},
				limiter: createRateLimiter({ enabled: true, trustedProxies: [], now: () => now }),
			})
			const [a, b] = [await person(phone(418)), await person(phone(419))]
			const get = async (user: User, address: string) =>
				(
					await app.handle(
						new Request(`${WEB}/api/accounts`, { headers: { cookie: user.id, 'x-forwarded-for': address } }),
					)
				).status
			const answers: number[] = []
			for (let i = 0; i < 301; i++) answers.push(await get(a, `203.0.113.${i % 200}`))
			expect(answers.filter(s => s === 200).length).toBe(300)
			expect(answers.at(-1)).toBe(429)
			expect(await get(b, '203.0.113.1')).toBe(200)
			now = 60_000
			expect(await get(a, '203.0.113.1')).toBe(200)
		})

		test('three heavy reads of one person at a time: the rest wait, a failure gives its place back', async () => {
			const turns = createTurns()
			let running = 0
			let most = 0
			const work = async () => {
				most = Math.max(most, ++running)
				await Bun.sleep(2)
				running--
				if (most === 3) throw new Error('failed')
			}
			const all = await Promise.allSettled(Array.from({ length: 12 }, () => turns('a', work)))
			expect([most, running, all.length]).toEqual([3, 0, 12])
			// Someone else does not wait for them.
			let free: () => void = () => {}
			const held = Array.from({ length: 4 }, () => turns('a', () => new Promise<void>(resolve => (free = resolve))))
			expect(await turns('b', async () => 'in')).toBe('in')
			for (let i = 0; i < 4; i++) {
				free()
				await Bun.sleep(1)
			}
			expect(held.length).toBe(4)
		})

		test('the routes that load the whole book take turns', async () => {
			const user = await person(phone(420))
			let asked = 0
			const app = createApp({
				...deps,
				auth: { ...deps.auth, getSession: async () => ({ user: { id: user.id, name: '' }, session: { id: 's' } }) },
				turns: (_id, work) => {
					asked++
					return work()
				},
			})
			const paths = [
				'/overview',
				'/goals',
				'/trends',
				'/household',
				'/recurring',
				'/budgets',
				'/calendar?month=2026-01',
				'/me/backup',
				'/me/export.csv',
			]
			for (const path of paths) expect((await app.handle(new Request(`${WEB}/api${path}`))).status).toBe(200)
			const whatIf = new Request(`${WEB}/api/what-if`, {
				method: 'POST',
				headers: { origin: WEB, 'content-type': 'application/json' },
				body: JSON.stringify({ once: -100 }),
			})
			expect((await app.handle(whatIf)).status).toBe(200)
			const budget = new Request(`${WEB}/api/budgets`, {
				method: 'PUT',
				headers: { origin: WEB, 'content-type': 'application/json' },
				body: JSON.stringify({ category: 'groceries', amount: 100 }),
			})
			expect((await app.handle(budget)).status).toBe(200)
			expect(asked).toBe(paths.length + 2)
		})

		test('one at a time adds up to what a backup may hold, and no more', async () => {
			const user = await person(phone(421))
			const account = await cashAccount(base.db, user.id)
			await base.db.execute(sql`
				insert into transactions (id, user_id, account_id, external_key, booked_on, charged_on, amount, description, merchant_key, category, kind)
				select 'full' || i, ${user.id}, ${account.id}, 'k' || i, ${today()}, ${today()}, -1, 'x', 'x', 'other', 'expense' from generate_series(1, 30000) i`)
			await base.db.execute(sql`
				insert into goals (id, user_id, name, target) select 'full' || i, ${user.id}, 'x', 1 from generate_series(1, 500) i`)
			const full = async (work: Promise<unknown>) =>
				expect(await work.catch(e => e instanceof AppError && e.params)).toEqual({ reason: 'full' })
			await full(addManual(base.db, user.id, { name: 'x', amount: -1 }))
			await full(createGoal(base.db, user.id, { name: 'x', target: 1 }))
			const other = await person(phone(422))
			const { id } = await addRecurring(base.db, other.id, {
				name: 'x',
				amount: -100,
				cadence: 'monthly',
				nextOn: addDays(today(), 3),
			})
			const [row] = await base.db.select().from(recurrings).where(eq(recurrings.id, id))
			if (!row) throw new Error('no row')
			await base.db
				.insert(recurrings)
				.values(Array.from({ length: 499 }, (_, i) => ({ ...row, id: `full${i}`, key: `manual:${i}` })))
			await full(
				addRecurring(base.db, other.id, { name: 'x', amount: -100, cadence: 'monthly', nextOn: addDays(today(), 3) }),
			)
		}, 60_000)
	})

	test('OAuth: a big registration is refused, and unused apps are removed', async () => {
		const app = appWith({})
		const post = (path: string, type: string, body: string) =>
			app.handle(
				new Request(`${WEB}/api/auth/oauth2/${path}`, { method: 'POST', headers: { 'content-type': type }, body }),
			)
		const register = (client_name: string) =>
			post(
				'register',
				'application/json',
				JSON.stringify({ client_name, redirect_uris: ['https://app.example/cb'], token_endpoint_auth_method: 'none' }),
			)
		const big = await register('x'.repeat(300_000))
		expect(big.status).toBe(413)
		expect((await base.db.select().from(oauthClients)).length).toBe(0)
		expect((await post('token', 'application/x-www-form-urlencoded', `code=${'x'.repeat(300_000)}`)).status).toBe(413)
		// A normal token request still reaches the server that checks it.
		expect((await post('token', 'application/x-www-form-urlencoded', 'grant_type=refresh_token')).status).toBeLessThan(
			413,
		)

		for (const name of ['new', 'unused', 'connected']) expect((await register(name)).status).toBeLessThan(300)
		const old = new Date(Date.now() - 2 * DAY)
		for (const name of ['unused', 'connected'])
			await base.db.update(oauthClients).set({ createdAt: old }).where(eq(oauthClients.name, name))
		const user = await person(phone(309))
		const [connected] = await base.db.select().from(oauthClients).where(eq(oauthClients.name, 'connected'))
		await base.db
			.insert(oauthConsents)
			.values({ id: 'c', clientId: connected?.clientId ?? '', userId: user.id, scopes: ['mcp:read'] })
		await pruneOAuth(base.db)
		expect((await base.db.select().from(oauthClients)).map(c => c.name).sort()).toEqual(['connected', 'new'])
	})
})
