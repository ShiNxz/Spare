/** What people of a home see of each other, and backups that must not hurt anyone: INTEGRATION=1 bun test (needs bun infra:up). */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { addDays, addMonths, today } from 'core'
import {
	alerts,
	and,
	bankAccounts,
	budgets,
	connections,
	eq,
	householdMembers,
	invites,
	listItems,
	merchantRules,
	recurrings,
	settlements,
	sql,
	transactions,
	users,
} from 'db'
import { createTestDatabase, type TestDatabase } from '../../../packages/db/src/test-database'
import { createDeps } from './deps'
import { loadEnv } from './env'
import { refreshPerson } from './lib/finance'
import { deletePerson } from './lib/people'
import { saveScrape } from './lib/sync'
import { createApp } from './server'

const run = process.env.INTEGRATION === '1' ? describe : describe.skip
const WEB = 'http://localhost:4600'

interface Person {
	id: string
	cookie: string
}

run('people', () => {
	let base: TestDatabase
	let app: ReturnType<typeof createApp>
	let a: Person
	let b: Person
	let c: Person
	let d: Person

	const call = async (who: Person | null, method: string, path: string, body?: unknown) => {
		const response = await app.handle(
			new Request(`${WEB}/api${path}`, {
				method,
				headers: {
					origin: WEB,
					cookie: who?.cookie ?? '',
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
	const signIn = async (phone: string, name: string): Promise<Person> => {
		await call(null, 'POST', '/auth/phone-number/send-otp', { phoneNumber: phone })
		const ok = await call(null, 'POST', '/auth/phone-number/verify', { phoneNumber: phone, code: '123456' })
		expect(ok.status).toBe(200)
		const cookie = ok.headers
			.getSetCookie()
			.map(part => part.split(';')[0])
			.join('; ')
		const [user] = await base.db.select().from(users).where(eq(users.phoneNumber, phone))
		const person = { id: user?.id ?? '', cookie }
		await call(person, 'PATCH', '/me', { name })
		return person
	}
	const inviteFrom = async (who: Person): Promise<string> =>
		(await call(who, 'POST', '/household/invite')).data.url.split('/').pop()
	const join = async (from: Person, who: Person) =>
		expect((await call(who, 'POST', `/invites/${await inviteFrom(from)}/accept`)).status).toBe(200)
	const buy = async (who: Person, amount: number, on = today(), shared = true): Promise<string> =>
		(await call(who, 'POST', '/transactions', { name: 'חנות', amount: -amount, on, shared })).data.id
	const home = async (who: Person) => (await call(who, 'GET', '/household')).data.household
	const netOf = async (viewer: Person, who: Person) =>
		(await home(viewer)).members.find((m: { id: string }) => m.id === who.id).net

	beforeAll(async () => {
		base = await createTestDatabase('people')
		await base.migrate()
		const env = loadEnv({
			NODE_ENV: 'test',
			DATABASE_URL: base.url,
			WEB_URL: WEB,
			BETTER_AUTH_SECRET: 'x'.repeat(40),
			SEAL_KEYS: `k1:${Buffer.alloc(32, 7).toString('base64')}`,
		})
		app = createApp(createDeps(env, { db: base.db }))
		a = await signIn('+972552345641', 'נועה')
		b = await signIn('+972552345642', 'דן')
		c = await signIn('+972552345643', 'רון')
		d = await signIn('+972552345644', 'מאיה')
	})
	afterEach(async () => {
		for (const who of [a, b, c, d]) await call(who, 'POST', '/household/leave')
		await base.db.delete(bankAccounts)
		await base.db.delete(alerts)
	})
	afterAll(async () => base?.drop())

	test('an invitation from someone who left the home opens nothing', async () => {
		await call(a, 'POST', '/household', { name: 'הבית' })
		await join(a, b)
		const token = await inviteFrom(b)
		const [kept] = await base.db.select().from(invites).where(eq(invites.createdBy, b.id)).orderBy(invites.createdAt)
		await call(b, 'POST', '/household/leave')
		expect((await call(null, 'GET', `/invites/${token}`)).status).toBe(404)
		expect((await call(c, 'POST', `/invites/${token}/accept`)).status).toBe(404)
		expect((await home(a)).invite).toBeNull()
		// Even with the invitation still in the database.
		if (kept) await base.db.insert(invites).values(kept)
		expect((await call(c, 'POST', `/invites/${token}/accept`)).status).toBe(404)
		expect((await home(a)).members.length).toBe(1)
	})

	test('an invitation from someone who left a group opens nothing', async () => {
		const { data: made } = await call(a, 'POST', '/groups', { name: 'טיול', people: ['דן', 'רון'] })
		const { members } = (await call(a, 'GET', `/groups/${made.id}`)).data
		const placeOf = (name: string) => members.find((m: { name: string }) => m.name === name).id
		const open = async (who: Person, name: string) =>
			(await call(who, 'POST', `/groups/${made.id}/members/${placeOf(name)}/invite`)).data.url.split('/').pop()
		expect((await call(b, 'POST', `/invites/${await open(a, 'דן')}/accept`)).status).toBe(200)
		const token = await open(b, 'רון')
		await call(b, 'POST', `/groups/${made.id}/leave`)
		expect((await call(c, 'POST', `/invites/${token}/accept`)).status).toBe(404)
		expect((await call(c, 'GET', `/groups/${made.id}`)).status).toBe(404)
		expect((await call(c, 'POST', `/invites/${await open(a, 'רון')}/accept`)).status).toBe(200)
	})

	test('the people of a home hear that someone joined, and its owner can remove them', async () => {
		await call(a, 'POST', '/household', { name: 'הבית' })
		await join(a, b)
		const told = await base.db.select().from(alerts).where(eq(alerts.userId, a.id))
		expect(told.map(t => [t.title, t.url, t.level])).toEqual([['הצטרפות לבית: דן', '/house', 'high']])
		expect((await base.db.select().from(alerts).where(eq(alerts.userId, b.id))).length).toBe(0)
		const tx = await buy(b, 10_000)
		expect((await call(b, 'DELETE', `/household/members/${a.id}`)).status).toBe(403)
		expect((await call(c, 'DELETE', `/household/members/${b.id}`)).status).toBe(404)
		expect((await call(a, 'DELETE', `/household/members/${a.id}`)).status).toBe(409)
		expect((await call(a, 'DELETE', `/household/members/${c.id}`)).status).toBe(404)
		expect((await call(a, 'DELETE', `/household/members/${b.id}`)).status).toBe(200)
		expect((await home(a)).members.length).toBe(1)
		expect(await home(b)).toBeNull()
		expect((await call(a, 'GET', `/transactions/${tx}`)).status).toBe(404)
		expect((await call(b, 'GET', `/transactions/${tx}`)).data.shared).toBe(false)
	})

	test('someone removed does not come back with another link they saw', async () => {
		await call(a, 'POST', '/household', { name: 'הבית' })
		const [first, second] = [await inviteFrom(a), await inviteFrom(a)]
		expect((await call(b, 'POST', `/invites/${first}/accept`)).status).toBe(200)
		await call(a, 'DELETE', `/household/members/${b.id}`)
		const again = await call(b, 'POST', `/invites/${second}/accept`)
		expect([again.status, again.data.error?.code]).toEqual([404, 'INVITE_INVALID'])
		expect(await home(b)).toBeNull()
		await join(a, b)
	})

	test('a split counts only the people of the home', async () => {
		await call(a, 'POST', '/household', { name: 'הבית' })
		await join(a, b)
		const split = async (weights: Record<string, number>) => (await call(a, 'PATCH', '/household', { weights })).status
		expect(await split({ [a.id]: 0, [b.id]: 0, ghost: 100 })).toBe(422)
		expect(await split({ [a.id]: 60, [b.id]: 40, ghost: 0 })).toBe(422)
		expect(await split({ [a.id]: 60, [b.id]: 40 })).toBe(200)
	})

	test('a shared goal nobody could live to see does not break the other person’s screens', async () => {
		await call(a, 'POST', '/household', { name: 'הבית' })
		await join(a, b)
		const goal = { name: 'רחוק', target: 1_000_000_000, monthly: 1, shared: true }
		const { data } = await call(a, 'POST', '/goals', goal)
		for (const path of ['/overview', '/goals']) expect([path, (await call(b, 'GET', path)).status]).toEqual([path, 200])
		expect((await call(b, 'POST', '/what-if', { once: -100 })).status).toBe(200)
		const mine = (await call(b, 'GET', '/goals')).data.goals.find((g: { id: string }) => g.id === data.id)
		expect(mine.plan.readyOn).toBeNull()
		await call(a, 'DELETE', `/goals/${data.id}`)
	})

	test('whoever deletes their account leaves the other person’s goal and the home’s list as they were', async () => {
		const gone = await signIn('+972552345645', 'גיל')
		await call(b, 'POST', '/household', { name: 'הבית' })
		await join(b, gone)
		const { data: goal } = await call(b, 'POST', '/goals', { name: 'טיול', target: 100_000, shared: true })
		await call(gone, 'POST', `/goals/${goal.id}/deposits`, { amount: 5_000 })
		await call(b, 'POST', `/goals/${goal.id}/deposits`, { amount: 1_000 })
		await call(gone, 'POST', '/shopping/list', { name: 'חלב', barcode: null })
		const saved = async () =>
			(await call(b, 'GET', '/goals')).data.goals.find((g: { id: string }) => g.id === goal.id).saved
		const list = async () => (await call(b, 'GET', '/shopping/list')).data.items.map((i: { name: string }) => i.name)
		expect([await saved(), await list()]).toEqual([6_000, ['חלב']])
		expect((await call(gone, 'POST', '/me/delete', { phone: '0552345645' })).status).toBe(200)
		expect([await saved(), await list()]).toEqual([6_000, ['חלב']])
		await call(b, 'DELETE', `/goals/${goal.id}`)
		await base.db.delete(listItems)
	})

	test('what was shared with one home is not open to the next', async () => {
		await call(a, 'POST', '/household', { name: 'הבית' })
		await join(a, b)
		const tx = await buy(a, 10_000)
		const hidden = await buy(a, 5_000, today(), false)
		const [account] = await base.db.select().from(bankAccounts).where(eq(bankAccounts.userId, a.id))
		await call(a, 'PATCH', `/accounts/${account?.id}`, { visibility: 'shared', autoShare: true })
		const { data: bill } = await call(a, 'POST', '/recurring', {
			name: 'ארנונה',
			amount: -5_000,
			cadence: 'monthly',
			nextOn: addDays(today(), 3),
			category: 'bills',
		})
		await base.db.update(recurrings).set({ shared: true }).where(eq(recurrings.userId, a.id))
		await call(b, 'POST', `/transactions/${tx}/comments`, { text: 'פרטי' })
		await call(a, 'POST', '/household/leave')
		await call(d, 'POST', '/household', { name: 'בית אחר' })
		await join(d, a)
		expect(bill).toBeDefined()
		const seen = await home(d)
		expect([seen.accounts, seen.recent, seen.bills, seen.month]).toEqual([[], [], [], []])
		expect((await call(d, 'GET', `/transactions/${tx}`)).status).toBe(404)
		// Shared again by choice: open, without what the former partner wrote.
		await call(a, 'PATCH', `/transactions/${tx}`, { shared: true })
		expect((await call(d, 'GET', `/transactions/${tx}`)).data.comments).toEqual([])
		const [still] = await base.db.select().from(transactions).where(eq(transactions.id, hidden))
		expect([still?.shared, still?.sharedBy]).toEqual([false, 'user'])
	})

	test('marks made before a first home are not opened by joining it', async () => {
		const tx = await buy(b, 10_000)
		await call(a, 'POST', '/household', { name: 'הבית' })
		await join(a, b)
		expect((await call(a, 'GET', `/transactions/${tx}`)).status).toBe(404)
		expect((await home(a)).recent).toEqual([])
	})

	test('incomes stay unknown, and unused, until every member agrees', async () => {
		await call(a, 'POST', '/me/demo')
		await call(b, 'POST', '/me/demo')
		await base.db
			.update(transactions)
			.set({ amount: sql`${transactions.amount} * 3` })
			.where(and(eq(transactions.userId, b.id), eq(transactions.kind, 'income')))
		await call(a, 'POST', '/household', { name: 'הבית' })
		await join(a, b)
		expect((await home(a)).incomeShares).toBeNull()
		const percents = async () => (await home(a)).members.map((m: { percent: number }) => m.percent)

		const first = await call(a, 'PATCH', '/household', { splitMode: 'income', incomeOk: true })
		expect(first.data.incomeWaiting).toEqual([{ id: b.id, name: 'דן' }])
		const waiting = await home(a)
		expect(waiting.incomeShares).toBeNull()
		expect(waiting.incomeWaiting).toEqual([{ id: b.id, name: 'דן' }])
		expect(waiting.members.map((m: { incomeOk: boolean }) => m.incomeOk)).toEqual([true, false])
		expect(await percents()).toEqual([50, 50])

		expect((await call(b, 'PATCH', '/household', { incomeOk: true })).data.incomeWaiting).toEqual([])
		const agreed = await home(a)
		expect(agreed.incomeWaiting).toEqual([])
		expect(agreed.incomeShares.length).toBe(2)
		const [mine, theirs] = await percents()
		expect(theirs).toBeGreaterThan(mine)

		await call(b, 'PATCH', '/household', { incomeOk: false })
		expect((await home(a)).incomeShares).toBeNull()
		expect(await percents()).toEqual([50, 50])
	})

	test('a purchase from before someone joined is not their debt', async () => {
		await call(d, 'POST', '/household', { name: 'הבית' })
		await base.db
			.update(householdMembers)
			.set({ joinedAt: sql`now() - interval '1 year'` })
			.where(eq(householdMembers.userId, d.id))
		await base.db.execute(sql`update households set created_at = now() - interval '1 year' where owner_id = ${d.id}`)
		await join(d, b)
		await base.db
			.update(householdMembers)
			.set({ joinedAt: sql`now() - interval '1 year'` })
			.where(eq(householdMembers.userId, b.id))
		const old = addDays(today(), -90)
		await buy(d, 100_000, old)
		await join(d, a)
		// Three members, one of them new: the old purchase is between the two who were there.
		expect([await netOf(a, a), await netOf(a, b), await netOf(a, d)]).toEqual([0, -50_000, 50_000])
		const { open } = await home(a)
		expect(open.pool).toBe(0)
		expect(open.earlier.map((e: { ids: string[]; amount: number }) => [e.ids.toSorted(), e.amount])).toEqual([
			[[b.id, d.id].toSorted(), 100_000],
		])
		// The other way round: the newcomer's own old purchase is not put on the others.
		await buy(a, 60_000, old)
		expect(await netOf(a, a)).toBe(0)
		expect((await home(a)).open.base[a.id]).toBe(0)
		await buy(d, 30_000)
		expect(await netOf(a, a)).toBe(-10_000)
		expect((await home(a)).open.pool).toBe(30_000)
	})

	test('coming back to a home starts from zero, whatever was settled before', async () => {
		const back = async (days: number, settledDays: number, exact = false) => {
			await call(a, 'POST', '/household', { name: 'הבית' })
			await join(a, b)
			await base.db.update(householdMembers).set({ joinedAt: sql`now() - interval '1 year'` })
			await base.db.execute(sql`update households set created_at = now() - interval '1 year' where owner_id = ${a.id}`)
			const bought = await buy(a, 100_000, addDays(today(), -days))
			if (exact)
				expect(
					(await call(a, 'PATCH', `/transactions/${bought}`, { parts: { [a.id]: 50_000, [b.id]: 50_000 } })).status,
				).toBe(200)
			expect(await netOf(a, b)).toBe(-50_000)
			await call(b, 'POST', '/household/settle', { fromId: b.id, toId: a.id, amount: 50_000 })
			await base.db.update(settlements).set({
				on: addDays(today(), -settledDays),
				createdAt: sql`now() - ${`${settledDays} days`}::interval`,
			})
			expect(await netOf(a, b)).toBe(0)
			await call(b, 'POST', '/household/leave')
			await join(a, b)
			const seen = await home(b)
			expect(seen.members.map((m: { net: number }) => m.net)).toEqual([0, 0])
			expect(seen.transfers).toEqual([])
			expect(seen.open.base[b.id]).toBe(0)
			expect(seen.open.pool).toBe(0)
			expect(seen.settlements.map((p: { counts: boolean }) => p.counts)).toEqual([false])
			// From here on it counts as usual.
			await call(b, 'POST', '/household/settle', { fromId: b.id, toId: a.id, amount: 700 })
			expect(await netOf(a, b)).toBe(700)
			for (const who of [b, a]) await call(who, 'POST', '/household/leave')
			await base.db.delete(bankAccounts)
		}
		// Settled long ago; settled lately for something old; bought and settled lately.
		await back(90, 80)
		await back(90, 5)
		await back(10, 5)
		// The same with exact parts, and all of it on the day of the return.
		await back(90, 80, true)
		await back(10, 5, true)
		await back(0, 0)
		await back(0, 0, true)
	})

	/** Members of the home of `who[0]`, all of them there for a year. */
	const oldHome = async (...who: [Person, ...Person[]]) => {
		await call(who[0], 'POST', '/household', { name: 'הבית' })
		for (const next of who.slice(1)) await join(who[0], next)
		await base.db.update(householdMembers).set({ joinedAt: sql`now() - interval '1 year'` })
		await base.db.execute(sql`update households set created_at = now() - interval '1 year'`)
	}
	const settleUp = (from: Person, to: Person, amount: number) =>
		call(from, 'POST', '/household/settle', { fromId: from.id, toId: to.id, amount })
	const nets = async (viewer: Person, ...who: Person[]) => {
		const { members, transfers } = await home(viewer)
		return {
			nets: who.map(w => members.find((m: { id: string }) => m.id === w.id).net),
			transfers: transfers.length,
		}
	}

	test('someone leaves and comes back: a third person who paid their part owes nothing', async () => {
		await oldHome(a, b, c)
		const old = await buy(a, 90_000, addDays(today(), -10))
		await settleUp(b, a, 30_000)
		await settleUp(c, a, 30_000)
		expect(await nets(a, a, b, c)).toEqual({ nets: [0, 0, 0], transfers: 0 })
		await call(b, 'POST', '/household/leave')
		expect(await nets(a, a, c)).toEqual({ nets: [0, 0], transfers: 0 })
		// The preview starts from the same numbers, whatever way of splitting is looked at.
		const alone = (await home(a)).open
		expect([alone.base[a.id], alone.base[c.id], alone.pool, alone.earlier]).toEqual([0, 0, 0, []])
		await call(a, 'PATCH', '/household', { splitMode: 'custom', weights: { [a.id]: 90, [c.id]: 10 } })
		expect(await nets(a, a, c)).toEqual({ nets: [0, 0], transfers: 0 })
		await call(a, 'PATCH', '/household', { splitMode: 'equal' })
		await join(a, b)
		expect(await nets(c, a, b, c)).toEqual({ nets: [0, 0, 0], transfers: 0 })
		expect((await call(c, 'GET', `/transactions/${old}`)).data).toMatchObject({
			among: expect.not.arrayContaining([b.id]),
			parts: { [a.id]: 30_000, [b.id]: 30_000, [c.id]: 30_000 },
		})
		await buy(c, 30_000)
		expect(await nets(a, a, b, c)).toEqual({ nets: [-10_000, -10_000, 20_000], transfers: 2 })
	})

	test('a part nobody paid stays with the one who bought, and is not put on the others', async () => {
		await oldHome(a, b, c)
		await buy(a, 90_000, addDays(today(), -60))
		await call(a, 'DELETE', `/household/members/${b.id}`)
		expect(await nets(a, a, c)).toEqual({ nets: [30_000, -30_000], transfers: 1 })
		await join(a, b)
		expect(await nets(a, a, b, c)).toEqual({ nets: [30_000, 0, -30_000], transfers: 1 })
	})

	test('a debt that was settled through someone who left stays settled', async () => {
		await oldHome(a, b, c)
		await buy(a, 90_000, addDays(today(), -9))
		await buy(c, 30_000, addDays(today(), -8))
		// The fewest payments: b passes to a what is due to c too.
		const { transfers } = await home(a)
		expect(transfers.map((p: { from: string; to: string; amount: number }) => [p.from, p.to, p.amount])).toEqual([
			[b.id, a.id, 40_000],
			[c.id, a.id, 10_000],
		])
		await settleUp(b, a, 40_000)
		await settleUp(c, a, 10_000)
		await call(a, 'POST', '/household/leave')
		expect(await nets(b, b, c)).toEqual({ nets: [0, 0], transfers: 0 })
		expect(
			(await home(b)).settlements
				.filter((p: { through: boolean }) => p.through)
				.map((p: { fromId: string; toId: string; amount: number }) => [p.fromId, p.toId, p.amount]),
		).toEqual([[b.id, c.id, 10_000]])
		await join(b, a)
		expect(await nets(b, a, b, c)).toEqual({ nets: [0, 0, 0], transfers: 0 })
	})

	const throughs = async (viewer: Person) =>
		(await home(viewer)).settlements
			.filter((p: { through: boolean }) => p.through)
			.map((p: { fromId: string; toId: string; amount: number }) => [p.fromId, p.toId, p.amount])

	test('nothing was paid: nobody passed anything through the one who left', async () => {
		await oldHome(a, b, c)
		await buy(a, 90_000)
		await buy(b, 120_000)
		await call(a, 'POST', '/household/leave')
		expect(await throughs(b)).toEqual([])
		expect(await nets(b, b, c)).toEqual({ nets: [40_000, -40_000], transfers: 1 })
	})

	test('only what was really paid counts as passed through the one who left', async () => {
		await oldHome(a, b, c)
		await buy(a, 90_000)
		await buy(c, 30_000)
		// b paid all of it, to a, as the app suggested; c did not pay yet.
		await settleUp(b, a, 40_000)
		await call(a, 'POST', '/household/leave')
		expect(await throughs(b)).toEqual([[b.id, c.id, 10_000]])
		expect(await nets(b, b, c)).toEqual({ nets: [0, 0], transfers: 0 })
	})

	test('and what the one who left really paid for someone else', async () => {
		await oldHome(a, b, c)
		await buy(b, 30_000)
		await buy(c, 60_000)
		await buy(c, 30_000)
		// a owes 10,000 to b and 30,000 to c, b owes 20,000 net to c; a pays c for b too.
		await settleUp(a, c, 40_000)
		await call(a, 'POST', '/household/leave')
		expect(await throughs(b)).toEqual([[b.id, c.id, 10_000]])
		expect(await nets(b, b, c)).toEqual({ nets: [-10_000, 10_000], transfers: 1 })
	})

	test('an account deleted after leaving: its list items stay, its quoted comments go', async () => {
		const gone = await signIn('+972552340049', 'עומר')
		await oldHome(a, gone)
		await call(gone, 'POST', '/shopping/list', { name: 'קפה שחור' })
		const tx = await buy(a, 5_000)
		expect((await call(gone, 'POST', `/transactions/${tx}/comments`, { text: 'מה זה היה' })).status).toBe(200)
		const quoted = async () =>
			(await base.db.select().from(alerts).where(eq(alerts.userId, a.id))).filter(x => x.key.startsWith('cmt:')).length
		expect(await quoted()).toBe(1)
		await call(gone, 'POST', '/household/leave')
		await deletePerson(base.db, gone.id)
		expect(await quoted()).toBe(0)
		expect((await base.db.select().from(listItems).where(eq(listItems.name, 'קפה שחור'))).map(x => x.userId)).toEqual([
			a.id,
		])
		await base.db.delete(listItems)
	})

	test('payments that skipped the one who left still close the home', async () => {
		await oldHome(a, b, c)
		await buy(a, 30_000)
		await buy(b, 60_000)
		const { transfers } = await home(a)
		expect(transfers.map((p: Record<string, unknown>) => [p.from, p.to, p.amount])).toEqual([[c.id, b.id, 30_000]])
		await settleUp(c, b, 30_000)
		await call(a, 'POST', '/household/leave')
		expect(await nets(b, b, c)).toEqual({ nets: [0, 0], transfers: 0 })
		expect(await throughs(b)).toEqual([[b.id, c.id, 10_000]])
	})

	test('whatever was bought, a home that was all square stays so when someone leaves', async () => {
		let seed = 7
		const random = (max: number) => {
			seed = (seed * 48_271) % 2_147_483_647
			return seed % max
		}
		const all = [a, b, c]
		for (let round = 0; round < 8; round++) {
			await oldHome(a, b, c)
			for (let i = 0; i < 4; i++) await buy(all[random(3)] as Person, 3_000 * (1 + random(40)))
			for (const p of (await home(a)).transfers)
				await settleUp(all.find(w => w.id === p.from) as Person, { id: p.to, cookie: '' }, p.amount)
			await call(a, 'POST', '/household/leave')
			expect([round, await nets(b, b, c)]).toEqual([round, { nets: [0, 0], transfers: 0 }])
			await call(b, 'POST', '/household/leave')
			await call(c, 'POST', '/household/leave')
			await base.db.delete(transactions)
		}
	})

	test('leaving the demo takes its goal and budgets, also beside a real expense', async () => {
		await call(a, 'POST', '/me/demo')
		const mine = await buy(a, 12_000)
		await call(a, 'POST', '/goals', { name: 'שלי', target: 100_000 })
		expect((await call(a, 'DELETE', '/me/demo')).status).toBe(200)
		expect(JSON.stringify((await call(a, 'GET', '/goals')).data)).not.toContain('יפן באביב')
		expect(JSON.stringify((await call(a, 'GET', '/goals')).data)).toContain('שלי')
		expect(await base.db.select().from(budgets).where(eq(budgets.userId, a.id))).toEqual([])
		expect((await call(a, 'GET', `/transactions/${mine}`)).status).toBe(200)
	})

	test('"yes" on a pending line, then the final one: taking it back closes the bank line again', async () => {
		for (const leaves of [false, true]) {
			await oldHome(a, b, c)
			const [connection] = await base.db
				.insert(connections)
				.values({ userId: a.id, company: 'max', sealed: 'x' })
				.returning()
			if (!connection) throw new Error('no connection')
			const read = async (status: 'pending' | 'completed') => {
				await saveScrape(base.db, connection, {
					success: true,
					accounts: [
						{
							accountNumber: '99',
							txns: [
								{
									type: 'normal',
									identifier: status,
									date: `${today()}T10:00:00.000Z`,
									processedDate: `${today()}T10:00:00.000Z`,
									originalAmount: -240,
									originalCurrency: 'ILS',
									chargedAmount: -240,
									description: 'רופא',
									status,
								},
							],
						},
					],
				} as never)
				await refreshPerson(base.db, a.id)
				const [row] = await base.db
					.select()
					.from(transactions)
					.where(and(eq(transactions.userId, a.id), eq(transactions.source, 'bank')))
				return row as NonNullable<typeof row>
			}
			const typed = await buy(a, 24_000)
			await base.db
				.update(transactions)
				.set({ description: 'רופא', merchantKey: 'רופא' })
				.where(eq(transactions.id, typed))
			const parts = { [a.id]: 4_000, [b.id]: 20_000 }
			expect((await call(a, 'PATCH', `/transactions/${typed}`, leaves ? { shared: true } : { parts })).status).toBe(200)
			const pending = await read('pending')
			expect((await call(a, 'POST', `/transactions/${typed}/same`, { with: pending.id })).status).toBe(200)
			if (leaves) await call(c, 'POST', '/household/leave')
			const final = await read('completed')
			expect(final.id).not.toBe(pending.id)
			expect(final).toMatchObject({
				shared: true,
				parts: leaves ? { [a.id]: 8_000, [b.id]: 8_000, [c.id]: 8_000 } : parts,
			})
			expect((await call(b, 'GET', `/transactions/${final.id}`)).status).toBe(200)
			expect((await call(a, 'POST', `/transactions/${typed}/apart`)).status).toBe(200)
			expect((await call(b, 'GET', `/transactions/${final.id}`)).status).toBe(404)
			for (const who of [a, b, c]) await call(who, 'POST', '/household/leave')
			await base.db.delete(transactions)
			await base.db.delete(connections)
		}
	})

	test('a pending line keeps its parts when the final one comes, whoever left meanwhile', async () => {
		await oldHome(a, b, c)
		const [connection] = await base.db
			.insert(connections)
			.values({ userId: a.id, company: 'max', sealed: 'x' })
			.returning()
		if (!connection) throw new Error('no connection')
		const read = (status: 'pending' | 'completed', amount: number, more: string[] = []) =>
			saveScrape(base.db, connection, {
				success: true,
				accounts: [
					{
						accountNumber: '1234',
						txns: ['רהיטי הצפון', ...more].map(description => ({
							type: 'normal',
							identifier: `${status}${description}`,
							date: `${addDays(today(), -2)}T10:00:00.000Z`,
							processedDate: `${today()}T10:00:00.000Z`,
							originalAmount: amount,
							originalCurrency: 'ILS',
							chargedAmount: amount,
							description,
							status,
						})),
					},
				],
			} as never)
		await read('pending', -900)
		const mine = async () =>
			(await base.db.select().from(transactions).where(eq(transactions.userId, a.id))).find(
				t => t.description === 'רהיטי הצפון',
			)
		await call(a, 'PATCH', `/transactions/${(await mine())?.id}`, { shared: true })
		await settleUp(b, a, 30_000)
		await settleUp(c, a, 30_000)
		await call(b, 'POST', '/household/leave')
		expect(await nets(a, a, c)).toEqual({ nets: [0, 0], transfers: 0 })
		// Still pending at the next read, then final, beside another charge of the same amount.
		await read('pending', -900)
		expect(await nets(a, a, c)).toEqual({ nets: [0, 0], transfers: 0 })
		await read('completed', -900, ['פיצה'])
		expect((await mine())?.pending).toBe(false)
		expect(await nets(a, a, c)).toEqual({ nets: [0, 0], transfers: 0 })
		// Another final amount: the same shares of it.
		await base.db
			.update(transactions)
			.set({ pending: true })
			.where(eq(transactions.id, (await mine())?.id ?? ''))
		await base.db
			.update(transactions)
			.set({ externalKey: 'old' })
			.where(eq(transactions.id, (await mine())?.id ?? ''))
		await read('completed', -990)
		expect((await mine())?.parts).toEqual({ [a.id]: 33_000, [b.id]: 33_000, [c.id]: 33_000 })
		await base.db.delete(connections)
	})

	test('a split by income keeps what it was when someone leaves, and a newcomer does not see it', async () => {
		for (const who of [a, b, c]) await call(who, 'POST', '/me/demo')
		await base.db
			.update(transactions)
			.set({ amount: sql`${transactions.amount} * 3` })
			.where(and(eq(transactions.userId, c.id), eq(transactions.kind, 'income')))
		await oldHome(a, b, c)
		await call(a, 'PATCH', '/household', { splitMode: 'income', incomeOk: true })
		for (const who of [b, c]) await call(who, 'PATCH', '/household', { incomeOk: true })
		const tx = await buy(a, 100_000)
		const owed = await netOf(a, c)
		expect(owed).toBeLessThan(-50_000)
		await call(b, 'POST', '/household/leave')
		expect(await netOf(a, c)).toBe(owed)
		await join(a, d)
		// Equal from now on, until everyone agrees again: the past stays.
		expect(await netOf(a, c)).toBe(owed)
		expect((await call(c, 'GET', `/transactions/${tx}`)).data.parts[c.id]).toBe(-owed)
		expect((await call(a, 'GET', `/transactions/${tx}`)).data.parts[c.id]).toBe(-owed)
		// Bought today, in the month of grace of whoever just came, and long ago.
		for (const on of [today(), addDays(today(), -40)]) {
			await base.db.update(transactions).set({ bookedOn: on }).where(eq(transactions.id, tx))
			const seen = (await call(d, 'GET', `/transactions/${tx}`)).data
			expect([seen.parts, seen.among.includes(d.id)]).toEqual([null, false])
			const { recent, month } = await home(d)
			const rows = [...recent, ...month].filter((row: { id: string }) => row.id === tx)
			if (on === today()) expect(rows.length).toBe(2)
			for (const row of rows) expect(row.parts).toBeNull()
		}
	})

	test('a part of someone who joined long after the purchase is refused', async () => {
		await oldHome(a, b)
		const tx = await buy(a, 20_000, addDays(today(), -90))
		await join(a, c)
		const split = async (parts: Record<string, number>) =>
			(await call(a, 'PATCH', `/transactions/${tx}`, { parts })).status
		expect(await split({ [a.id]: 10_000, [c.id]: 10_000 })).toBe(422)
		expect(await split({ [a.id]: 5_000, [b.id]: 15_000, [c.id]: 0 })).toBe(200)
		// Even when it is there, only the one who paid carries it.
		await base.db
			.update(transactions)
			.set({ parts: { [b.id]: 5_000, [c.id]: 15_000 } })
			.where(eq(transactions.id, tx))
		expect(await nets(a, a, b, c)).toEqual({ nets: [5_000, -5_000, 0], transfers: 1 })
	})

	test('someone new in the home: every member agrees to share incomes again', async () => {
		for (const who of [a, b, c]) await call(who, 'POST', '/me/demo')
		await call(a, 'POST', '/household', { name: 'הבית' })
		await join(a, b)
		await call(a, 'PATCH', '/household', { splitMode: 'income', incomeOk: true })
		await call(b, 'PATCH', '/household', { incomeOk: true })
		expect((await home(a)).incomeShares.length).toBe(2)
		await base.db.delete(alerts)
		await join(b, c)
		const told = await base.db.select().from(alerts).where(eq(alerts.url, '/house'))
		expect(told.map(t => t.userId).toSorted()).toEqual([a.id, b.id].toSorted())
		for (const t of told) expect(t.body).toContain('הכנסה')
		await call(c, 'PATCH', '/household', { incomeOk: true })
		const seen = await home(c)
		expect(seen.incomeShares).toBeNull()
		expect(seen.incomeWaiting.map((m: { id: string }) => m.id).toSorted()).toEqual([a.id, b.id].toSorted())
		await call(a, 'PATCH', '/household', { incomeOk: true })
		await call(b, 'PATCH', '/household', { incomeOk: true })
		expect((await home(c)).incomeShares.length).toBe(3)
	})

	test('a comment is told only to people who can still open the purchase', async () => {
		await call(a, 'POST', '/household', { name: 'הבית' })
		await join(a, b)
		await join(a, c)
		const tx = await buy(a, 10_000)
		await call(b, 'POST', `/transactions/${tx}/comments`, { text: 'מה זה?' })
		await call(c, 'POST', `/transactions/${tx}/comments`, { text: 'גם אני שואל' })
		await call(b, 'POST', '/household/leave')
		await call(b, 'POST', '/household', { name: 'בית אחר' })
		await base.db.delete(alerts)
		await call(a, 'POST', `/transactions/${tx}/comments`, { text: 'אחרי שדן עזב' })
		const told = await base.db.select().from(alerts)
		expect(told.map(t => t.userId)).toEqual([c.id])
	})

	test('exact parts: only the people of the home, only in the direction of the amount', async () => {
		await call(a, 'POST', '/household', { name: 'הבית' })
		await join(a, b)
		const tx = await buy(a, 20_000)
		const split = async (parts: Record<string, number>) =>
			(await call(a, 'PATCH', `/transactions/${tx}`, { parts })).status
		expect(await split({ [b.id]: 9_000_000, [a.id]: -8_980_000 })).toBe(422)
		expect(await split({ [c.id]: 20_000 })).toBe(422)
		expect(await split({ [b.id]: 20_000, [a.id]: 0 })).toBe(200)
		expect(await netOf(a, b)).toBe(-20_000)
		await base.db.update(transactions).set({ amount: 20_000, kind: 'refund' }).where(eq(transactions.id, tx))
		expect(await split({ [b.id]: -15_000, [a.id]: -5_000 })).toBe(200)
	})

	const recurring = (over: Record<string, unknown> = {}) => ({
		key: 'manual:x',
		name: 'x',
		merchantKey: 'x',
		cadence: 'monthly',
		amount: -1,
		minAmount: 1,
		maxAmount: 1,
		dayOfMonth: 15,
		firstOn: '2026-01-15',
		lastOn: '2026-01-15',
		nextOn: '2026-01-15',
		manual: true,
		status: 'confirmed',
		...over,
	})
	const restore = (body: Record<string, unknown>) =>
		call(a, 'POST', '/me/restore', { format: 'spare-backup-1', ...body })

	test('a backup with impossible days is refused, and a stored one does not hang', async () => {
		// A day ahead, so that a server without the check answers instead of hanging this test.
		const ahead = addDays(today(), 40)
		for (const dayOfMonth of [-30, 0, 32])
			expect((await restore({ recurrings: [recurring({ dayOfMonth, nextOn: ahead })] })).status).toBe(422)
		expect((await restore({ recurrings: [recurring({ nextOn: '0001-01-01' })] })).status).toBe(422)
		expect(addMonths('2026-01-15', 1, -30)).toBe('2026-02-01')
		expect((await restore({ recurrings: [recurring()] })).status).toBe(200)
		await base.db.update(recurrings).set({ dayOfMonth: -30, nextOn: '2026-01-15' }).where(eq(recurrings.userId, a.id))
		await refreshPerson(base.db, a.id)
		const [row] = await base.db.select().from(recurrings).where(eq(recurrings.userId, a.id))
		expect(row?.nextOn).toBe(addMonths(`${today().slice(0, 7)}-01`, today().endsWith('-01') ? 0 : 1))
		await base.db.delete(recurrings)
	})

	test('a typed-in payment from long ago lands where counting one by one would', async () => {
		const cases = [
			['weekly', '1990-05-03', 3, 0],
			['monthly', '2024-01-31', 31, 1],
			['monthly', addMonths(today(), -1), 28, 1],
			['quarterly', '2023-02-10', 10, 3],
			['yearly', '2019-12-25', 25, 12],
		] as const
		await restore({
			recurrings: cases.map(([cadence, nextOn, dayOfMonth], i) =>
				recurring({ key: `manual:${i}`, merchantKey: `m${i}`, cadence, nextOn, dayOfMonth }),
			),
		})
		const rows = await base.db.select().from(recurrings).where(eq(recurrings.userId, a.id))
		for (const [i, [, from, dom, months]] of cases.entries()) {
			let expected: string = from
			while (expected < today()) expected = months ? addMonths(expected, months, dom) : addDays(expected, 7)
			expect(rows.find(r => r.key === `manual:${i}`)?.nextOn).toBe(expected)
		}
		await base.db.delete(recurrings)
	})

	test('a backup is held to a sane size, one restore at a time', async () => {
		const accounts = Array.from({ length: 201 }, (_, i) => ({ id: `${i}`, name: 'a' }))
		expect((await restore({ accounts })).status).toBe(422)
		expect((await restore({ goals: Array.from({ length: 501 }, () => ({ name: 'a', target: 1 })) })).status).toBe(422)
		await base.db.transaction(async tx => {
			await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`restore:${a.id}`}))`)
			expect((await restore({ accounts: accounts.slice(0, 2) })).status).toBe(429)
		})
		const goals = [
			{ id: 'g1', name: 'אחד', target: 100 },
			{ id: 'g2', name: 'שניים', target: 100 },
		]
		const deposits = Array.from({ length: 700 }, (_, i) => ({ goalId: i ? 'g2' : 'g1', amount: 1, on: today() }))
		const rows = accounts.slice(0, 200).map(({ id }) => ({
			accountId: id,
			externalKey: id,
			bookedOn: today(),
			chargedOn: today(),
			amount: -1,
			description: 'x',
			merchantKey: 'x',
		}))
		const ok = await restore({ accounts: accounts.slice(0, 200), transactions: rows, goals, deposits })
		expect([ok.status, ok.data.transactions]).toEqual([200, 200])
		const saved = (await call(a, 'GET', '/goals')).data.goals
		expect(saved.slice(-2).map((g: { name: string; saved: number }) => [g.name, g.saved])).toEqual([
			['אחד', 1],
			['שניים', 699],
		])
	})

	/** The longest this process could not answer anyone while `work` ran. */
	const longestFreeze = async (work: () => Promise<unknown>): Promise<number> => {
		let last = performance.now()
		let longest = 0
		const tick = () => {
			const now = performance.now()
			longest = Math.max(longest, now - last)
			last = now
		}
		const timer = setInterval(tick, 5)
		await work()
		await Bun.sleep(10)
		clearInterval(timer)
		tick()
		return longest
	}
	const LARGEST = 30_000
	const large: [string, (i: number) => Record<string, unknown>][] = [
		['every amount another', i => ({ amount: i % 2 ? -1_000 - i : 1_000 + i, merchantKey: `m${i}` })],
		['one shop, one amount', () => ({ amount: -5_000, merchantKey: 'x' })],
		['one shop, every amount another', i => ({ amount: -5_000 - i, merchantKey: 'x' })],
		['a card with a payment every month', i => ({ accountId: 'card', merchantKey: `m${i % 7_500}`, months: i % 4 })],
		['phone payments beside their charges', i => ({ amount: -5_000, source: i % 2 ? 'apple_pay' : 'bank' })],
	]
	for (const [name, over] of large)
		test(`the largest backup holds nobody up: ${name}`, async () => {
			const rows = Array.from({ length: LARGEST }, (_, i) => {
				const { months = 0, ...rest } = over(i) as { months?: number }
				const on = addMonths(today(), -months)
				const row = { accountId: 'bank', externalKey: `${i}`, bookedOn: on, chargedOn: on, amount: -5_000 }
				return { ...row, description: `חנות ${i}`, merchantKey: `m${i}`, ...rest }
			})
			const accounts = [
				{ id: 'bank', name: 'בנק', kind: 'bank' },
				{ id: 'card', name: 'כרטיס', kind: 'card' },
			]
			let status = 0
			const longest = await longestFreeze(async () => {
				status = (await restore({ accounts, transactions: rows })).status
			})
			expect(status).toBe(200)
			expect(longest).toBeLessThan(1_000)
			await base.db.delete(recurrings)
		}, 90_000)

	const LONG = 'מילה ארוכה שלא דומה לשום דבר אחר כאן '.repeat(7)
	/** Names that match nothing, the slowest there are: notes beside bank rows of the same day and amount. */
	const unlike = (length: number, foreign = false) => {
		const day = today()
		return Array.from({ length }, (_, i) => ({
			accountId: 'bank',
			externalKey: `${i}`,
			bookedOn: day,
			chargedOn: day,
			amount: -5_000,
			description: `חנות ${i}`,
			merchantKey: `${(i * 7919).toString(36)}${i % 2 ? 'א' : 'ב'} ${LONG}`,
			source: i % 2 ? 'apple_pay' : 'bank',
			...(foreign && i % 2 ? { originalAmount: 700 + i, originalCurrency: 'USD' } : {}),
		}))
	}
	for (const foreign of [false, true])
		test(`names that match nothing: the restore ends, and others are answered (foreign: ${foreign})`, async () => {
			const accounts = [
				{ id: 'bank', name: 'בנק', kind: 'bank' },
				{ id: 'cash', name: 'מזומן', kind: 'cash', externalKey: 'cash' },
			]
			const waits: number[] = []
			let going = true
			const other = (async () => {
				while (going) {
					const from = performance.now()
					expect((await call(b, 'GET', '/overview')).status).toBe(200)
					waits.push(performance.now() - from)
					await Bun.sleep(20)
				}
			})()
			const transactions = unlike(29_000, foreign)
			const from = performance.now()
			const restoring = restore({ accounts, transactions })
			await Bun.sleep(1_500)
			// More than the pool holds, by the same person, while it runs.
			const during = Array.from({ length: 12 }, () => call(a, 'POST', '/transactions', { name: 'קפה', amount: -900 }))
			expect((await restoring).status).toBe(200)
			const took = performance.now() - from
			expect((await Promise.all(during)).map(r => r.status)).toEqual(Array(12).fill(200))
			const after = Array.from({ length: 12 }, () => call(a, 'POST', '/transactions', { name: 'תה', amount: -800 }))
			expect((await Promise.all(after)).map(r => r.status)).toEqual(Array(12).fill(200))
			going = false
			await other
			waits.sort((x, y) => x - y)
			expect(took).toBeLessThan(25_000)
			expect(waits[waits.length >> 1]).toBeLessThan(200)
			expect(waits.at(-1)).toBeLessThan(2_500)
			await base.db.delete(recurrings)
		}, 90_000)

	test('a refresh waits for another one without holding a connection', async () => {
		let posts: ReturnType<typeof call>[] = []
		await base.db.transaction(async tx => {
			await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`refresh:${a.id}`}))`)
			posts = Array.from({ length: 12 }, () => call(a, 'POST', '/transactions', { name: 'קפה', amount: -900 }))
			await Bun.sleep(300)
			const from = performance.now()
			for (let i = 0; i < 5; i++) expect((await call(b, 'GET', '/overview')).status).toBe(200)
			expect(performance.now() - from).toBeLessThan(3_000)
			// The lock goes with this transaction.
		})
		expect((await Promise.all(posts)).map(r => r.status)).toEqual(Array(12).fill(200))
	})

	test('a common price does not hide the very same name', async () => {
		const row = (i: number, source: string, merchantKey: string) => ({
			accountId: 'bank',
			externalKey: `${source}${i}`,
			bookedOn: today(),
			chargedOn: today(),
			amount: -800,
			description: merchantKey,
			merchantKey,
			source,
		})
		const rows = Array.from({ length: 60 }, (_, i) => row(i, 'bank', `קו${'אבגדהוזחט'[i % 9]}${i}`))
		await restore({
			accounts: [{ id: 'bank', name: 'בנק' }],
			transactions: [...rows, row(1, 'apple_pay', 'מאפיית הכפר'), row(99, 'bank', 'מאפיית הכפר')],
		})
		const [note] = await base.db
			.select()
			.from(transactions)
			.where(and(eq(transactions.userId, a.id), eq(transactions.source, 'apple_pay')))
		expect(note?.matchedId).not.toBeNull()
	})

	test('the app takes back its own backup, however many payments it found', async () => {
		const found = Array.from({ length: 600 }, (_, i) =>
			recurring({ key: `out:m${i}`, merchantKey: `m${i}`, manual: false, decided: false }),
		)
		// An older file lists them all.
		expect((await restore({ recurrings: [...found, recurring()] })).status).toBe(200)
		expect((await base.db.select().from(recurrings).where(eq(recurrings.userId, a.id))).map(r => r.key)).toEqual([
			'manual:x',
		])
		await base.db.insert(recurrings).values(
			found.map(({ manual: _m, decided: _d, status: _s, cadence: _c, ...r }) => ({
				...r,
				userId: a.id,
				cadence: 'monthly' as const,
				category: 'other' as const,
				seen: 3,
				confidence: 1,
				status: 'confirmed' as const,
			})) as (typeof recurrings.$inferInsert)[],
		)
		const { data: backup } = await call(a, 'GET', '/me/backup')
		expect(backup.recurrings.map((r: { key: string }) => r.key)).toEqual(['manual:x'])
		expect((await call(a, 'POST', '/me/restore', backup)).status).toBe(200)
		const many = Array.from({ length: 501 }, (_, i) => recurring({ key: `manual:${i}` }))
		expect((await restore({ recurrings: many })).status).toBe(422)
		await base.db.delete(recurrings)
	})

	test('a restored shopping list is where the person sees it', async () => {
		await call(a, 'POST', '/household', { name: 'הבית' })
		await join(a, b)
		await call(b, 'POST', '/shopping/list', { name: 'חלב', barcode: null })
		expect((await restore({ list: [{ name: 'חלב' }, { name: 'לחם', qty: 2 }] })).status).toBe(200)
		const names = async (who: Person) =>
			(await call(who, 'GET', '/shopping/list')).data.items.map((i: { name: string }) => i.name).toSorted()
		expect(await names(a)).toEqual(['חלב', 'לחם'])
		expect(await names(b)).toEqual(['חלב', 'לחם'])
		await restore({ list: [{ name: 'לחם' }] })
		expect(await names(a)).toEqual(['חלב', 'לחם'])
	})

	test('a person holds no more transactions than one backup may', async () => {
		const rows = (from: number, length: number) =>
			Array.from({ length }, (_, i) => ({
				accountId: 'x',
				externalKey: `${from + i}`,
				bookedOn: today(),
				chargedOn: today(),
				amount: -1,
				description: 'x',
				merchantKey: 'x',
			}))
		const accounts = [{ id: 'x', name: 'x' }]
		expect((await restore({ accounts, transactions: rows(0, LARGEST + 1) })).status).toBe(422)
		expect((await restore({ accounts, transactions: rows(0, 10) })).status).toBe(200)
		// Again and again under new names adds up to the same limit, and the file that passes it changes nothing.
		expect((await restore({ accounts, transactions: rows(10, LARGEST) })).status).toBe(422)
		expect((await base.db.select().from(transactions).where(eq(transactions.userId, a.id))).length).toBe(10)
	}, 60_000)

	test('a restored backup opens nothing to the home of today', async () => {
		await call(a, 'POST', '/household', { name: 'בית קודם' })
		const tx = await buy(a, 10_000)
		const hidden = await buy(a, 5_000, today(), false)
		const [account] = await base.db.select().from(bankAccounts).where(eq(bankAccounts.userId, a.id))
		await call(a, 'PATCH', `/accounts/${account?.id}`, { visibility: 'shared', autoShare: true })
		await call(a, 'PATCH', `/transactions/${tx}`, { shared: true, always: true })
		const { data: backup } = await call(a, 'GET', '/me/backup')
		expect(backup.transactions.map((t: { shared: boolean }) => t.shared).toSorted()).toEqual([false, true])
		expect(backup.rules.map((r: { shared: boolean }) => r.shared)).toEqual([true])
		await call(a, 'POST', '/household/leave')
		await base.db.delete(bankAccounts)
		await base.db.delete(merchantRules)
		await call(d, 'POST', '/household', { name: 'בית אחר' })
		await join(d, a)
		expect((await call(a, 'POST', '/me/restore', backup)).data.transactions).toBe(2)
		const seen = await home(d)
		expect([seen.accounts, seen.recent, seen.month]).toEqual([[], [], []])
		const saved = await base.db.select().from(transactions).where(eq(transactions.userId, a.id))
		expect(saved.map(t => [t.amount, t.shared, t.sharedBy]).toSorted()).toEqual([
			[-10_000, false, 'auto'],
			[-5_000, false, 'user'],
		])
		expect(hidden).toBeDefined()
		const [again] = await base.db.select().from(bankAccounts).where(eq(bankAccounts.userId, a.id))
		expect([again?.visibility, again?.autoShare]).toEqual(['private', false])
		// Nor does the next purchase at the same shop.
		const next = (await call(a, 'POST', '/transactions', { name: 'חנות', amount: -700, on: today() })).data.id
		expect((await call(d, 'GET', `/transactions/${next}`)).status).toBe(404)
		await base.db.delete(merchantRules)
	})
})
