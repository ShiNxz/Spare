import { describe, expect, test } from 'bun:test'
import {
	addMonths,
	balances,
	budgetLines,
	categorize,
	compareBasket,
	currencyOf,
	cycleOf,
	demoTransactions,
	detectRecurring,
	dueDays,
	findAlerts,
	forecast,
	goalPlan,
	incomeKindOf,
	isPushEndpoint,
	kindOf,
	merchantKeyOf,
	previousCycle,
	setAsidePerMonth,
	settle,
	similarMerchants,
	splitByWeights,
	splitReceipt,
	sumOf,
	type Tx,
	UNKNOWN_CURRENCY,
} from './index'

const TODAY = '2026-12-22'
let n = 0
const tx = (over: Partial<Tx> & { bookedOn: string; amount: number; description: string }): Tx => ({
	id: `t${++n}`,
	accountId: 'bank',
	accountKind: 'bank',
	chargedOn: over.bookedOn,
	merchantKey: merchantKeyOf(over.description),
	category: categorize(over.description, over.amount),
	kind: over.amount > 0 ? 'income' : 'expense',
	incomeKind: over.amount > 0 ? incomeKindOf(over.description) : null,
	installmentNumber: null,
	installmentTotal: null,
	...over,
})
const demo = (today = TODAY): Tx[] =>
	demoTransactions(today).map(d =>
		tx({
			bookedOn: d.on,
			chargedOn: d.chargedOn,
			amount: d.amount,
			description: d.description,
			accountId: d.account,
			accountKind: d.account,
			installmentNumber: d.installment?.[0] ?? null,
			installmentTotal: d.installment?.[1] ?? null,
		}),
	)

describe('dates', () => {
	test('a month that starts on the 10th, and short months', () => {
		expect(cycleOf('2026-12-22', 10)).toEqual({ start: '2026-12-10', end: '2027-01-09' })
		expect(cycleOf('2026-12-09', 10)).toEqual({ start: '2026-11-10', end: '2026-12-09' })
		expect(cycleOf('2026-02-28', 31)).toEqual({ start: '2026-02-28', end: '2026-03-30' })
		expect(previousCycle(cycleOf('2026-03-31', 31), 31)).toEqual({ start: '2026-02-28', end: '2026-03-30' })
		expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
	})
})

describe('categories', () => {
	test('merchant keys ignore branch numbers and suffixes', () => {
		expect(merchantKeyOf('שופרסל דיל 0123 בע"מ')).toBe(merchantKeyOf('שופרסל דיל 77'))
		expect(merchantKeyOf('NETFLIX.COM')).toBe('netflix')
	})
	test('a card bill counts only when no card is linked', () => {
		const line = { description: 'ישראכרט חיוב חודשי', amount: -500_000, accountKind: 'bank' as const }
		expect(kindOf({ ...line, hasLinkedCard: true })).toBe('card_payment')
		expect(kindOf({ ...line, hasLinkedCard: false })).toBe('expense')
	})
	test('income kinds', () => {
		expect(incomeKindOf('משכורת - אופק')).toBe('salary')
		expect(incomeKindOf('סליקה payme')).toBe('self_employed')
		expect(incomeKindOf('ביטוח לאומי קצבת ילדים')).toBe('allowance')
		expect(incomeKindOf('העברה מדני')).toBeNull()
	})
})

describe('recurring', () => {
	const found = detectRecurring(demo(), TODAY)
	const by = (name: string) => found.filter(r => r.name.includes(name))
	test('finds the monthly ones with their day', () => {
		expect(by('שכר דירה')[0]).toMatchObject({
			cadence: 'monthly',
			amount: -520_000,
			dayOfMonth: 1,
			nextOn: '2027-01-01',
			variable: false,
		})
		expect(by('משכורת')[0]).toMatchObject({ cadence: 'monthly', amount: 1_485_000, incomeKind: 'salary' })
	})
	test('two subscriptions at one merchant are two items', () => {
		expect(
			by('APPLE')
				.map(r => r.amount)
				.sort((a, b) => b - a),
		).toEqual([-1190, -3990])
	})
	test('bimonthly bills, a changing amount, and a yearly one', () => {
		expect(by('ארנונה')[0]).toMatchObject({ cadence: 'bimonthly' })
		expect(by('חברת החשמל')[0]).toMatchObject({ cadence: 'bimonthly', variable: true })
		expect(by('ביטוח רכב')[0]).toMatchObject({ cadence: 'yearly', seen: 1, confidence: 0.5 })
	})
	test('installments say when they end', () => {
		expect(by('מחסני חשמל')[0]).toMatchObject({ cadence: 'installments', seen: 7, endsOn: '2027-05-10' })
	})
	test('groceries, fuel and coffee are not automatic', () => {
		for (const name of ['שופרסל', 'רמי לוי', 'סונול', 'פז', 'וולט', 'ארומה', 'דקטלון']) expect(by(name)).toEqual([])
	})
	test('a cancelled subscription ends', () => {
		const list = ['2026-03-04', '2026-04-04', '2026-05-04', '2026-06-04'].map(bookedOn =>
			tx({ bookedOn, amount: -4990, description: 'DISNEY PLUS' }),
		)
		expect(detectRecurring(list, TODAY)[0]?.status).toBe('ended')
	})
	test('one skipped month does not break a monthly series', () => {
		const list = ['2026-07-04', '2026-08-04', '2026-10-04', '2026-11-04', '2026-12-04'].map(bookedOn =>
			tx({ bookedOn, amount: -4990, description: 'HBO MAX' }),
		)
		expect(detectRecurring(list, TODAY)[0]).toMatchObject({ cadence: 'monthly', nextOn: '2027-01-04' })
	})
	test('due days stop at the last installment', () => {
		expect(
			dueDays(
				{ nextOn: '2027-01-10', cadence: 'installments', dayOfMonth: 10, endsOn: '2027-02-10' },
				'2026-12-22',
				'2027-12-31',
			),
		).toEqual(['2027-01-10', '2027-02-10'])
	})
})

describe('forecast', () => {
	const txs = demo()
	const recurring = detectRecurring(txs, TODAY)
	const cycle = cycleOf(TODAY, 1)
	const result = forecast({ today: TODAY, cycle, txs, recurring, balance: 850_000 })
	test('left is everything received less everything spent and still expected', () => {
		expect(result.left).toBe(
			result.received +
				result.spent +
				sumOf(result.expectedIncome.map(d => d.amount)) +
				sumOf(result.expectedBills.map(d => d.amount)) +
				result.everyday,
		)
		expect(result.everyday).toBeLessThan(0)
		expect(result.line).toHaveLength(10)
	})
	test('nothing already paid this month is expected again', () => {
		expect(result.expectedBills.map(b => b.name)).not.toContain('NETFLIX.COM')
		expect(result.expectedBills.map(b => b.name)).not.toContain('הוראת קבע שכר דירה')
	})
	test('early in the month the salary and rent of that month are already in', () => {
		const early = demo('2026-12-04')
		const f = forecast({
			today: '2026-12-04',
			cycle: cycleOf('2026-12-04', 1),
			txs: early,
			recurring: detectRecurring(early, '2026-12-04'),
			balance: 0,
		})
		expect(f.received).toBe(1_485_000)
		expect(f.expectedBills.map(b => b.name)).toContain('SPOTIFY')
		expect(f.cardBills[0]?.on).toBe('2026-12-10')
	})
	test('what if', () => {
		const more = forecast({
			today: TODAY,
			cycle,
			txs,
			recurring,
			balance: 850_000,
			extra: [{ on: '2026-12-25', amount: -100_000 }],
		})
		expect(more.left).toBe(result.left - 100_000)
		expect(more.line.at(-1)?.balance).toBe((result.line.at(-1)?.balance ?? 0) - 100_000)
	})
	test('money aside for a yearly payment', () => {
		expect(setAsidePerMonth(-120_000, '2027-06-22', TODAY)).toBe(20_000)
	})
	test('budget: surplus moves on, and a fixed bill is not a pace', () => {
		const list = [
			tx({ bookedOn: '2026-11-05', amount: -30_000, description: 'שופרסל' }),
			tx({ bookedOn: '2026-12-01', amount: -40_000, description: 'שופרסל' }),
			tx({ bookedOn: '2026-12-01', amount: -520_000, description: 'שכר דירה' }),
		]
		const lines = budgetLines({
			budgets: [
				{ category: 'groceries', amount: 50_000, rollover: true },
				{ category: 'home', amount: 520_000, rollover: false },
			],
			txs: list,
			cycle: cycleOf('2026-12-04', 1),
			previous: cycleOf('2026-11-04', 1),
			today: '2026-12-04',
			fixedMerchants: new Set([merchantKeyOf('שכר דירה')]),
		})
		expect(lines[0]).toMatchObject({ limit: 70_000, carried: 20_000, spent: 40_000, state: 'fast' })
		expect(lines[1]).toMatchObject({ state: 'ok', projected: 520_000 })
	})
})

describe('alerts', () => {
	const txs = demo()
	const recurring = detectRecurring(txs, TODAY)
	const cycle = cycleOf(TODAY, 1)
	const alerts = findAlerts({
		today: TODAY,
		cycle,
		txs,
		recurring,
		forecast: forecast({ today: TODAY, cycle, txs, recurring, balance: -100 }),
		budgets: [],
		floor: 0,
		refundsExpected: [{ txId: 'x', name: 'זארה', amount: 12_000, since: '2026-12-01' }],
		since: '2026-12-01',
		historyFrom: '2025-11-01',
	})
	const kinds = alerts.map(a => a.kind)
	test('a double charge, a refund that did not come and an overdraft', () => {
		expect(kinds.filter(k => k === 'duplicate')).toHaveLength(1)
		expect(kinds).toContain('refund_missing')
		expect(kinds).toContain('overdraft')
	})
	test('a subscription that went up is told once, with both prices', () => {
		const list = ['2026-08-03', '2026-09-03', '2026-10-03', '2026-11-03'].map(bookedOn =>
			tx({ bookedOn, amount: -5_490, description: 'NETFLIX.COM' }),
		)
		list.push(tx({ bookedOn: '2026-12-03', amount: -6_990, description: 'NETFLIX.COM' }))
		const found = findAlerts({
			today: TODAY,
			cycle,
			txs: list,
			recurring: detectRecurring(list, TODAY),
			forecast: null,
			budgets: [],
			floor: 0,
			refundsExpected: [],
			since: '2026-12-01',
			historyFrom: '2026-01-01',
		})
		expect(found.map(a => a.kind)).toEqual(['price_up'])
		expect(found[0]?.body).toContain('₪54.90')
	})
	test('thousands of equal charges at one shop are a few alerts, not thousands', () => {
		const list = Array.from({ length: 5_000 }, (_, i) =>
			tx({ id: `t${String(i).padStart(5, '0')}`, bookedOn: '2026-12-03', amount: -15_000, description: 'חנות' }),
		)
		const found = findAlerts({
			today: TODAY,
			cycle,
			txs: list,
			recurring: [],
			forecast: null,
			budgets: [],
			floor: 0,
			refundsExpected: [],
			since: '2026-12-01',
			historyFrom: '2026-12-01',
		})
		expect(found.map(a => a.key)).toEqual(['dup:t00001', 'dup:t00002', 'dup:t00003'])
	})
	test('keys are unique', () => expect(new Set(alerts.map(a => a.key)).size).toBe(alerts.length))
})

describe('split', () => {
	test('whole agorot, exact totals, both signs', () => {
		expect(splitByWeights(1000, [1, 1, 1])).toEqual([334, 333, 333])
		expect(sumOf(splitByWeights(-1001, [60, 40]))).toBe(-1001)
	})
	test('who owes whom', () => {
		const members = [
			{ id: 'a', weight: 60 },
			{ id: 'b', weight: 40 },
		]
		const net = balances(members, [
			{ payer: 'a', amount: 10_000 },
			{ payer: 'b', amount: 5_000, parts: { a: 5_000 } },
		])
		expect(net).toEqual({ a: -1_000, b: 1_000 })
		expect(settle(net)).toEqual([{ from: 'a', to: 'b', amount: 1_000 }])
		expect(balances(members, [{ payer: 'a', amount: 10_000 }], [{ from: 'b', to: 'a', amount: 4_000 }])).toEqual({
			a: 0,
			b: 0,
		})
	})
	test('a receipt by item, with the tip by share', () => {
		expect(
			splitReceipt(22_000, [
				{ price: 8_000, who: ['a'] },
				{ price: 12_000, who: ['a', 'b'] },
			]),
		).toEqual({ a: 15_400, b: 6_600 })
	})
})

describe('basket', () => {
	const items = [
		{ id: '1', barcode: 'milk', qty: 2 },
		{ id: '2', barcode: 'bread', qty: 1 },
		{ id: '3', barcode: 'gold', qty: 1 },
	]
	const stores = [
		{
			id: 'near',
			km: 0.5,
			prices: new Map([
				['milk', 700],
				['bread', 900],
			]),
		},
		{
			id: 'far',
			km: 20,
			prices: new Map([
				['milk', 600],
				['bread', 800],
			]),
		},
		{ id: 'half', km: 0.1, prices: new Map([['milk', 100]]) },
	]
	test('cheapest is not always worth the drive, and a half-empty branch never wins', () => {
		const r = compareBasket(items, stores)
		expect(r).toMatchObject({ cheapest: 'far', nearest: 'near', recommended: 'near' })
		expect(r.quotes.find(q => q.storeId === 'far')?.total).toBe(2_000)
	})
})

test('a written amount says its currency, and no mark means shekels', () => {
	for (const [text, currency] of [
		['₪42.90', 'ILS'],
		['42.90', 'ILS'],
		['1,234 NIS', 'ILS'],
		['12 ש״ח', 'ILS'],
		['$12.99', 'USD'],
		['12,50€', 'EUR'],
		['CHF 20.00', 'CHF'],
		['kr 90', UNKNOWN_CURRENCY],
		['C$20.00', 'CAD'],
		['CA$ 20', 'CAD'],
		['A$5', 'AUD'],
		['HK$100', 'HKD'],
		['NZ$7', 'NZD'],
		['US$7', 'USD'],
		['$20.00 CAD', 'CAD'],
		['T$20', UNKNOWN_CURRENCY],
		['₪42.90 ש״ח', 'ILS'],
	] as const)
		expect([text, currencyOf(text)]).toEqual([text, currency])
})

test('similar names of one place, and different places', () => {
	const similar = (a: string, b: string) => similarMerchants(merchantKeyOf(a), merchantKeyOf(b))
	expect(similar('ועד בית', 'ועד בית הרצל 12')).toBe(true)
	expect(similar('חברת חשמל', 'חברת החשמל לישראל בע"מ')).toBe(true)
	expect(similar('AM:PM דיזנגוף', 'ampm')).toBe(true)
	expect(similar('רמי לוי סלולר', 'רמי לוי שיווק השקמה')).toBe(false)
	expect(similar('בר', 'ברק מוסך')).toBe(false)
	expect(similar('זארה', 'קסטרו')).toBe(false)
})

test('a goal too far to have a day has none', () => {
	const goal = { target: 1_000_000_000, saved: 0, monthly: 1, dueOn: null }
	expect(goalPlan(goal, TODAY).readyOn).toBeNull()
	expect(goalPlan({ ...goal, target: 1200 }, TODAY).readyOn).toBe('2126-12-22')
	expect(goalPlan({ ...goal, target: 1201 }, TODAY).readyOn).toBeNull()
})

test('a push address is a plain name of a browser’s push service', () => {
	for (const url of ['https://fcm.googleapis.com/fcm/send/x', 'https://web.push.apple.com/x'])
		expect([url, isPushEndpoint(url)]).toEqual([url, true])
	for (const url of [
		"https://169.254.169.254'.push.apple.com/x",
		'https://a_b.push.apple.com/x',
		'https://me@web.push.apple.com/x',
		'https://web.push.apple.com:8443/x',
		'http://web.push.apple.com/x',
		'https://push.apple.com.evil.example/x',
	])
		expect([url, isPushEndpoint(url)]).toEqual([url, false])
})
