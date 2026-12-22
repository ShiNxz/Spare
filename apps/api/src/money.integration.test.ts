/** Money that must count once and in shekels, alerts, and who may reach what: INTEGRATION=1 bun test (needs bun infra:up). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { addDays, addMonths, dayOfMonth, today } from 'core'
import {
	alerts,
	and,
	bankAccounts,
	eq,
	merchantRules,
	profiles,
	recurrings,
	settlements,
	superChains,
	superPrices,
	superProducts,
	superStores,
	transactions,
	users,
} from 'db'
import { createTestDatabase, type TestDatabase } from '../../../packages/db/src/test-database'
import { createDeps } from './deps'
import { loadEnv } from './env'
import { refreshPerson, saveTransactions } from './lib/finance'
import { silentLogger } from './lib/logger'
import { refreshMarket } from './lib/market'
import { createApp } from './server'

const run = process.env.INTEGRATION === '1' ? describe : describe.skip
const WEB = 'http://localhost:4600'

interface Person {
	id: string
	cookie: string
}

run('money', () => {
	let base: TestDatabase
	let app: ReturnType<typeof createApp>
	/** One stranger for the whole file: never in anyone's home or group. */
	let stranger: Person
	let phones = 0

	const call = async (who: Person | null, method: string, path: string, body?: unknown, token?: string) => {
		const response = await app.handle(
			new Request(`${WEB}/api${path}`, {
				method,
				headers: {
					origin: WEB,
					cookie: who?.cookie ?? '',
					...(token ? { authorization: `Bearer ${token}` } : {}),
					...(body === undefined ? {} : { 'content-type': 'application/json' }),
				},
				...(body === undefined ? {} : { body: JSON.stringify(body) }),
			}),
		)
		const text = await response.text()
		// biome-ignore lint/suspicious/noExplicitAny: a test reads many shapes
		let data: any = text
		try {
			data = JSON.parse(text)
		} catch {}
		return { status: response.status, data, headers: response.headers }
	}
	const get = async (who: Person, path: string) => {
		const res = await call(who, 'GET', path)
		expect([path, res.status]).toEqual([path, 200])
		return res.data
	}
	const ok = async (who: Person, method: string, path: string, body?: unknown) => {
		const res = await call(who, method, path, body)
		expect([method, path, res.status]).toEqual([method, path, 200])
		return res.data
	}
	/** Refused for a stranger and without a session, and nothing changes by asking. */
	const closed = async (method: string, path: string, body?: unknown, status = 404) => {
		expect([method, path, (await call(stranger, method, path, body)).status]).toEqual([method, path, status])
		expect([method, path, (await call(null, method, path, body)).status]).toEqual([method, path, 401])
	}
	const person = async (name: string): Promise<Person> => {
		const phone = `+97255234${String(7000 + phones++)}`
		await call(null, 'POST', '/auth/phone-number/send-otp', { phoneNumber: phone })
		const res = await call(null, 'POST', '/auth/phone-number/verify', { phoneNumber: phone, code: '123456' })
		expect(res.status).toBe(200)
		const cookie = res.headers
			.getSetCookie()
			.map(part => part.split(';')[0])
			.join('; ')
		const [user] = await base.db.select().from(users).where(eq(users.phoneNumber, phone))
		const who = { id: user?.id ?? '', cookie }
		await call(who, 'PATCH', '/me', { name })
		return who
	}
	const cardOf = async (who: Person) => {
		await base.db
			.insert(bankAccounts)
			.values({ userId: who.id, kind: 'card', name: 'כרטיס', externalKey: 'test:card' })
			.onConflictDoNothing()
		const [card] = await base.db
			.select()
			.from(bankAccounts)
			.where(and(eq(bankAccounts.userId, who.id), eq(bankAccounts.externalKey, 'test:card')))
		return card as NonNullable<typeof card>
	}
	/** What a card reports, saved the way a sync saves it. Returns the ids, in order. */
	const reports = async (
		who: Person,
		list: { name: string; amount: number; on?: string; original?: [number, string] }[],
	): Promise<string[]> => {
		const card = await cardOf(who)
		const rows = list.map(({ name, amount, on = today(), original }) => ({
			externalKey: crypto.randomUUID(),
			bookedOn: on,
			chargedOn: on,
			amount,
			description: name,
			source: 'bank' as const,
			originalAmount: original?.[0] ?? null,
			originalCurrency: original?.[1] ?? null,
		}))
		await saveTransactions(base.db, card, rows)
		await refreshPerson(base.db, who.id)
		const saved = await base.db.select().from(transactions).where(eq(transactions.accountId, card.id))
		return rows.map(row => saved.find(s => s.externalKey === row.externalKey)?.id ?? '')
	}
	const type = async (who: Person, name: string, amount: number, more: object = {}): Promise<string> =>
		(await ok(who, 'POST', '/transactions', { name, amount, ...more })).id
	const spent = async (who: Person) => -(await get(who, '/overview')).spent
	const homeOf = async (owner: Person, guest: Person) => {
		await ok(owner, 'POST', '/household', { name: 'הבית' })
		const { url } = await ok(owner, 'POST', '/household/invite')
		await ok(guest, 'POST', `/invites/${url.split('/').pop()}/accept`)
	}

	beforeAll(async () => {
		base = await createTestDatabase('money')
		await base.migrate()
		const env = loadEnv({
			NODE_ENV: 'test',
			DATABASE_URL: base.url,
			WEB_URL: WEB,
			BETTER_AUTH_SECRET: 'x'.repeat(40),
			SEAL_KEYS: `k1:${Buffer.alloc(32, 7).toString('base64')}`,
		})
		app = createApp(createDeps(env, { db: base.db }))
		stranger = await person('זר')
	})
	afterAll(async () => base?.drop())

	describe('an Apple Pay note in another currency', () => {
		const pay = async (who: Person, amount: string, merchant: string) => {
			const { token } = await ok(who, 'POST', '/me/intake')
			expect((await call(null, 'POST', '/intake/apple-pay', { amount, merchant }, token)).status).toBe(200)
		}

		test('counts nowhere until the card says how many shekels it was', async () => {
			const a = await person('נועה')
			await type(a, 'ירקן', -5_000)
			const before = await get(a, '/overview')
			await pay(a, '$12.99', 'Figma')
			const after = await get(a, '/overview')
			for (const key of ['spent', 'left', 'free', 'everyday', 'byCategory']) expect(after[key]).toEqual(before[key])
			const { rows, sums } = await get(a, '/transactions?q=Figma')
			expect(rows[0]).toMatchObject({ amount: 0, original: { amount: -1_299, currency: 'USD' } })
			expect(sums).toMatchObject({ count: 1, out: 0, unpriced: 1 })
			expect((await get(a, '/transactions')).sums.out).toBe(5_000)
			expect((await get(a, '/trends?months=2')).at(-1).spent).toBe(5_000)

			const [charge] = await reports(a, [{ name: 'FIGMA INC', amount: -4_810, original: [-1_299, 'USD'] }])
			expect(await spent(a)).toBe(5_000 + 4_810)
			expect((await get(a, `/transactions/${rows[0].id}`)).matchedTo).toBe(charge)
			expect((await get(a, '/transactions')).sums.unpriced).toBe(0)
		})

		test('a currency without a sign we know is still not shekels, and a card without the original matches by name', async () => {
			const a = await person('יעל')
			await pay(a, 'CHF 20.00', 'Migros Bern')
			await pay(a, 'kr 90', 'Kaffe')
			expect((await get(a, '/transactions?q=Migros')).rows[0].original).toEqual({ amount: -2_000, currency: 'CHF' })
			expect((await get(a, '/transactions?q=Kaffe')).rows[0].amount).toBe(0)
			await pay(a, '42.90 ₪', 'קפה')
			expect(await spent(a)).toBe(4_290)
			await reports(a, [{ name: 'MIGROS BERN 0412', amount: -8_350 }])
			expect((await get(a, '/transactions?q=Migros')).rows.map((r: { source: string }) => r.source)).toEqual(['bank'])
		})

		test('by name alone it never takes a charge that was there before it', async () => {
			const a = await person('זוהר')
			await reports(a, [{ name: 'AMAZON', amount: -9_900, on: addDays(today(), -4) }])
			await pay(a, 'C$20.00', 'Amazon')
			const note = (await get(a, '/transactions')).rows.find((r: { source: string }) => r.source === 'apple_pay')
			expect(note.original).toEqual({ amount: -2_000, currency: 'CAD' })
			const [bank] = await reports(a, [{ name: 'AMAZON', amount: -5_300 }])
			expect((await get(a, `/transactions/${note.id}`)).matchedTo).toBe(bank)
		})

		test('shared with the home only once it has an amount', async () => {
			const [a, b] = [await person('רוני'), await person('גל')]
			await homeOf(a, b)
			await pay(a, '€30', 'Louvre')
			const { rows } = await get(a, '/transactions?q=Louvre')
			await ok(a, 'PATCH', `/transactions/${rows[0].id}`, { shared: true })
			expect((await get(b, '/household')).household.month).toEqual([])
			await reports(a, [{ name: 'LOUVRE PARIS', amount: -11_700, original: [-3_000, '€'] }])
			const { household } = await get(b, '/household')
			expect(household.month.map((r: { amount: number }) => r.amount)).toEqual([-11_700])
		})
	})

	describe('a payment typed in by hand', () => {
		const same = async (who: Person): Promise<{ typed: { id: string }; bank: { id: string } }[]> => get(who, '/same')
		const tx = (who: Person, id: string) => get(who, `/transactions/${id}`)
		const change = (who: Person, id: string, body: object) => ok(who, 'PATCH', `/transactions/${id}`, body)
		const yes = (who: Person, id: string, bank: string) => ok(who, 'POST', `/transactions/${id}/same`, { with: bank })
		/** With `bank`: "no" to that charge. Without it: a "yes" is taken back. */
		const apart = (who: Person, id: string, bank?: string) =>
			ok(who, 'POST', `/transactions/${id}/apart`, bank ? { with: bank } : undefined)
		const reported = async (who: Person, name: string, amount: number, on?: string) =>
			(await reports(who, [{ name, amount, ...(on ? { on } : {}) }]))[0] ?? ''

		test('is only asked about: both count until there is an answer', async () => {
			const a = await person('מיכל')
			const typed = await type(a, 'ועד בית', -25_000, { category: 'home', note: 'דצמבר', on: addDays(today(), -1) })
			const bank = await reported(a, 'ועד בית הרצל 12', -25_000)
			await refreshPerson(base.db, a.id)
			expect(await spent(a)).toBe(50_000)
			expect(await same(a)).toMatchObject([{ typed: { id: typed }, bank: { id: bank, account: 'כרטיס' } }])
			for (const id of [typed, bank])
				expect((await tx(a, id)).same).toMatchObject({ typed: { id: typed }, bank: { id: bank } })
			expect(await tx(a, bank)).toMatchObject({ categoryBy: 'auto', note: null, replaced: [] })

			await closed('POST', `/transactions/${typed}/same`, { with: bank })
			await closed('POST', `/transactions/${typed}/apart`, { with: bank })
			expect((await call(null, 'GET', '/same')).status).toBe(401)
			expect(await same(stranger)).toEqual([])
			// Nor one's own typed payment onto somebody else's charge.
			const other = await type(stranger, 'ועד בית', -25_000)
			expect((await call(stranger, 'POST', `/transactions/${other}/same`, { with: bank })).status).toBe(404)
			await ok(stranger, 'DELETE', `/transactions/${other}`)

			await yes(a, typed, bank)
			expect(await spent(a)).toBe(25_000)
			expect(await same(a)).toEqual([])
			expect(await tx(a, bank)).toMatchObject({
				category: 'home',
				note: 'דצמבר',
				replaced: [{ id: typed, typed: true }],
			})
			// Taken back: the bank's line is as it was, and it is not asked again.
			await apart(a, typed)
			await refreshPerson(base.db, a.id)
			expect(await spent(a)).toBe(50_000)
			expect(await same(a)).toEqual([])
			expect(await tx(a, bank)).toMatchObject({ categoryBy: 'auto', note: null, replaced: [] })
			expect(await tx(a, typed)).toMatchObject({ category: 'home', note: 'דצמבר' })
		})

		test('"no" leaves both, for good', async () => {
			const a = await person('הראל')
			const typed = await type(a, 'קפה גרג', -1_400)
			const bank = await reported(a, 'קפה גרג', -1_400, addDays(today(), -2))
			await apart(a, typed, bank)
			await refreshPerson(base.db, a.id)
			expect(await same(a)).toEqual([])
			expect(await spent(a)).toBe(2_800)
			expect((await tx(a, bank)).same).toBeNull()
		})

		test('"no" is about one charge: the next one is asked about, also when a pending line only changed its id', async () => {
			const a = await person('עמית')
			const yesterday = addDays(today(), -1)
			const old = await reported(a, 'קפה גרג', -2_400, yesterday)
			const typed = await type(a, 'קפה גרג', -2_400)
			await closed('POST', `/transactions/${typed}/apart`, { with: old })
			expect((await call(a, 'POST', `/transactions/${typed}/apart`)).status).toBe(422)
			await apart(a, typed, old)
			expect(await same(a)).toEqual([])
			// The same line under a new id is still the refused one.
			await base.db.delete(transactions).where(eq(transactions.id, old))
			await reported(a, 'קפה גרג', -2_400, yesterday)
			expect(await same(a)).toEqual([])
			const real = await reported(a, 'קפה גרג', -2_400)
			expect(await same(a)).toMatchObject([{ typed: { id: typed }, bank: { id: real } }])
			await yes(a, typed, real)
			expect(await spent(a)).toBe(4_800)
			// Restored, both refusals of a payment that is not attached still stand.
			await apart(a, typed)
			const b = await person('עמית אחר')
			await ok(b, 'POST', '/me/restore', await get(a, '/me/backup'))
			expect(await same(b)).toEqual([])
		})

		test('an Apple Pay note taken back from a wrong charge finds the right one', async () => {
			const a = await person('אלה')
			const { token } = await ok(a, 'POST', '/me/intake')
			await call(null, 'POST', '/intake/apple-pay', { amount: '₪24', merchant: 'קפה גרג' }, token)
			const [note] = (await get(a, '/transactions')).rows
			const wrong = await reported(a, 'קפה גרג', -2_400, addDays(today(), -1))
			expect((await tx(a, note.id)).matchedTo).toBe(wrong)
			await apart(a, note.id)
			expect((await tx(a, note.id)).matchedTo).toBeNull()
			const right = await reported(a, 'קפה גרג', -2_400)
			expect((await tx(a, note.id)).matchedTo).toBe(right)
			expect(await spent(a)).toBe(4_800)
		})

		test('attached, it is neither changed nor deleted: that is done on the charge', async () => {
			const [a, b] = [await person('נגה'), await person('תום')]
			await homeOf(a, b)
			const typed = await type(a, 'רופא', -25_000, { shared: true })
			await ok(b, 'POST', `/transactions/${typed}/comments`, { text: 'מה היה?' })
			const bank = await reported(a, 'רופא', -25_000)
			await yes(a, typed, bank)
			for (const body of [{ shared: false }, { category: 'health' }, { note: 'x' }, { shared: false, always: true }])
				expect((await call(a, 'PATCH', `/transactions/${typed}`, body)).status).toBe(409)
			expect((await call(a, 'DELETE', `/transactions/${typed}`)).status).toBe(409)
			await closed('DELETE', `/transactions/${typed}`)
			expect((await tx(b, bank)).comments.length).toBe(1)
			await change(a, bank, { shared: false })
			expect((await call(b, 'GET', `/transactions/${bank}`)).status).toBe(404)
			await apart(a, typed)
			await ok(a, 'DELETE', `/transactions/${typed}`)
		})

		test('"yes" on a pending line, and the final one is of another amount: asked again, not joined', async () => {
			const a = await person('שקד')
			const typed = await type(a, 'מסעדה', -10_000)
			// Already there before the answer: not the final charge of anything.
			await reported(a, 'מסעדה', -10_900)
			const pending = await reported(a, 'מסעדה', -10_000)
			await yes(a, typed, pending)
			await base.db.delete(transactions).where(eq(transactions.id, pending))
			await refreshPerson(base.db, a.id)
			expect(await same(a)).toEqual([])
			await reported(a, 'מסעדה', -20_000)
			expect(await same(a)).toEqual([])
			const final = await reported(a, 'מסעדה', -11_200)
			expect(await same(a)).toMatchObject([{ typed: { id: typed }, bank: { id: final } }])
			for (const id of [typed, final]) expect((await tx(a, id)).same).toMatchObject({ bank: { id: final } })
			expect(await spent(a)).toBe(10_900 + 20_000 + 10_000 + 11_200)
			await yes(a, typed, final)
			expect(await spent(a)).toBe(10_900 + 20_000 + 11_200)
		})

		test('typed, and from Apple Pay too: still asked about, and each is given back on its own', async () => {
			const a = await person('ליאור')
			const typed = await type(a, 'קפה גרג', -3_000)
			const { token } = await ok(a, 'POST', '/me/intake')
			await call(null, 'POST', '/intake/apple-pay', { amount: '₪30', merchant: 'קפה גרג' }, token)
			const pending = await reported(a, 'קפה גרג', -3_000)
			expect(await same(a)).toMatchObject([{ typed: { id: typed }, bank: { id: pending } }])
			await yes(a, typed, pending)
			expect(await spent(a)).toBe(3_000)
			expect((await tx(a, pending)).replaced.length).toBe(2)
			// Both follow the final line.
			await base.db.delete(transactions).where(eq(transactions.id, pending))
			const bank = await reported(a, 'קפה גרג', -3_000)
			const { replaced } = await tx(a, bank)
			expect(replaced.map((n: { typed: boolean }) => n.typed).toSorted()).toEqual([false, true])
			expect(await spent(a)).toBe(3_000)
			await apart(a, typed)
			expect((await tx(a, bank)).replaced).toMatchObject([{ typed: false }])
			expect(await spent(a)).toBe(6_000)
		})

		test('a split set on the charge after "yes" stays when it is taken back', async () => {
			const [a, b] = [await person('אורי'), await person('נועם')]
			await homeOf(a, b)
			const typed = await type(a, 'רהיטים', -25_000, { shared: true })
			const bank = await reported(a, 'רהיטים', -25_000)
			await yes(a, typed, bank)
			const parts = { [a.id]: 25_000, [b.id]: 0 }
			await change(a, bank, { shared: true, parts })
			await apart(a, typed)
			expect(await tx(a, bank)).toMatchObject({ shared: true, parts })
		})

		test('typed after the charge: nothing is swallowed, and note and sharing are there for the answer', async () => {
			const [a, b] = [await person('נדב'), await person('ליבי')]
			await homeOf(a, b)
			const bank = await reported(a, 'ועד בית', -25_000)
			const saved = await ok(a, 'POST', '/transactions', {
				name: 'ועד בית',
				amount: -25_000,
				note: 'דצמבר',
				shared: true,
			})
			expect(saved.same).toBe(true)
			expect((await get(a, '/transactions')).rows.length).toBe(2)
			await yes(a, saved.id, bank)
			expect(await tx(a, bank)).toMatchObject({ note: 'דצמבר', shared: true })
			// A link the partner has to the typed one opens the bank's line; taken back, the charge is private again.
			expect((await tx(b, saved.id)).id).toBe(bank)
			await apart(a, saved.id)
			expect((await call(b, 'GET', `/transactions/${bank}`)).status).toBe(404)
			expect((await tx(b, saved.id)).id).toBe(saved.id)
		})

		test('what the form fills in by itself is not a choice', async () => {
			const [a, b] = [await person('יובל'), await person('רותם')]
			await homeOf(a, b)
			const card = await cardOf(a)
			await base.db.update(bankAccounts).set({ autoShare: true }).where(eq(bankAccounts.id, card.id))
			const typed = await type(a, 'שופרסל דיל', -41_230)
			expect(await tx(a, typed)).toMatchObject({ category: 'groceries', categoryBy: 'auto', shared: false })
			const bank = await reported(a, 'שופרסל דיל', -41_230)
			await yes(a, typed, bank)
			expect(await tx(a, bank)).toMatchObject({ category: 'groceries', categoryBy: 'auto', shared: true })
			expect((await get(b, '/household')).household.month.map((r: { id: string }) => r.id)).toEqual([bank])
			// A shop known by a category the person gave it is saved with that one, still not as a choice made now.
			const named = await type(a, 'משה', -900, { category: 'home' })
			expect((await tx(a, named)).categoryBy).toBe('user')
			expect(await tx(a, await type(a, 'משה', -800))).toMatchObject({ category: 'home', categoryBy: 'auto' })
		})

		test('a switch left alone is saved the way it was shown: not shared', async () => {
			const [a, b] = [await person('נטע'), await person('יעל')]
			await homeOf(a, b)
			await base.db.insert(merchantRules).values({ userId: a.id, merchantKey: 'ירקן', shared: true })
			const typed = await type(a, 'ירקן', -4_000)
			expect((await call(b, 'GET', `/transactions/${typed}`)).status).toBe(404)
		})

		test('never over a choice made on the bank’s own line', async () => {
			const [a, b] = [await person('אסף'), await person('מור')]
			await homeOf(a, b)
			const bank = await reported(a, 'סינמה סיטי', -8_000)
			await change(a, bank, { category: 'leisure', shared: false, note: 'שלי', kind: 'expense' })
			const typed = await type(a, 'סינמה סיטי', -8_000, { category: 'eating', shared: true, note: 'אחר' })
			await change(a, typed, { kind: 'transfer' })
			await yes(a, typed, bank)
			const kept = { category: 'leisure', shared: false, note: 'שלי', kind: 'expense' }
			expect(await tx(a, bank)).toMatchObject(kept)
			expect((await call(b, 'GET', `/transactions/${typed}`)).status).toBe(404)
			await apart(a, typed)
			expect(await tx(a, bank)).toMatchObject(kept)
		})

		test('kind, the wait for a refund and comments move over, and back', async () => {
			const [a, b] = [await person('עידו'), await person('שי')]
			await homeOf(a, b)
			await type(a, 'ירקן', -20_000)
			const typed = await type(a, 'העברה לחיסכון', -90_000, { shared: true })
			await ok(b, 'POST', `/transactions/${typed}/comments`, { text: 'מה זה?' })
			await change(a, typed, { kind: 'transfer', refundExpected: 5_000 })
			const bank = await reported(a, 'העברה לחיסכון', -90_000)
			expect(await spent(a)).toBe(110_000)
			await yes(a, typed, bank)
			expect(await spent(a)).toBe(20_000)
			const line = await tx(b, bank)
			expect(line).toMatchObject({ kind: 'transfer', refundExpected: 5_000 })
			expect(line.comments.map((c: { text: string }) => c.text)).toEqual(['מה זה?'])
			await change(a, bank, { kind: 'expense' })
			const talk = (await get(b, '/household')).household.comments
			expect(talk).toMatchObject([{ text: 'מה זה?', transactionId: bank }])
			await change(a, bank, { kind: 'transfer' })
			await apart(a, typed)
			expect(await tx(a, bank)).toMatchObject({ kind: 'expense', refundExpected: null, shared: false, comments: [] })
			expect((await tx(b, typed)).comments.length).toBe(1)
			// The one who wrote deletes it from the bank's page too.
			await ok(a, 'POST', `/transactions/${typed}/comments`, { text: 'שלי' })
			await yes(a, typed, bank)
			const mine = (await tx(a, bank)).comments.find((c: { me: boolean }) => c.me)
			await closed('DELETE', `/transactions/${bank}/comments/${mine.id}`)
			await ok(a, 'DELETE', `/transactions/${bank}/comments/${mine.id}`)
		})

		test('what was changed on the bank’s line after the answer stays when it is taken back', async () => {
			const a = await person('קרן')
			const typed = await type(a, 'מתנה', -5_000, { category: 'eating', note: 'א' })
			const bank = await reported(a, 'מתנה', -5_000)
			await yes(a, typed, bank)
			await change(a, bank, { category: 'leisure' })
			await apart(a, typed)
			expect(await tx(a, bank)).toMatchObject({ category: 'leisure', categoryBy: 'user', note: null })
		})

		test('another amount, another place or another week is not asked about', async () => {
			const a = await person('עדי')
			await type(a, 'מאפייה', -3_000)
			await type(a, 'מתנה', -10_000)
			await type(a, 'ספר', -7_000, { on: addDays(today(), -9) })
			await reports(a, [
				{ name: 'מאפייה', amount: -3_100 },
				{ name: 'זארה', amount: -10_000 },
				{ name: 'ספר', amount: -7_000 },
			])
			expect((await get(a, '/transactions')).rows.length).toBe(6)
			expect(await same(a)).toEqual([])
		})

		test('a common price does not hide the very same name', async () => {
			const a = await person('הגר')
			await reports(
				a,
				[...Array.from({ length: 40 }, (_, i) => `קו ${'אבגדהוזחט'[i % 9]}${i}`), 'מאפיית הכפר'].map(name => ({
					name,
					amount: -800,
				})),
			)
			await type(a, 'מאפיית הכפר', -800)
			expect(await same(a)).toMatchObject([{ bank: { name: 'מאפיית הכפר' } }])
		})

		test('one charge stands for one payment, and "yes" outlives a pending line', async () => {
			const a = await person('שיר')
			const first = await type(a, 'קפה גרג', -1_400)
			const bank = await reported(a, 'קפה גרג', -1_400)
			const second = await type(a, 'קפה גרג', -1_400)
			expect((await same(a)).length).toBe(1)
			await yes(a, first, bank)
			expect(await same(a)).toEqual([])
			expect((await call(a, 'POST', `/transactions/${second}/same`, { with: bank })).status).toBe(409)
			expect(await spent(a)).toBe(2_800)
			// The pending line is dropped and the final one comes: the answer was about the payment, not the row.
			await base.db.delete(transactions).where(eq(transactions.id, bank))
			await refreshPerson(base.db, a.id)
			expect(await spent(a)).toBe(2_800)
			const final = await reported(a, 'קפה גרג', -1_400)
			expect(await spent(a)).toBe(2_800)
			expect((await tx(a, first)).matchedTo).toBe(final)
		})

		test('an Apple Pay note moves by itself, with the same care', async () => {
			const [a, b] = [await person('דור'), await person('גיא')]
			await homeOf(a, b)
			const { token } = await ok(a, 'POST', '/me/intake')
			await call(null, 'POST', '/intake/apple-pay', { amount: '₪30', merchant: 'קפה גרג' }, token)
			const [note] = (await get(a, '/transactions')).rows
			await change(a, note.id, { shared: true, note: 'עם הבית', refundExpected: 3_000 })
			await ok(b, 'POST', `/transactions/${note.id}/comments`, { text: 'טעים' })
			const bank = await reported(a, 'קפה גרג', -3_000)
			expect(await same(a)).toEqual([])
			expect(await spent(a)).toBe(3_000)
			expect(await tx(b, bank)).toMatchObject({ shared: true, note: 'עם הבית', refundExpected: 3_000 })
			expect((await tx(b, bank)).comments.length).toBe(1)
			await apart(a, note.id)
			expect(await tx(a, bank)).toMatchObject({ shared: false, note: null, refundExpected: null, comments: [] })
			expect((await call(b, 'GET', `/transactions/${bank}`)).status).toBe(404)
			expect(await spent(a)).toBe(6_000)
		})
	})

	describe('an automatic payment typed in by hand', () => {
		// A day that exists in every month.
		const last = dayOfMonth(today()) > 28 ? addDays(today(), 28 - dayOfMonth(today())) : today()
		const add = { cadence: 'monthly', nextOn: addMonths(last, 1) }
		const series = (who: Person, name: string, amount: number) =>
			reports(
				who,
				[0, 1, 2, 3].map(n => ({ name, amount, on: addMonths(last, -n) })),
			)
		// biome-ignore lint/suspicious/noExplicitAny: a test reads many shapes
		const items = async (who: Person): Promise<any[]> => (await get(who, '/recurring')).items
		const typedOf = async (who: Person, name: string, amount: number, more: object = {}): Promise<string> =>
			(await ok(who, 'POST', '/recurring', { ...add, name, amount, ...more })).id

		test('is asked about, joined on "yes" and given back', async () => {
			const a = await person('תמר')
			const typed = await typedOf(a, 'חוג ציור', -30_000, { category: 'kids' })
			await ok(a, 'PATCH', `/recurring/${typed}`, { setAside: true })
			await series(a, 'חוג ציור רעות 88', -30_000)
			const before = await items(a)
			expect(before.length).toBe(2)
			const bank = before.find(i => i.id !== typed)
			for (const item of before) expect(item.same).toMatchObject({ typed: { id: typed }, bank: { id: bank.id } })
			await closed('POST', `/recurring/${typed}/same`, { with: bank.id })
			await closed('POST', `/recurring/${typed}/apart`)

			await ok(a, 'POST', `/recurring/${typed}/same`, { with: bank.id })
			const [one, ...rest] = await items(a)
			expect(rest).toEqual([])
			expect(one).toMatchObject({
				id: bank.id,
				name: 'חוג ציור',
				category: 'kids',
				setAside: true,
				status: 'confirmed',
				typed: false,
				same: null,
				replaced: { id: typed },
				seen: 4,
				nextOn: addMonths(last, 1),
			})
			expect((await get(a, '/overview')).automaticCount).toBe(1)

			await ok(a, 'POST', `/recurring/${typed}/apart`)
			await refreshPerson(base.db, a.id)
			const after = await items(a)
			expect(after.map(i => i.id).sort()).toEqual([typed, bank.id].sort())
			const line = after.find(i => i.id === bank.id)
			for (const key of ['name', 'category', 'setAside', 'status', 'decided']) expect(line[key]).toEqual(bank[key])
			expect(after.map(i => i.same)).toEqual([null, null])
		})

		test('"no" is about one of them: another series is asked about', async () => {
			const a = await person('רז')
			const typed = await typedOf(a, 'הפניקס ביטוח', -30_000)
			await series(a, 'הפניקס ביטוח דירה', -30_000)
			const { bank } = (await items(a)).find(i => i.same).same
			await closed('POST', `/recurring/${typed}/apart`, { with: bank.id })
			await ok(a, 'POST', `/recurring/${typed}/apart`, { with: bank.id })
			await refreshPerson(base.db, a.id)
			expect((await items(a)).filter(i => i.same)).toEqual([])
			await series(a, 'הפניקס', -29_500)
			const asked = (await items(a)).find(i => i.same)
			expect(asked?.same).toMatchObject({ typed: { id: typed }, bank: { name: 'הפניקס' } })
		})

		test('two at one place stay two, and the closest one is asked about', async () => {
			const a = await person('סמדר')
			await typedOf(a, 'חוג ציור נועה', -30_000)
			await typedOf(a, 'חוג ציור איתי', -30_000)
			await series(a, 'חוג ציור', -30_000)
			expect((await items(a)).length).toBe(3)
			const { typed, bank } = (await items(a)).find(i => i.same).same
			await ok(a, 'POST', `/recurring/${typed.id}/same`, { with: bank.id })
			const left = await items(a)
			expect(left.length).toBe(2)
			expect(left.map(i => i.same)).toEqual([null, null])
			expect((await get(a, '/overview')).automaticCount).toBe(2)

			const b = await person('ברק')
			await typedOf(b, 'הוט', -10_000)
			const mobile = await typedOf(b, 'הוט מובייל', -10_500)
			await series(b, 'הוט מובייל', -10_500)
			const asked = (await items(b)).filter(i => i.same)
			expect(asked.length).toBe(2)
			expect(asked[0].same.typed.id).toBe(mobile)
		})

		test('a name and a category already given to the bank’s item stay', async () => {
			const a = await person('סיון')
			await series(a, 'הולמס פלייס', -21_900)
			const [found] = await items(a)
			await ok(a, 'PATCH', `/recurring/${found.id}`, { name: 'חדר כושר', category: 'health' })
			const typed = await typedOf(a, 'הולמס', -21_900, { category: 'leisure' })
			await ok(a, 'POST', `/recurring/${typed}/same`, { with: found.id })
			await refreshPerson(base.db, a.id)
			expect(await items(a)).toMatchObject([{ id: found.id, name: 'חדר כושר', category: 'health' }])
			expect((await base.db.select().from(recurrings).where(eq(recurrings.userId, a.id))).length).toBe(2)
			await ok(a, 'POST', `/recurring/${typed}/apart`)
			expect((await items(a)).find(i => i.id === found.id)).toMatchObject({ name: 'חדר כושר', category: 'health' })
		})

		test('hidden, it is not shown to the home either', async () => {
			const [a, b] = [await person('אופיר'), await person('ענבר')]
			await homeOf(a, b)
			const typed = await typedOf(a, 'גן ילדים דובדבן', -90_000)
			await ok(a, 'PATCH', `/recurring/${typed}`, { shared: true })
			await series(a, 'גן ילדים', -90_000)
			const bank = (await items(a)).find(i => i.id !== typed)
			const seen = async () => (await get(b, '/household')).household.bills.map((r: { id: string }) => r.id)
			await ok(a, 'PATCH', `/recurring/${bank.id}`, { shared: false })
			await ok(a, 'PATCH', `/recurring/${typed}`, { shared: true })
			await ok(a, 'POST', `/recurring/${typed}/same`, { with: bank.id })
			expect(await seen()).toEqual([])
		})
	})

	test('a backup brings answers back, and not what was hidden', async () => {
		const a = await person('אביב')
		const add = { cadence: 'monthly', nextOn: addDays(today(), 9), amount: -30_000 }
		const typed = await ok(a, 'POST', '/recurring', { ...add, name: 'חוג ציור', category: 'kids' })
		await base.db
			.update(recurrings)
			.set({ refused: ['out:חוג'] })
			.where(eq(recurrings.id, typed.id))
		const hidden = await ok(a, 'POST', '/recurring', { ...add, name: 'חוג ישן' })
		await base.db.update(recurrings).set({ matchedId: typed.id }).where(eq(recurrings.id, hidden.id))
		const backup = await get(a, '/me/backup')
		const b = await person('אביב אחר')
		await ok(b, 'POST', '/me/restore', backup)
		const rows = await base.db.select().from(recurrings).where(eq(recurrings.userId, b.id))
		expect(rows).toMatchObject([
			{ name: 'חוג ציור', refused: ['out:חוג'], chosen: ['name', 'category'], matchedId: null },
		])
	})

	describe('alerts', () => {
		interface Told {
			id: string
			kind: string
			read: boolean
			handled: boolean
			transactionId: string | null
		}
		const twice = async (who: Person): Promise<Told[]> =>
			(await get(who, '/alerts')).filter((a: Told) => a.kind === 'duplicate')

		test('the demo’s pair of equal charges is told once, whatever order the rows come in', async () => {
			const a = await person('הדס')
			await ok(a, 'POST', '/me/demo')
			const pair = await base.db
				.select()
				.from(transactions)
				.where(and(eq(transactions.userId, a.id), eq(transactions.description, 'דקטלון')))
			expect(pair.length).toBe(2)
			for (const first of pair) {
				await base.db
					.update(transactions)
					.set({ createdAt: new Date(0) })
					.where(eq(transactions.userId, a.id))
				await base.db.update(transactions).set({ createdAt: new Date() }).where(eq(transactions.id, first.id))
				await refreshPerson(base.db, a.id)
			}
			expect((await twice(a)).length).toBe(1)
		})

		test('reading all leaves what waits for an answer, and only the owner answers', async () => {
			const a = await person('ליאור')
			await reports(a, [
				{ name: 'חנות נעליים', amount: -30_000 },
				{ name: 'חנות נעליים', amount: -30_000 },
			])
			const [alert] = await twice(a)
			const id = alert?.id ?? ''
			await closed('POST', `/alerts/${id}/read`)
			await closed('POST', `/alerts/${id}/handled`)
			await ok(stranger, 'POST', '/alerts/read')
			expect(await twice(a)).toMatchObject([{ read: false, handled: false }])
			await ok(a, 'POST', '/alerts/read')
			expect(await twice(a)).toMatchObject([{ read: true, handled: false }])
			expect((await get(a, '/me')).unread).toBe(0)
			await ok(a, 'POST', `/alerts/${id}/handled`)
			expect(await twice(a)).toMatchObject([{ read: true, handled: true }])
		})

		test('money that came closes the alert about it', async () => {
			const a = await person('אילן')
			const due = addDays(today(), -8)
			const [bank] = await base.db
				.insert(bankAccounts)
				.values({ userId: a.id, kind: 'bank', name: 'בנק', externalKey: 'test:bank' })
				.returning()
			const pays = async (on: string, amount: number, name = 'משכורת') => {
				await saveTransactions(base.db, bank as NonNullable<typeof bank>, [
					{ externalKey: crypto.randomUUID(), bookedOn: on, chargedOn: on, amount, description: name, source: 'bank' },
				])
				await refreshPerson(base.db, a.id)
			}
			for (const n of [5, 4, 3, 2, 1]) await pays(addMonths(due, -n), 1_000_000)
			const told = async (kind: string) => (await get(a, '/alerts')).filter((x: Told) => x.kind === kind)
			await ok(a, 'POST', '/alerts/read')
			expect(await told('income_missing')).toMatchObject([{ handled: false }])
			await pays(today(), 1_000_000)
			expect(await told('income_missing')).toMatchObject([{ handled: true, dueOn: due }])

			const [shop] = await reports(a, [{ name: 'זארה', amount: -20_000, on: addDays(today(), -20) }])
			await base.db
				.update(transactions)
				.set({ refundExpected: 20_000, refundSince: addDays(today(), -15) })
				.where(eq(transactions.id, shop ?? ''))
			await refreshPerson(base.db, a.id)
			expect(await told('refund_missing')).toMatchObject([{ handled: false }])
			await reports(a, [{ name: 'זארה', amount: 20_000 }])
			expect(await told('refund_missing')).toMatchObject([{ handled: true }])
		})

		test('reading one', async () => {
			const a = await person('עומר')
			await base.db.insert(alerts).values({ userId: a.id, kind: 'weekly', key: 'w', title: 'x', body: 'y' })
			const [one] = await get(a, '/alerts')
			await ok(a, 'POST', `/alerts/${one.id}/read`)
			expect((await get(a, '/alerts'))[0]).toMatchObject({ read: true, handled: false })
		})

		test('someone joining the home has a kind of its own', async () => {
			const [a, b] = [await person('אורי'), await person('נטע')]
			await homeOf(a, b)
			expect((await get(a, '/alerts'))[0]).toMatchObject({ kind: 'household', url: '/house' })
		})
	})

	describe('only one’s own', () => {
		test('comments: each person deletes their own', async () => {
			const [a, b] = [await person('אלון'), await person('דנה')]
			await homeOf(a, b)
			const tx = await type(a, 'סופר', -20_000, { shared: true })
			await ok(b, 'POST', `/transactions/${tx}/comments`, { text: 'מה זה?' })
			const [comment] = (await get(a, `/transactions/${tx}`)).comments
			const path = `/transactions/${tx}/comments/${comment.id}`
			await closed('DELETE', path)
			expect((await call(a, 'DELETE', path)).status).toBe(404)
			const other = await type(a, 'סופר', -21_000, { shared: true })
			expect((await call(b, 'DELETE', `/transactions/${other}/comments/${comment.id}`)).status).toBe(404)
			const told = async () => JSON.stringify(await get(a, '/alerts')).includes('מה זה?')
			expect(await told()).toBe(true)
			await ok(b, 'DELETE', path)
			expect((await get(a, `/transactions/${tx}`)).comments).toEqual([])
			// Nor are its words left in the alert.
			expect(await told()).toBe(false)
		})

		test('recurring: changed and deleted by its owner, and only what was typed is deleted', async () => {
			const [a, b] = [await person('איתי'), await person('מאיה')]
			await homeOf(a, b)
			const add = { name: 'שיעור נגינה', amount: -40_000, cadence: 'monthly', category: 'kids' }
			const { id } = await ok(a, 'POST', '/recurring', { ...add, nextOn: addDays(today(), 3) })
			const path = `/recurring/${id}`
			const change = { amount: 45_000, name: 'פסנתר', shared: true }
			await closed('PATCH', path, change)
			await closed('DELETE', path)
			await ok(a, 'PATCH', path, change)
			expect((await get(a, '/recurring')).items[0]).toMatchObject({ amount: -45_000, name: 'פסנתר', shared: true })
			// Shared with the home is seen there, not changed there.
			expect((await call(b, 'PATCH', path, change)).status).toBe(404)
			expect((await call(b, 'DELETE', path)).status).toBe(404)
			await ok(a, 'DELETE', path)
			expect((await get(a, '/recurring')).items).toEqual([])

			await reports(
				a,
				[1, 2, 3, 4].map(n => ({ name: 'NETFLIX.COM', amount: -5_490, on: addMonths(today(), -n, 10) })),
			)
			const [found] = (await get(a, '/recurring')).items
			expect((await call(a, 'DELETE', `/recurring/${found.id}`)).status).toBe(404)
		})

		test('goals: shared ones show who put in what, and are changed by whoever made them', async () => {
			const [a, b] = [await person('אביב'), await person('שקד')]
			const alone = { name: 'טיול', target: 100_000 }
			expect((await call(a, 'POST', '/goals', { ...alone, shared: true })).status).toBe(422)
			await homeOf(a, b)
			const { id } = await ok(a, 'POST', '/goals', { ...alone, shared: true })
			const { id: own } = await ok(a, 'POST', '/goals', alone)
			await ok(a, 'POST', `/goals/${id}/deposits`, { amount: 1_000 })
			await ok(b, 'POST', `/goals/${id}/deposits`, { amount: 3_000 })
			const { goals } = await get(b, '/goals')
			expect(goals.map((g: { id: string }) => g.id)).toEqual([id])
			expect(goals[0]).toMatchObject({ saved: 4_000, mine: false })
			expect(goals[0].people).toEqual([
				{ id: b.id, name: 'שקד', amount: 3_000, me: true },
				{ id: a.id, name: 'אביב', amount: 1_000, me: false },
			])
			expect((await get(stranger, '/goals')).goals).toEqual([])
			for (const goal of [id, own]) {
				await closed('GET', `/goals/${goal}/deposits`)
				await closed('PATCH', `/goals/${goal}`, { name: 'שלי' })
				await closed('DELETE', `/goals/${goal}`)
			}
			expect((await call(b, 'GET', `/goals/${own}/deposits`)).status).toBe(404)
			expect((await call(b, 'PATCH', `/goals/${id}`, { shared: false })).status).toBe(404)
			expect((await call(b, 'DELETE', `/goals/${id}`)).status).toBe(404)
			await ok(a, 'PATCH', `/goals/${id}`, { shared: false })
			expect((await get(b, '/goals')).goals).toEqual([])
			expect((await call(b, 'GET', `/goals/${id}/deposits`)).status).toBe(404)
		})

		test('groups: expenses, names, settlements and leaving', async () => {
			const [a, b] = [await person('יונתן'), await person('הילה')]
			const { id } = await ok(a, 'POST', '/groups', { name: 'אילת', people: ['הילה', 'רן'] })
			const path = `/groups/${id}`
			const read = async () => get(a, path)
			const member = async (name: string) => (await read()).members.find((m: { name: string }) => m.name === name).id
			const [me, hila, ran] = [await member('יונתן'), await member('הילה'), await member('רן')]
			const { url } = await ok(a, 'POST', `${path}/members/${hila}/invite`)
			await ok(b, 'POST', `/invites/${url.split('/').pop()}/accept`)

			const meal = { name: 'ארוחה', amount: 20_000, payerId: me, who: [me, hila] }
			await ok(a, 'POST', `${path}/expenses`, meal)
			const [expense] = (await read()).expenses
			const at = `${path}/expenses/${expense.id}`
			await closed('PUT', at, { ...meal, amount: 1 })
			await closed('DELETE', at)
			await closed('PATCH', path, { name: 'x' })
			await closed('PATCH', `${path}/members/${ran}`, { name: 'x' })
			await closed('DELETE', `${path}/members/${ran}`)
			await closed('POST', `${path}/leave`)
			await closed('DELETE', path)

			// An expense of one group is not reached through another group of the same person.
			const { id: second } = await ok(b, 'POST', '/groups', { name: 'אחרת', people: ['x'] })
			const [mine] = (await get(b, `/groups/${second}`)).members
			const moved = { ...meal, payerId: mine.id, who: [mine.id] }
			expect((await call(b, 'PUT', `/groups/${second}/expenses/${expense.id}`, moved)).status).toBe(404)
			expect((await call(b, 'DELETE', `/groups/${second}/expenses/${expense.id}`)).status).toBe(404)
			expect((await call(b, 'PATCH', `/groups/${second}/members/${ran}`, { name: 'x' })).status).toBe(404)
			expect((await call(b, 'DELETE', `/groups/${second}/members/${ran}`)).status).toBe(404)
			expect((await read()).expenses.length).toBe(1)

			expect((await call(b, 'PUT', at, { ...meal, who: [mine.id] })).status).toBe(422)
			await ok(b, 'PUT', at, { ...meal, amount: 30_000 })
			expect((await read()).transfers).toEqual([{ from: hila, to: me, amount: 15_000 }])
			await ok(b, 'PATCH', path, { name: 'אילת בחורף' })
			await ok(b, 'PATCH', `${path}/members/${ran}`, { name: 'רני' })
			expect((await call(a, 'DELETE', `${path}/members/${hila}`)).status).toBe(409)
			await ok(a, 'DELETE', `${path}/members/${ran}`)
			expect(await read()).toMatchObject({ name: 'אילת בחורף', members: { length: 2 } })

			await ok(b, 'POST', `${path}/settle`, { fromId: hila, toId: me, amount: 15_000 })
			const [paid] = (await read()).settlements
			await closed('DELETE', `${path}/settlements/${paid.id}`)
			expect((await call(b, 'DELETE', `/groups/${second}/settlements/${paid.id}`)).status).toBe(404)
			await ok(b, 'DELETE', `${path}/settlements/${paid.id}`)
			expect((await read()).settlements).toEqual([])

			expect((await call(a, 'POST', `${path}/leave`)).status).toBe(409)
			expect((await call(b, 'DELETE', path)).status).toBe(404)
			await ok(b, 'POST', `${path}/leave`)
			expect((await call(b, 'GET', path)).status).toBe(404)
			expect((await read()).transfers.length).toBe(1)
			await ok(a, 'DELETE', `${path}/expenses/${expense.id}`)
			expect((await read()).expenses).toEqual([])
			await ok(a, 'DELETE', path)
			expect((await call(a, 'GET', path)).status).toBe(404)
		})

		test('home: a rule is for one’s own purchases, a payment between members is deleted by members', async () => {
			const [a, b] = [await person('נדב'), await person('ענבר')]
			const tx = await type(a, 'רמי לוי', -10_000)
			const { merchantKey } = await get(a, `/transactions/${tx}`)
			const rule = { merchantKey, shared: true }
			expect((await call(a, 'PUT', '/household/rules', rule)).status).toBe(404)
			await homeOf(a, b)
			await closed('PUT', '/household/rules', rule)
			// The partner has nothing from that shop, so there is nothing to rule on, and nothing leaks.
			expect((await call(b, 'PUT', '/household/rules', rule)).status).toBe(404)
			expect((await get(b, '/household')).household.month).toEqual([])
			await ok(a, 'PUT', '/household/rules', rule)
			expect((await get(b, '/household')).household.month.length).toBe(1)
			expect((await get(a, '/household')).household.rules).toMatchObject([{ merchantKey, shared: true }])
			expect((await get(b, '/household')).household.rules).toEqual([])
			await ok(a, 'PUT', '/household/rules', { merchantKey, shared: false })
			expect((await get(b, '/household')).household.month).toEqual([])

			await ok(b, 'POST', '/household/settle', { fromId: b.id, toId: a.id, amount: 5_000 })
			const [paid] = await base.db.select().from(settlements).where(eq(settlements.fromId, b.id))
			const path = `/household/settlements/${paid?.id}`
			await closed('DELETE', path)
			const [c, d] = [await person('בר'), await person('טל')]
			await homeOf(c, d)
			expect((await call(c, 'DELETE', path)).status).toBe(404)
			await ok(a, 'DELETE', path)
			expect((await get(b, '/household')).household.settlements).toEqual([])
		})

		test('trends: income by payer and kind, and the biggest places, of one person', async () => {
			const a = await person('ניר')
			await type(a, 'משכורת', 900_000, { incomeKind: 'salary' })
			await type(a, 'לקוח', 200_000, { incomeKind: 'self_employed' })
			await type(a, 'זארה', -30_000)
			const months = await get(a, '/trends?months=3')
			expect(months.length).toBe(3)
			expect(months.at(-1)).toMatchObject({
				income: 1_100_000,
				salary: 900_000,
				selfEmployed: 200_000,
				allowance: 0,
				spent: 30_000,
				firstOn: today(),
				payers: [
					{ name: 'משכורת', kind: 'salary', amount: 900_000 },
					{ name: 'לקוח', kind: 'self_employed', amount: 200_000 },
				],
				merchants: [{ name: 'זארה', amount: 30_000, count: 1, category: 'shopping' }],
			})
			expect(months[0]).toMatchObject({ income: 0, spent: 0, firstOn: null, payers: [], merchants: [] })
			const others = await get(stranger, '/trends?months=3')
			expect(others.every((m: { income: number; spent: number }) => !m.income && !m.spent)).toBe(true)
			expect((await call(null, 'GET', '/trends')).status).toBe(401)
			expect((await call(a, 'GET', '/trends?months=99')).status).toBe(422)
		})

		test('branches: from the portal, or the archive when it has none; moved and closed ones follow', async () => {
			const a = await person('נגב')
			// Far from every branch, so no prices and no addresses are looked up.
			await base.db.update(profiles).set({ homeLat: 30.61, homeLon: 34.8 }).where(eq(profiles.userId, a.id))
			const rami = '7290058140886'
			const branch = (id: string, name: string, address: string, city: string) =>
				`<Store><StoreID>${id}</StoreID><StoreName>${name}</StoreName><Address>${address}</Address><City>${city}</City></Store>`
			let published: string | null = null
			let portalAsked = 0
			const asked = new Map<string, number>()
			const pass = () =>
				refreshMarket(
					{ db: base.db, logger: silentLogger },
					{
						portals: chain => ({
							stores: async () => {
								if (chain.id !== rami) throw new Error('down')
								portalAsked++
								return published && `<SubChain><SubChainID>001</SubChainID>${published}</SubChain>`
							},
							prices: async () => null,
						}),
						archive: async chain =>
							chain.id === rami
								? ['001', '002', '003'].map(id => ({ code: `001-${id}`, name: id, address: 'האומן 15', city: '3000' }))
								: [],
					},
					asked,
				)
			const stores = async () =>
				(await base.db.select().from(superStores).where(eq(superStores.chainId, rami))).sort((x, y) =>
					x.code.localeCompare(y.code),
				)
			const nextDay = async () => {
				asked.clear()
				await base.db
					.update(superChains)
					.set({ storesAt: new Date(0) })
					.where(eq(superChains.id, rami))
			}
			await pass()
			expect((await stores()).map(s => [s.code, s.city])).toEqual([
				['001-001', 'ירושלים'],
				['001-002', 'ירושלים'],
				['001-003', 'ירושלים'],
			])
			// One chain is down everywhere: it is not asked again a minute later.
			const chains = asked.size
			await pass()
			expect([portalAsked, asked.size]).toEqual([1, chains])
			// 001 was found by its street and stays there, 002 moved to another city, 003 closed.
			await base.db
				.update(superStores)
				.set({ lat: 31.75, lon: 35.21, precision: 'street' })
				.where(eq(superStores.id, `${rami}-001-001`))
			published = branch('1', 'תלפיות', 'האומן 15', '3000') + branch('2', 'חדש', 'העמל 20', '6200')
			await nextDay()
			await pass()
			const after = await stores()
			expect(after.length).toBe(2)
			expect(after[0]).toMatchObject({ name: 'תלפיות', lat: 31.75, precision: 'street' })
			expect(after[1]).toMatchObject({ name: 'חדש', city: 'בת ים', precision: 'city' })
			// The archive's older list adds what is missing and leaves the rest as the chain said.
			published = null
			await nextDay()
			await pass()
			expect((await stores()).map(s => s.name)).toEqual(['תלפיות', 'חדש', '003'])
			await base.db.delete(superChains)
			await base.db.update(profiles).set({ homeLat: null, homeLon: null }).where(eq(profiles.userId, a.id))
		})

		test('shopping: compares the asker’s own list, and the place sent is not kept', async () => {
			const a = await person('רותם')
			const at = { lat: 32.07, lon: 34.81 }
			const barcode = '7290000000001'
			await base.db.insert(superChains).values({ id: 'test', name: 'רשת' })
			await base.db.insert(superStores).values({
				id: 'test-1',
				chainId: 'test',
				code: '1',
				name: 'סניף',
				city: 'גבעתיים',
				...at,
				precision: 'street',
				pricesAt: new Date(),
			})
			await base.db.insert(superProducts).values({ barcode, name: 'חלב' })
			await base.db.insert(superPrices).values({ storeId: 'test-1', barcode, price: 710 })
			const { id } = await ok(a, 'POST', '/shopping/list', { name: 'חלב', barcode, qty: 2 })
			const { id: without } = await ok(a, 'POST', '/shopping/list', { name: 'משהו', barcode: null })
			expect((await ok(a, 'POST', '/shopping/compare', {})).home).toBeNull()
			const found = await ok(a, 'POST', '/shopping/compare', { at })
			expect(found.lines).toContainEqual({ id, name: 'חלב', qty: 2, barcode, priced: true })
			expect(found.lines).toContainEqual({ id: without, name: 'משהו', qty: 1, barcode: null, priced: false })
			expect(found.quotes[0]).toMatchObject({ prices: { [id]: 710 }, chain: 'רשת', city: 'גבעתיים', exact: true })
			const [profile] = await base.db.select().from(profiles).where(eq(profiles.userId, a.id))
			expect(profile?.homeLat).toBeNull()
			expect((await ok(stranger, 'POST', '/shopping/compare', { at })).items).toBe(0)
			expect((await call(null, 'POST', '/shopping/compare', { at })).status).toBe(401)
		})
	})
})
