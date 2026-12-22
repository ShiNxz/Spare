/** Bank logins: limits, retries, the queue, sealing and logs, on a throwaway database (see app.integration.test.ts). */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import type { ScrapeInput, ScrapeResult } from 'banks'
import { accessLog, alerts, connections, eq, sql, usageCounters, users } from 'db'
import { createTestDatabase, type TestDatabase } from '../../../packages/db/src/test-database'
import { createDeps, type Deps } from './deps'
import { loadEnv } from './env'
import { addAlerts } from './lib/finance'
import { createLogger } from './lib/logger'
import { AAD, createSecrets } from './lib/secrets'
import { nextConnection, resealConnections, resumeCut, runSync, syncNext } from './lib/sync'
import { DAY, record } from './lib/usage'
import { createApp } from './server'

const run = process.env.INTEGRATION === '1' ? describe : describe.skip
const WEB = 'http://localhost:4600'
const OLD_KEY = { kid: 'k1', key: new Uint8Array(32).fill(7) }
const NEW_KEY = { kid: 'k2', key: new Uint8Array(32).fill(8) }
const MINUTE = 60_000

const good: ScrapeResult = { success: true, accounts: [], login: 'accepted' }
const wrong: ScrapeResult = { success: false, errorType: 'INVALID_PASSWORD', login: 'refused', accounts: [] }
const unclear: ScrapeResult = { success: false, errorType: 'GENERIC', login: 'refused', accounts: [] }
const siteDown: ScrapeResult = { success: false, errorType: 'TIMEOUT', login: 'unsent', accounts: [] }

run('banks', () => {
	let base: TestDatabase
	let deps: Deps
	let app: ReturnType<typeof createApp>
	const people: Record<string, { cookie: string; id: string }> = {}

	const call = async (who: string, method: string, path: string, body?: unknown) => {
		const response = await app.handle(
			new Request(`${WEB}/api${path}`, {
				method,
				headers: {
					origin: WEB,
					cookie: people[who]?.cookie ?? '',
					...(body === undefined ? {} : { 'content-type': 'application/json' }),
				},
				...(body === undefined ? {} : { body: JSON.stringify(body) }),
			}),
		)
		const text = await response.text()
		return { status: response.status, data: text ? JSON.parse(text) : null, headers: response.headers }
	}
	const signIn = async (who: string, phoneNumber: string) => {
		await call('', 'POST', '/auth/phone-number/send-otp', { phoneNumber })
		const ok = await call('', 'POST', '/auth/phone-number/verify', { phoneNumber, code: '123456' })
		expect(ok.status).toBe(200)
		const cookie = ok.headers
			.getSetCookie()
			.map(c => c.split(';')[0])
			.join('; ')
		const [user] = await base.db.select().from(users).where(eq(users.phoneNumber, phoneNumber))
		people[who] = { cookie, id: user?.id ?? '' }
	}

	const leumi = (username: string, password = 'pass-1') => ({ company: 'leumi', credentials: { username, password } })
	const oneZero = (phoneNumber: string, email = 'a@b.example') => ({
		company: 'oneZero',
		credentials: { email, password: 'pass-1', phoneNumber },
	})
	const connect = async (who: string, body: { company: string; credentials: Record<string, string> }) => {
		const { status, data } = await call(who, 'POST', '/connections', body)
		expect(status).toBe(200)
		return data.id as string
	}
	const row = async (id: string) => {
		const [found] = await base.db.select().from(connections).where(eq(connections.id, id))
		if (!found) throw new Error('no such connection')
		return found
	}
	const put = (id: string, values: Partial<typeof connections.$inferInsert>) =>
		base.db.update(connections).set(values).where(eq(connections.id, id))
	const typed = async (id: string) =>
		JSON.parse(await deps.secrets.open((await row(id)).sealed, AAD.connection(id))) as Record<string, string>

	/** One sync with this answer from the bank. True when the bank was really contacted. */
	const sync = async (id: string, answer: ScrapeResult | ((input: ScrapeInput) => Promise<ScrapeResult>)) => {
		let reached = false
		await runSync(
			{
				...deps,
				scrape: async input => {
					reached = true
					return typeof answer === 'function' ? answer(input) : answer
				},
			},
			await row(id),
		)
		return reached
	}

	let quiet: { mockRestore(): void }[] = []
	beforeAll(async () => {
		base = await createTestDatabase('banks')
		await base.migrate()
		const env = loadEnv({
			NODE_ENV: 'test',
			DATABASE_URL: base.url,
			WEB_URL: WEB,
			BETTER_AUTH_SECRET: 'x'.repeat(40),
			SEAL_KEYS: `k1:${Buffer.from(OLD_KEY.key).toString('base64')}`,
		})
		deps = createDeps(env, { db: base.db })
		app = createApp(deps)
		await signIn('a', '+972552345641')
		await signIn('b', '+972552345642')
	})
	afterAll(async () => base?.drop())
	beforeEach(async () => {
		quiet = [spyOn(console, 'error').mockImplementation(() => {}), spyOn(console, 'log').mockImplementation(() => {})]
		await base.db.delete(connections)
		await base.db.delete(usageCounters)
		await base.db.delete(alerts)
	})
	afterEach(() => {
		for (const spy of quiet) spy.mockRestore()
	})

	describe('attempts', () => {
		test('new details after each refusal: three logins a day, then the bank is left alone', async () => {
			const id = await connect('a', leumi('victim'))
			const reached: boolean[] = []
			for (let i = 0; i < 5; i++) {
				await call('a', 'PATCH', `/connections/${id}`, { credentials: leumi('victim', `guess-${i}`).credentials })
				reached.push(await sync(id, wrong))
			}
			expect(reached).toEqual([true, true, true, false, false])
			const after = await row(id)
			expect([after.status, after.nextSyncAt]).toEqual(['error', null])
			expect(after.error).toContain('יותר מדי')
		})

		test('removing and adding again, another spelling, another person: the same count', async () => {
			for (const name of ['0123456', '123456', ' 123456 ']) {
				const id = await connect('a', leumi(name))
				expect(await sync(id, wrong)).toBe(true)
				await call('a', 'DELETE', `/connections/${id}`)
			}
			expect(await sync(await connect('b', leumi('123456')), wrong)).toBe(false)
			// Someone else's login at the same bank is not affected.
			expect(await sync(await connect('b', leumi('other')), wrong)).toBe(true)
		})

		test('one person cannot go over many logins of one bank', async () => {
			const reached: boolean[] = []
			for (const name of ['v1', 'v2', 'v3', 'v4']) reached.push(await sync(await connect('a', leumi(name)), wrong))
			expect(reached).toEqual([true, true, true, false])
		})

		test('details that worked are not limited, so nobody can stop their owner', async () => {
			const owner = await connect('b', leumi('owner'))
			expect(await sync(owner, good)).toBe(true)
			const stranger = await connect('a', leumi('owner'))
			for (let i = 0; i < 4; i++) await sync(stranger, wrong)
			for (let i = 0; i < 5; i++) expect(await sync(owner, good)).toBe(true)
			// A site that hung after the details were sent says nothing about them: a stranger's tries still do not count.
			expect(await sync(owner, { ...unclear, errorType: 'TIMEOUT' })).toBe(true)
			expect(await sync(owner, good)).toBe(true)
			for (let i = 0; i < 5; i++) expect(await sync(owner, good)).toBe(true)
			// New details have to prove themselves again.
			await call('b', 'PATCH', `/connections/${owner}`, { credentials: leumi('owner', 'new').credentials })
			expect(await sync(owner, wrong)).toBe(false)
		})

		test('a bank that did not open costs nothing', async () => {
			const id = await connect('a', leumi('patient'))
			for (let i = 0; i < 5; i++) expect(await sync(id, siteDown)).toBe(true)
			expect(await sync(id, wrong)).toBe(true)
		})

		test('three codes a day to one phone, whoever asks and however it is written', async () => {
			const reached: boolean[] = []
			for (const [who, phone] of [
				['a', '+972522345678'],
				['b', '052-2345678'],
				['a', '+972 52 234 5678'],
				['b', '972522345678'],
			] as const)
				reached.push(await sync(await connect(who, oneZero(phone, `${reached.length}@b.example`)), siteDown))
			expect(reached).toEqual([true, true, true, false])
			expect((await call('a', 'POST', '/connections', oneZero('+972522345678 x5'))).status).toBe(422)
		})

		test('the counters do not say whose login they count', async () => {
			await sync(await connect('a', leumi('victim-name')), wrong)
			await sync(await connect('a', oneZero('+972522345678')), unclear)
			const keys = JSON.stringify(await base.db.select().from(usageCounters))
			expect(keys).not.toContain('victim')
			expect(keys).not.toContain('522345678')
		})

		test('a used up day is waited out, and the time it opens is told', async () => {
			const id = await connect('a', leumi('u'))
			const mine = async () => (await call('a', 'GET', '/connections')).data[0]
			for (let i = 0; i < 3; i++) await sync(id, wrong)
			expect((await mine()).dayUsed).toBe(false)
			await sync(id, wrong)
			const opens = (Math.floor(Date.now() / DAY) + 1) * DAY
			expect(await mine()).toMatchObject({ dayUsed: true, waitUntil: new Date(opens).toISOString() })
			// Ten minutes later it is still closed.
			const today = opens - DAY
			await put(id, { startedAt: new Date(today) })
			const refused = await call('a', 'POST', `/connections/${id}/sync`)
			expect([refused.status, refused.data.error.params]).toEqual([
				429,
				{ reason: 'bank_day', retryAt: new Date(opens).toISOString() },
			])
			// From the day after it can be asked for.
			await put(id, { startedAt: new Date(today - 1) })
			expect((await mine()).waitUntil).toBeNull()
			expect((await call('a', 'POST', `/connections/${id}/sync`)).status).toBe(200)
		})

		test('a manual sync waits ten minutes from the last try, also a failed one', async () => {
			const id = await connect('a', leumi('u'))
			await sync(id, siteDown)
			expect((await call('a', 'POST', `/connections/${id}/sync`)).data.error.code).toBe('RATE_LIMITED')
			await put(id, { startedAt: new Date(Date.now() - 11 * MINUTE) })
			expect((await call('a', 'POST', `/connections/${id}/sync`)).status).toBe(200)
		})
	})

	describe('retries', () => {
		test('a refusal the bank did not explain is never retried on its own', async () => {
			for (const answer of [
				unclear,
				{ ...unclear, errorType: 'GENERAL_ERROR' },
				{ ...unclear, errorType: 'TIMEOUT' },
			]) {
				await base.db.delete(usageCounters)
				await base.db.delete(alerts)
				const id = await connect('a', leumi('u'))
				await sync(id, answer)
				const after = await row(id)
				expect([after.status, after.nextSyncAt]).toEqual(['error', null])
				expect(after.error).toContain('פרטי הכניסה')
				expect((await base.db.select().from(alerts)).length).toBe(1)
			}
		})
		test('a failure before the details were sent, or after they were accepted, is retried', async () => {
			for (const login of ['unsent', 'accepted'] as const) {
				const id = await connect('a', leumi('u'))
				await sync(id, { ...unclear, login })
				expect((await row(id)).nextSyncAt).not.toBeNull()
			}
		})
		test('nothing is retried when each try sends a code to a phone', async () => {
			const id = await connect('a', oneZero('+972522345678'))
			await sync(id, siteDown)
			expect((await row(id)).nextSyncAt).toBeNull()
			await sync(id, { ...good, otpLongTermToken: 'token' })
			await sync(id, siteDown)
			expect((await row(id)).nextSyncAt).not.toBeNull()
		})
		test('details that stopped working lose their exemption', async () => {
			for (const answer of [unclear, wrong]) {
				await base.db.delete(usageCounters)
				const id = await connect('a', leumi('u'))
				await sync(id, good)
				const reached: boolean[] = []
				for (let i = 0; i < 5; i++) reached.push(await sync(id, answer))
				// The first one still counted as proven.
				expect(reached).toEqual([true, true, true, true, false])
			}
		})
		test('a success that brought no token is not read again on its own: it would send a code', async () => {
			const id = await connect('a', oneZero('+972522345678'))
			await sync(id, good)
			expect([(await row(id)).status, (await row(id)).nextSyncAt]).toEqual(['ok', null])
			await sync(id, { ...good, otpLongTermToken: 'token' })
			expect((await row(id)).nextSyncAt).not.toBeNull()
		})
		test('a crash of our own follows the same rules', async () => {
			// What the bank answered cannot be saved.
			const crash = async (id: string, answer: ScrapeResult) => {
				const secrets = { ...deps.secrets, seal: () => Promise.reject(new Error('boom')) }
				await runSync({ ...deps, secrets, scrape: async () => answer }, await row(id))
				const after = await row(id)
				return [after.status, after.nextSyncAt !== null]
			}
			expect(await crash(await connect('a', leumi('u')), good)).toEqual(['error', true])
			expect(await crash(await connect('a', oneZero('+972522345678')), good)).toEqual(['error', false])
			const known = await connect('a', leumi('w'))
			await sync(known, good)
			expect(await crash(known, unclear)).toEqual(['error', false])
			await sync(known, good)
			expect(await crash(known, wrong)).toEqual(['bad_credentials', false])
			// And it does not go on for ever.
			const last = await connect('a', leumi('z'))
			await put(last, { failures: 5 })
			await sync(last, () => Promise.reject(new Error('boom')))
			expect((await row(last)).nextSyncAt).toBeNull()
		})
		test('a sync cut by a restart goes back in line, unless that would send another code', async () => {
			const cut = { status: 'syncing' as const, startedAt: new Date(Date.now() - 16 * MINUTE) }
			const plain = await connect('a', leumi('u'))
			const code = await connect('a', oneZero('+972522345678'))
			const saved = await connect('a', oneZero('+972522345679'))
			await sync(saved, { ...good, otpLongTermToken: 'token' })
			const running = await connect('a', leumi('v'))
			for (const id of [plain, code, saved]) await put(id, cut)
			await put(running, { status: 'syncing', startedAt: new Date() })
			await resumeCut(deps)
			const now = async (id: string) => (await row(id)).status
			expect([await now(plain), await now(code), await now(saved), await now(running)]).toEqual([
				'queued',
				'needs_otp',
				'queued',
				'syncing',
			])
			expect((await row(code)).error).not.toBeNull()
			// Whoever closed the page is told, once, and only about the one that waits for them.
			await resumeCut(deps)
			const told = await base.db.select().from(alerts)
			expect(told.map(a => [a.kind, a.key.split(':')[1], a.body])).toEqual([
				['connection', code, (await row(code)).error],
			])
		})
	})

	describe('the alert that a connection stopped', () => {
		const told = async () =>
			(await base.db.select().from(alerts).orderBy(alerts.createdAt)).map(a => [a.body, a.handledAt !== null])
		const wrongCode = (id: string) =>
			sync(id, async input => {
				await put(id, { otpSealed: await deps.secrets.seal('0000', AAD.connection(id)) })
				await input.onOtp()
				return { ...unclear, login: 'unsent' }
			})

		test('a good read closes it at once, and a stop after that is told again', async () => {
			const id = await connect('a', oneZero('+972522345678'))
			await wrongCode(id)
			await wrongCode(id)
			const code = 'הקוד לא התקבל, צריך קוד חדש'
			expect(await told()).toEqual([[code, false]])
			await sync(id, { ...good, otpLongTermToken: 'token' })
			expect(await told()).toEqual([[code, true]])
			await sync(id, wrong)
			const details = 'הבנק לא קיבל את פרטי הכניסה'
			expect(await told()).toEqual([
				[code, true],
				[details, false],
			])
			// The same details stop twice in one day, with a good read between: that is news too.
			await base.db.delete(usageCounters)
			await call('a', 'PATCH', `/connections/${id}`, { credentials: oneZero('+972522345678').credentials })
			await sync(id, { ...good, otpLongTermToken: 'token' })
			await sync(id, wrong)
			expect((await told()).filter(([, handled]) => !handled)).toEqual([[details, false]])
		})

		test('a code that was wrong and a try a restart cut are two alerts', async () => {
			const id = await connect('a', oneZero('+972522345678'))
			await wrongCode(id)
			await put(id, { status: 'needs_otp', error: null, startedAt: new Date(Date.now() - 20 * MINUTE) })
			await resumeCut(deps)
			expect((await told()).length).toBe(2)
		})
	})

	describe('a code nobody typed', () => {
		const waitForCode = async (id: string) => {
			await runSync(
				{
					...deps,
					codeWaitMs: 1,
					// As the real one answers when the code did not come.
					scrape: async input => {
						await input.onOtp().catch(() => undefined)
						return unclear
					},
				},
				await row(id),
			)
			return row(id)
		}
		test('stops there, and starts again with the saved details when asked, at once', async () => {
			const id = await connect('a', oneZero('+972522345678'))
			const stopped = await waitForCode(id)
			expect([stopped.status, stopped.nextSyncAt]).toEqual(['needs_otp', null])
			expect(stopped.error).toContain('קוד')
			// Nobody waits for a code now.
			expect((await call('a', 'POST', `/connections/${id}/otp`, { code: '1234' })).status).toBe(409)
			expect((await call('a', 'GET', '/connections')).data[0].waitUntil).toBeNull()
			expect((await call('b', 'POST', `/connections/${id}/sync`)).status).toBe(404)
			expect((await call('a', 'POST', `/connections/${id}/sync`)).status).toBe(200)
			expect([(await row(id)).status, (await row(id)).error]).toEqual(['queued', null])
			let seen: Record<string, string> = {}
			await sync(id, async input => {
				seen = input.credentials
				return { ...good, otpLongTermToken: 'token' }
			})
			expect(seen).toEqual(oneZero('+972522345678').credentials)
			expect((await row(id)).status).toBe('ok')
		})
		test('a wrong code: a new one can be asked for at once, and it is not a try of the details', async () => {
			const id = await connect('a', oneZero('+972522345678'))
			await sync(id, async input => {
				await put(id, { otpSealed: await deps.secrets.seal('0000', AAD.connection(id)) })
				expect(await input.onOtp()).toBe('0000')
				return { ...unclear, login: 'unsent' }
			})
			const stopped = await row(id)
			expect([stopped.status, stopped.nextSyncAt, stopped.otpSealed]).toEqual(['needs_otp', null, null])
			expect(stopped.error).toContain('הקוד לא התקבל')
			const used = await base.db.select().from(usageCounters)
			const tries = used.filter(u => /^bank:(user|login):/.test(u.key))
			expect(tries.map(u => u.used)).toEqual([0, 0])
			expect((await call('b', 'POST', `/connections/${id}/sync`)).status).toBe(404)
			expect((await call('a', 'POST', `/connections/${id}/sync`)).status).toBe(200)
			expect((await row(id)).status).toBe('queued')
		})
		test('the token of a good code is kept when the details are then refused', async () => {
			const id = await connect('a', oneZero('+972522345678'))
			await sync(id, { ...unclear, otpLongTermToken: 'token' })
			expect([(await row(id)).status, (await typed(id)).otpLongTermToken]).toEqual(['error', 'token'])
		})
		test('while one is waited for, asking again changes nothing', async () => {
			const id = await connect('a', oneZero('+972522345678'))
			await put(id, { status: 'needs_otp' })
			expect((await call('a', 'POST', `/connections/${id}/sync`)).status).toBe(200)
			expect((await row(id)).status).toBe('needs_otp')
		})
		test('is not a try of the details, but the codes to the phone are counted', async () => {
			const id = await connect('a', oneZero('+972522345678'))
			for (let i = 0; i < 3; i++) expect((await waitForCode(id)).status).toBe('needs_otp')
			const over = await waitForCode(id)
			expect([over.status, over.error?.includes('יותר מדי')]).toEqual(['error', true])
			// The same login with another phone was not used up.
			expect(await sync(await connect('b', oneZero('+972522345679')), wrong)).toBe(true)
		})
	})

	test('done is written last, after the automatic payments were looked for', async () => {
		const id = await connect('a', leumi('u'))
		await base.db.delete(accessLog)
		// Copies the status at the moment the read is logged, which is after the search for automatic payments.
		await base.db.execute(sql`create table seen_status as select ''::text as status where false`)
		await base.db.execute(sql`create function note_status() returns trigger language plpgsql as
			$$ begin insert into seen_status select status from connections where user_id = new.user_id; return new; end $$`)
		await base.db.execute(
			sql`create trigger note after insert on access_log for each row execute function note_status()`,
		)
		try {
			await sync(id, good)
			const { rows } = await base.db.execute<{ status: string }>(sql`select status from seen_status`)
			expect(rows).toEqual([{ status: 'syncing' }])
			expect((await row(id)).status).toBe('ok')
		} finally {
			await base.db.execute(sql`drop trigger note on access_log`)
		}
	})

	describe('queue', () => {
		const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE)
		const served = (who: string, minutes: number) =>
			record(base.db, `bank:turn:${people[who]?.id}`, 1, 1, ago(minutes).getTime())
		test('people take turns, however many connections one of them has in line', async () => {
			const mine = await Promise.all(['1', '2', '3'].map(n => connect('a', leumi(n))))
			const first = mine[0] as string
			await put(first, { nextSyncAt: ago(600) })
			await served('a', 1)
			const theirs = await connect('b', leumi('b'))
			await put(theirs, { status: 'ok', nextSyncAt: ago(5) })
			await served('b', 700)
			// `b` is only scheduled and `a` asked for it now, but `a` was served a minute ago.
			expect((await nextConnection(base.db, 'banks'))?.id).toBe(theirs)
			await served('b', 0)
			expect(mine).toContain((await nextConnection(base.db, 'banks'))?.id as string)
		})
		test('removing a connection and adding a new one does not give another first turn', async () => {
			const theirs = await connect('b', leumi('b'))
			await put(theirs, { status: 'ok', nextSyncAt: ago(60) })
			await served('b', 700)
			const turns: string[] = []
			for (let i = 0; i < 6; i++) {
				const id = await connect('a', leumi('victim'))
				await syncNext(
					{
						...deps,
						scrape: async () => {
							turns.push('bank')
							return wrong
						},
					},
					'banks',
				)
				if ((await row(theirs)).startedAt) break
				await call('a', 'DELETE', `/connections/${id}`)
			}
			expect((await row(theirs)).startedAt).not.toBeNull()
			// `a` was new, so one turn came first.
			expect(turns.length).toBe(2)
		})
		test('thirty new connections a day for one person, also when each is removed', async () => {
			for (let i = 0; i < 30; i++) await call('a', 'DELETE', `/connections/${await connect('a', leumi(`u${i}`))}`)
			const over = await call('a', 'POST', '/connections', leumi('u'))
			expect([over.status, over.data.error.code]).toEqual([429, 'RATE_LIMITED'])
			await connect('b', leumi('u'))
		})
		test('for one person, what was asked for goes before what is scheduled', async () => {
			const scheduled = await connect('a', leumi('1'))
			await put(scheduled, { status: 'ok', nextSyncAt: ago(600) })
			const asked = await connect('a', leumi('2'))
			expect((await nextConnection(base.db, 'banks'))?.id).toBe(asked)
		})
		test('nothing that stopped, or is not due', async () => {
			const id = await connect('a', leumi('1'))
			for (const values of [
				{ status: 'bad_credentials' as const, nextSyncAt: null },
				{ status: 'error' as const, nextSyncAt: null },
				{ status: 'ok' as const, nextSyncAt: ago(-5) },
			]) {
				await put(id, values)
				expect(await nextConnection(base.db, 'banks')).toBeUndefined()
			}
		})
		test('a bank that waits for a code never holds the others', async () => {
			const waiting = await connect('a', oneZero('+972522345678'))
			expect(await nextConnection(base.db, 'banks')).toBeUndefined()
			expect((await nextConnection(base.db, 'codes'))?.id).toBe(waiting)
			const plain = await connect('b', leumi('1'))
			expect((await nextConnection(base.db, 'banks'))?.id).toBe(plain)
		})
	})

	describe('details replaced while a sync runs', () => {
		const during = (id: string, result: ScrapeResult) => async () => {
			const { company } = await row(id)
			const body = company === 'oneZero' ? oneZero('+972522345678') : leumi('u')
			const credentials = { ...body.credentials, password: 'NEW' }
			expect((await call('a', 'PATCH', `/connections/${id}`, { credentials })).status).toBe(200)
			return result
		}
		const expectQueued = async (id: string) => {
			const after = await row(id)
			expect([after.status, after.error, after.failures]).toEqual(['queued', null, 0])
			expect((await typed(id)).password).toBe('NEW')
			expect((await base.db.select().from(alerts)).length).toBe(0)
		}
		test('a success does not bring the old ones back', async () => {
			const id = await connect('a', oneZero('+972522345678'))
			await sync(id, during(id, { ...good, otpLongTermToken: 'token' }))
			await expectQueued(id)
		})
		test('a refusal of the old ones does not stop the new ones', async () => {
			const id = await connect('a', leumi('u'))
			await sync(id, during(id, wrong))
			await expectQueued(id)
		})
		test('nor does a crash', async () => {
			const id = await connect('a', leumi('u'))
			await syncNext(
				{
					...deps,
					scrape: async () => {
						await during(id, wrong)()
						throw new Error('boom')
					},
				},
				'banks',
			)
			await expectQueued(id)
		})
		test('with nothing replaced, the token is kept and the crash is written', async () => {
			const id = await connect('a', oneZero('+972522345678'))
			await sync(id, { ...good, otpLongTermToken: 'token' })
			expect((await row(id)).status).toBe('ok')
			let seen: Record<string, string> = {}
			await put(id, { status: 'queued' })
			await syncNext(
				{
					...deps,
					scrape: async input => {
						seen = input.credentials
						throw new Error('boom')
					},
				},
				'codes',
			)
			// Exactly what the bank asks for: our own mark is not sent to the scraper.
			expect(seen).toEqual({ ...oneZero('+972522345678').credentials, otpLongTermToken: 'token' })
			expect((await row(id)).status).toBe('error')
		})
	})

	test('rotated seal keys: saved logins move to the new one, and the old one can go', async () => {
		const ids = [await connect('a', leumi('1')), await connect('b', leumi('2'))]
		const [plain, busy] = ids as [string, string]
		await put(busy, { status: 'syncing' })
		const broken = await connect('a', leumi('3'))
		await put(broken, { sealed: (await row(plain)).sealed })
		const rotated = { ...deps, secrets: createSecrets([NEW_KEY, OLD_KEY]) }
		expect(await resealConnections(rotated)).toEqual({ moved: 1, left: 1, unreadable: 1 })
		await put(busy, { status: 'ok' })
		await base.db.delete(connections).where(eq(connections.id, broken))
		expect(await resealConnections(rotated)).toEqual({ moved: 1, left: 0, unreadable: 0 })
		expect(await resealConnections(rotated)).toEqual({ moved: 0, left: 0, unreadable: 0 })
		const onlyNew = createSecrets([NEW_KEY])
		const opened = await Promise.all(
			ids.map(async id => JSON.parse(await onlyNew.open((await row(id)).sealed, AAD.connection(id))).username),
		)
		expect(opened).toEqual(['1', '2'])
	})

	test('a database error in the log carries no values', async () => {
		const lines: string[] = []
		quiet.push(spyOn(console, 'error').mockImplementation((line: string) => void lines.push(line)))
		const failed = await addAlerts(base.db, 'usr_missing', [
			{ kind: 'connection', key: 'k', level: 'high', url: '/', title: 'SECRET-MERCHANT', body: '1,234' },
		]).catch((error: unknown) => error)
		expect(failed).toBeInstanceOf(Error)
		createLogger({ json: true, service: 'test' }).error('daily failed', { error: failed })
		expect(lines.length).toBe(1)
		expect(lines[0]).not.toContain('SECRET-MERCHANT')
		expect(lines[0]).not.toContain('usr_missing')
		expect(lines[0]).toContain('alerts')
	})
})
