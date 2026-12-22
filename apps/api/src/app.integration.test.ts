/** The API end to end on a throwaway database: INTEGRATION=1 bun test apps/api (needs bun infra:up). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { ScrapeResult } from 'banks'
import { addDays, today } from 'core'
import { aiMessages, bankAccounts, connections, eq, profiles, pushDevices, sessions, transactions, users } from 'db'
import { createTestDatabase, type TestDatabase } from '../../../packages/db/src/test-database'
import { createDeps, type Deps } from './deps'
import { loadEnv } from './env'
import { type ClaudeRequest, review } from './lib/ai'
import { addAlerts, refreshPerson } from './lib/finance'
import { runSync } from './lib/sync'
import { createApp } from './server'

const run = process.env.INTEGRATION === '1' ? describe : describe.skip
const WEB = 'http://localhost:4600'

run('api', () => {
	let base: TestDatabase
	let deps: Deps
	let app: ReturnType<typeof createApp>
	const requests: ClaudeRequest[] = []
	let replies: unknown[] = []

	const call = async (
		cookie: string,
		method: string,
		path: string,
		body?: unknown,
		headers: Record<string, string> = {},
	) => {
		const response = await app.handle(
			new Request(`${WEB}/api${path}`, {
				method,
				headers: {
					origin: WEB,
					cookie,
					...(body === undefined ? {} : { 'content-type': 'application/json' }),
					...headers,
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
	const signIn = async (phone: string, name: string) => {
		expect((await call('', 'POST', '/auth/phone-number/send-otp', { phoneNumber: phone })).status).toBe(200)
		expect((await call('', 'POST', '/auth/phone-number/verify', { phoneNumber: phone, code: '000000' })).status).toBe(
			400,
		)
		await call('', 'POST', '/auth/phone-number/send-otp', { phoneNumber: phone })
		const ok = await call('', 'POST', '/auth/phone-number/verify', { phoneNumber: phone, code: '123456' })
		expect(ok.status).toBe(200)
		const cookie = ok.headers
			.getSetCookie()
			.map(c => c.split(';')[0])
			.join('; ')
		await call(cookie, 'PATCH', '/me', { name })
		return cookie
	}
	let a = ''
	let b = ''

	beforeAll(async () => {
		base = await createTestDatabase('api')
		await base.migrate()
		const key = Buffer.alloc(32, 7).toString('base64')
		const env = loadEnv({
			NODE_ENV: 'test',
			DATABASE_URL: base.url,
			WEB_URL: WEB,
			BETTER_AUTH_SECRET: 'x'.repeat(40),
			SEAL_KEYS: `k1:${key}`,
		})
		deps = createDeps(env, {
			db: base.db,
			claude: async request => {
				requests.push(structuredClone(request))
				const next = replies.shift()
				if (!next) throw new Error('no reply')
				return next as never
			},
		})
		app = createApp(deps)
		a = await signIn('+972552345631', 'נועה')
		b = await signIn('+972542345632', 'דן')
	})
	afterAll(async () => base?.drop())

	test('nothing without a session, nothing from another site', async () => {
		for (const path of [
			'/me',
			'/overview',
			'/transactions',
			'/connections',
			'/household',
			'/ai',
			'/shopping/list',
			'/me/backup',
		])
			expect((await call('', 'GET', path)).status).toBe(401)
		expect((await call(a, 'POST', '/me/demo', undefined, { origin: 'https://evil.example' })).status).toBe(403)
		expect((await call(a, 'POST', '/me/demo', undefined, { 'sec-fetch-site': 'cross-site' })).status).toBe(403)
	})

	test('accounts, sign-ins, devices and AI conversations are deleted only by their owner', async () => {
		const id = `acc_${'1'.repeat(22)}`
		for (const path of [`/accounts/${id}`, '/me/sessions', '/ai', `/me/devices/${id}`])
			expect([path, (await call('', 'DELETE', path)).status]).toEqual([path, 401])
		expect((await call('', 'GET', '/me/sessions')).status).toBe(401)
		const [meA, meB] = [(await call(a, 'GET', '/me')).data, (await call(b, 'GET', '/me')).data]

		// An account written by hand, with what is in it; not another person's, and not one a bank reports.
		const { data: made } = await call(a, 'POST', '/accounts', { kind: 'savings', name: 'חיסכון', balance: 100 })
		const names = async () => (await call(a, 'GET', '/accounts')).data.map((r: { name: string }) => r.name)
		expect((await call(b, 'DELETE', `/accounts/${made.id}`)).status).toBe(404)
		expect(await names()).toContain('חיסכון')
		const [bank] = await base.db
			.insert(connections)
			.values({ userId: meA.id, company: 'hapoalim', sealed: 'x' } as never)
			.returning()
		const [reported] = await base.db
			.insert(bankAccounts)
			.values({ userId: meA.id, connectionId: bank?.id ?? '', kind: 'bank', name: 'פועלים', externalKey: 'k' })
			.returning()
		expect((await call(a, 'DELETE', `/accounts/${reported?.id}`)).status).toBe(404)
		expect(await names()).toContain('פועלים')
		await base.db.delete(bankAccounts).where(eq(bankAccounts.id, reported?.id ?? ''))
		await base.db.delete(connections).where(eq(connections.id, bank?.id ?? ''))
		expect((await call(a, 'DELETE', `/accounts/${made.id}`)).status).toBe(200)
		expect(await names()).not.toContain('חיסכון')

		// Sign-ins: each sees their own, without the token, and signs out only their own.
		const second = await signIn('+972552345631', 'נועה')
		const list = await call(a, 'GET', '/me/sessions')
		expect(list.data.filter((s: { here: boolean }) => s.here).length).toBe(1)
		const stored = await base.db.select().from(sessions)
		for (const row of stored) expect(JSON.stringify(list.data)).not.toContain(row.token)
		const owners = new Set(
			list.data.map((s: { id: string }) => stored.find(row => row.id === s.id)?.userId as string | undefined),
		)
		expect([...owners]).toEqual([meA.id])
		const other = (await call(second, 'GET', '/me/sessions')).data.find((s: { here: boolean }) => s.here)
		expect((await call(b, 'DELETE', `/me/sessions?id=${other.id}`)).data).toEqual({ count: 0 })
		expect((await call(b, 'DELETE', '/me/sessions')).data).toEqual({ count: 0 })
		expect((await call(second, 'GET', '/me')).status).toBe(200)
		expect((await call(a, 'DELETE', `/me/sessions?id=${other.id}`)).data).toEqual({ count: 1 })
		expect((await call(second, 'GET', '/me')).status).toBe(401)
		const third = await signIn('+972552345631', 'נועה')
		await call(a, 'DELETE', '/me/sessions')
		expect((await call(third, 'GET', '/me')).status).toBe(401)
		expect((await call(a, 'GET', '/me')).status).toBe(200)
		expect((await call(b, 'GET', '/me')).status).toBe(200)

		// A device that gets notifications.
		const [device] = await base.db
			.insert(pushDevices)
			.values({ userId: meA.id, endpoint: 'https://fcm.googleapis.com/x', p256dh: 'p', auth: 'a' })
			.returning()
		expect((await call(b, 'GET', '/me/devices')).data).toEqual([])
		await call(b, 'DELETE', `/me/devices/${device?.id}`)
		await call(b, 'POST', '/me/devices/forget', { endpoint: device?.endpoint })
		expect((await call(a, 'GET', '/me/devices')).data.length).toBe(1)
		expect((await call(a, 'DELETE', `/me/devices/${device?.id}`)).status).toBe(200)
		expect((await call(a, 'GET', '/me/devices')).data).toEqual([])

		// Conversations with the money manager.
		for (const userId of [meA.id, meB.id])
			await base.db
				.insert(aiMessages)
				.values({ userId, threadId: 't', role: 'user', content: 'x', text: 'x', createdAt: new Date() })
		await call(b, 'DELETE', '/ai')
		expect((await base.db.select().from(aiMessages)).map(m => m.userId)).toEqual([meA.id])
		expect((await call(a, 'GET', '/ai')).data.messages.length).toBe(1)
		await call(a, 'DELETE', '/ai')
		expect((await base.db.select().from(aiMessages)).length).toBe(0)
	})

	test('demo: automatic payments, income kinds, the month', async () => {
		expect((await call(a, 'POST', '/me/demo')).status).toBe(200)
		const { data: o } = await call(a, 'GET', '/overview')
		expect(o.automaticCount).toBeGreaterThan(5)
		expect(o.income.typical).toBeGreaterThan(0)
		expect(o.line.length).toBeGreaterThan(0)
		const { data: r } = await call(a, 'GET', '/recurring')
		expect(r.items.some((i: { cadence: string }) => i.cadence === 'yearly')).toBe(true)
		const { data: page } = await call(a, 'GET', '/transactions?show=income')
		expect(page.rows.length).toBeGreaterThan(0)
		for (const path of [
			'/budgets',
			'/goals',
			'/alerts',
			'/trends?months=12',
			'/accounts',
			`/calendar?month=${today().slice(0, 7)}`,
			'/me/log',
			'/me/export.csv',
			'/companies',
		])
			expect([path, (await call(a, 'GET', path)).status]).toEqual([path, 200])
		const what = await call(a, 'POST', '/what-if', { once: -100_000 })
		expect(what.data.after.left).toBe(what.data.before.left - 100_000)
	})

	test('an answer about a payer is remembered for the past and the future', async () => {
		const { data } = await call(a, 'GET', '/transactions?show=income')
		const { data: tx } = await call(a, 'GET', `/transactions/${data.rows[0].id}`)
		await call(a, 'POST', '/payers', { merchantKey: tx.merchantKey, incomeKind: 'self_employed' })
		const after = await base.db.select().from(transactions).where(eq(transactions.merchantKey, tx.merchantKey))
		expect(after.every(t => t.incomeKind === 'self_employed')).toBe(true)
	})

	test('one person never reaches another person’s things', async () => {
		const { data } = await call(a, 'GET', '/transactions')
		const id = data.rows[0].id
		expect((await call(b, 'GET', `/transactions/${id}`)).status).toBe(404)
		expect((await call(b, 'PATCH', `/transactions/${id}`, { category: 'home' })).status).toBe(404)
		expect((await call(b, 'POST', `/transactions/${id}/comments`, { text: 'x' })).status).toBe(404)
		const { data: r } = await call(a, 'GET', '/recurring')
		expect((await call(b, 'PATCH', `/recurring/${r.items[0].id}`, { status: 'dismissed' })).status).toBe(404)
		const { data: accounts } = await call(a, 'GET', '/accounts')
		expect((await call(b, 'PATCH', `/accounts/${accounts[0].id}`, { visibility: 'shared' })).status).toBe(404)
		const { data: g } = await call(a, 'GET', '/goals')
		expect((await call(b, 'POST', `/goals/${g.goals[0].id}/deposits`, { amount: 100 })).status).toBe(404)
	})

	test('household: only what was shared is seen, and the split adds up', async () => {
		await call(a, 'POST', '/household', { name: 'הבית' })
		const { data: invite } = await call(a, 'POST', '/household/invite')
		const token = invite.url.split('/').pop()
		expect((await call('', 'GET', `/invites/${token}`)).data.from).toBe('נועה')
		expect((await call(b, 'POST', `/invites/${token}/accept`)).status).toBe(200)
		expect((await call(b, 'POST', `/invites/${token}/accept`)).status).toBe(404)
		const { data } = await call(a, 'GET', '/transactions?show=expense')
		const [shared, hidden] = data.rows
		const before = (await call(b, 'GET', '/household')).data.household
		await call(a, 'PATCH', `/transactions/${shared.id}`, { shared: true })
		const after = (await call(b, 'GET', '/household')).data.household
		const net = (h: typeof after, name: string) => h.members.find((m: { name: string }) => m.name === name).net
		expect(net(after, 'נועה') + net(after, 'דן')).toBe(0)
		expect(Math.abs(net(after, 'נועה') - net(before, 'נועה') - -shared.amount / 2)).toBeLessThanOrEqual(1)
		expect((await call(b, 'GET', `/transactions/${shared.id}`)).data.merchant.visits).toBe(0)
		expect((await call(b, 'GET', `/transactions/${hidden.id}`)).status).toBe(404)
		await call(b, 'POST', `/transactions/${shared.id}/comments`, { text: 'מה זה?' })
		expect((await call(a, 'GET', '/alerts')).data[0].body).toBe('מה זה?')
		expect((await call(b, 'PATCH', `/transactions/${shared.id}`, { shared: false })).status).toBe(404)
	})

	test('groups: a receipt by item', async () => {
		const { data: made } = await call(a, 'POST', '/groups', { name: 'טיול', people: ['רון'] })
		const { data: g } = await call(a, 'GET', `/groups/${made.id}`)
		const [me, ron] = g.members
		await call(a, 'POST', `/groups/${made.id}/expenses`, {
			name: 'ארוחה',
			amount: 11_000,
			payerId: me.id,
			who: [],
			items: [
				{ name: 'פיצה', price: 6_000, who: [ron.id] },
				{ name: 'סלט', price: 4_000, who: [me.id] },
			],
		})
		const { data: after } = await call(a, 'GET', `/groups/${made.id}`)
		expect(after.transfers).toEqual([{ from: ron.id, to: me.id, amount: 6_600 }])
		expect((await call(b, 'GET', `/groups/${made.id}`)).status).toBe(404)
	})

	test('bank login: sealed, never returned, wrong details stop at once', async () => {
		const bad = await call(a, 'POST', '/connections', { company: 'leumi', credentials: { username: 'u' } })
		expect(bad.status).toBe(422)
		const { data } = await call(a, 'POST', '/connections', {
			company: 'leumi',
			credentials: { username: 'user-1', password: 'secret-pass' },
		})
		const [row] = await base.db.select().from(connections).where(eq(connections.id, data.id))
		expect(JSON.stringify(row)).not.toContain('secret-pass')
		expect(JSON.stringify((await call(a, 'GET', '/connections')).data)).not.toContain('user-1')
		const day = today()
		const result = (list: [string, number, string][]): ScrapeResult => ({
			success: true,
			accounts: [
				{
					accountNumber: '12-345-6789',
					balance: 5000,
					txns: list.map(([description, chargedAmount, date]) => ({
						type: 'normal',
						date: `${date}T10:00:00.000Z`,
						processedDate: `${date}T10:00:00.000Z`,
						originalAmount: chargedAmount,
						originalCurrency: 'ILS',
						chargedAmount,
						description,
						status: 'completed',
					})),
				},
			],
		})
		let seen: Record<string, string> = {}
		const sync = async (value: ScrapeResult) => {
			const [current] = await base.db.select().from(connections).where(eq(connections.id, data.id))
			if (current)
				await runSync(
					{
						db: base.db,
						secrets: deps.secrets,
						logger: deps.logger,
						scrape: async input => {
							seen = input.credentials
							return value
						},
					},
					current,
				)
		}
		const two = result([
			['קפה גרג', -14, addDays(day, -2)],
			['קפה גרג', -14, addDays(day, -2)],
		])
		await sync(two)
		await sync(two)
		expect(seen.password).toBe('secret-pass')
		const [account] = await base.db.select().from(bankAccounts).where(eq(bankAccounts.connectionId, data.id))
		expect(account?.number).toBe('6789')
		expect(
			(
				await base.db
					.select()
					.from(transactions)
					.where(eq(transactions.accountId, account?.id ?? ''))
			).length,
		).toBe(2)
		await sync({ success: false, errorType: 'INVALID_PASSWORD', accounts: [] })
		const [failed] = await base.db.select().from(connections).where(eq(connections.id, data.id))
		expect([failed?.status, failed?.nextSyncAt]).toEqual(['bad_credentials', null])
		expect((await call(a, 'POST', `/connections/${data.id}/sync`)).status).toBe(422)
		expect((await call(b, 'DELETE', `/connections/${data.id}`)).status).toBe(404)
		await call(a, 'DELETE', `/connections/${data.id}?keep=true`)
		expect(
			(
				await base.db
					.select()
					.from(transactions)
					.where(eq(transactions.accountId, account?.id ?? ''))
			).length,
		).toBe(2)
	})

	test('Apple Pay note steps aside for the card charge', async () => {
		const { data } = await call(b, 'POST', '/me/intake')
		const send = (token: string, amount: string) =>
			call('', 'POST', '/intake/apple-pay', { amount, merchant: 'AM:PM' }, { authorization: `Bearer ${token}` })
		expect((await send('yitra_in_wrongwrongwrongwrong', '10')).status).toBe(401)
		expect((await send(data.token, '₪42.90')).status).toBe(200)
		const [me] = await base.db.select().from(users).where(eq(users.phoneNumber, '+972542345632'))
		const userId = me?.id ?? ''
		const [card] = await base.db
			.insert(bankAccounts)
			.values({ userId, kind: 'card', name: 'כרטיס', externalKey: 'c' })
			.returning()
		await base.db.insert(transactions).values({
			userId,
			accountId: card?.id ?? '',
			externalKey: 'x',
			bookedOn: today(),
			chargedOn: today(),
			amount: -4_290,
			description: 'AM:PM דיזנגוף',
			merchantKey: 'am pm דיזנגוף',
			category: 'groceries',
			kind: 'expense',
		})
		await refreshPerson(base.db, userId)
		const { data: page } = await call(b, 'GET', '/transactions?q=AM')
		expect(page.rows.map((r: { source: string }) => r.source)).toEqual(['bank'])
	})

	test('backup and restore: nothing doubles, junk is refused', async () => {
		const { data: backup } = await call(b, 'GET', '/me/backup')
		expect(JSON.stringify(backup)).not.toContain('sealed')
		expect((await call(b, 'POST', '/me/restore', backup)).data.transactions).toBe(0)
		expect((await call(b, 'POST', '/me/restore', { format: 'x' })).status).toBe(422)
		expect(
			(await call(b, 'POST', '/me/restore', { ...backup, transactions: [{ accountId: backup.accounts[0].id }] }))
				.status,
		).toBe(422)
	})

	test('money manager: off until agreed, acts through tools, history goes back unchanged', async () => {
		expect((await call(a, 'POST', '/ai/ask', { question: 'היי' })).data.error.code).toBe('AI_OFF')
		await call(a, 'PATCH', '/me', { aiEnabled: true })
		const thinking = { type: 'thinking', thinking: '', signature: 'sig' }
		replies = [
			{
				stop_reason: 'tool_use',
				content: [
					thinking,
					{ type: 'tool_use', id: 't1', name: 'create_goal', input: { name: 'מחשב', target: 5000 } },
					{ type: 'tool_use', id: 't2', name: 'create_goal', input: { name: 'x', target: 'y' } },
				],
			},
			{ stop_reason: 'end_turn', content: [thinking, { type: 'text', text: 'יצרתי יעד.' }] },
			{ stop_reason: 'end_turn', content: [{ type: 'text', text: 'בבקשה.' }] },
		]
		const wait = async () => {
			for (let i = 0; i < 50; i++) {
				const { data } = await call(a, 'GET', '/ai')
				if (!data.waiting) return data
				await Bun.sleep(20)
			}
		}
		await call(a, 'POST', '/ai/ask', { question: 'תיצור יעד למחשב' })
		expect((await wait()).messages.map((m: { text: string }) => m.text)).toEqual(['תיצור יעד למחשב', 'יצרתי יעד.'])
		expect(
			(await call(a, 'GET', '/goals')).data.goals.some(
				(g: { name: string; target: number }) => g.name === 'מחשב' && g.target === 500_000,
			),
		).toBe(true)
		await call(a, 'POST', '/ai/ask', { question: 'תודה' })
		await wait()
		const [, second, third] = requests
		expect(third?.messages.slice(0, second?.messages.length)).toEqual(second?.messages as never)
		expect(third?.system).toBe(second?.system as string)
		expect(JSON.stringify(second?.messages[2])).toContain('is_error')
	})

	test('the review reports at most three things and leaves chosen categories', async () => {
		const [me] = await base.db.select().from(users).where(eq(users.phoneNumber, '+972552345631'))
		if (!me) throw new Error('no user')
		const [mine] = await base.db.select().from(transactions).where(eq(transactions.userId, me.id)).limit(1)
		await base.db
			.update(transactions)
			.set({ category: 'health', categoryBy: 'user' })
			.where(eq(transactions.id, mine?.id ?? ''))
		replies = [
			{
				stop_reason: 'tool_use',
				content: [
					...[1, 2, 3, 4].map(n => ({
						type: 'tool_use',
						id: `r${n}`,
						name: 'report',
						input: { title: `דבר ${n}`, body: 'טקסט', urgent: false },
					})),
					{ type: 'tool_use', id: 's', name: 'set_category', input: { transaction_id: mine?.id, category: 'home' } },
					{ type: 'tool_use', id: 'g', name: 'create_goal', input: { name: 'z', target: 1 } },
				],
			},
			{ stop_reason: 'end_turn', content: [{ type: 'text', text: 'done' }] },
		]
		if (!deps.claude) throw new Error('no claude')
		expect(await review({ db: base.db, claude: deps.claude, logger: deps.logger }, me)).toBe(3)
		const [after] = await base.db
			.select()
			.from(transactions)
			.where(eq(transactions.id, mine?.id ?? ''))
		expect(after?.category).toBe('health')
		expect((await call(a, 'GET', '/goals')).data.goals.some((g: { name: string }) => g.name === 'z')).toBe(false)
	})

	test('MCP asks for a token, and discovery is open', async () => {
		const refused = await call('', 'POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' })
		expect(refused.status).toBe(401)
		expect(refused.headers.get('www-authenticate')).toContain('oauth-protected-resource')
		expect((await call('', 'GET', '/.well-known/oauth-authorization-server')).data.registration_endpoint).toContain(
			'/api/auth/oauth2/register',
		)
	})

	test('the consent page names a site only when the code really goes to one', async () => {
		const shown = async (redirect: string) => {
			const app = await call('', 'POST', '/auth/oauth2/register', {
				client_name: 'Claude',
				redirect_uris: [redirect],
				token_endpoint_auth_method: 'none',
			})
			const query = new URLSearchParams({
				response_type: 'code',
				client_id: app.data.client_id,
				redirect_uri: redirect,
				code_challenge: 'a'.repeat(43),
				code_challenge_method: 'S256',
			})
			const sent = await call(b, 'GET', `/auth/oauth2/authorize?${query}`)
			const to = new URL(sent.headers.get('location') ?? sent.data.url, WEB)
			expect(to.pathname).toBe('/oauth/consent')
			const { data } = await call(b, 'GET', `/oauth/request?q=${encodeURIComponent(to.search.slice(1))}`)
			return data.app.redirectHost
		}
		expect(await shown('https://claude.ai/cb')).toBe('claude.ai')
		expect(await shown('evil://claude.ai/cb')).toBe('evil://')
		expect(await shown('http://127.0.0.1:3000/cb')).toBe('http://127.0.0.1:3000')
	})

	test('deleting a person keeps the household for the other', async () => {
		expect((await call(a, 'POST', '/me/delete', { phone: '0509999999' })).status).toBe(422)
		expect((await call(a, 'POST', '/me/delete', { phone: '055-234-5631' })).status).toBe(200)
		expect((await call(a, 'GET', '/me')).status).toBe(401)
		const { data } = await call(b, 'GET', '/household')
		expect(data.household.members.map((m: { name: string }) => m.name)).toEqual(['דן'])
		expect(data.household.mine).toBe(true)
		expect((await base.db.select().from(profiles)).length).toBe(1)
		await addAlerts(base.db, data.household.members[0].id, [])
	})
})
