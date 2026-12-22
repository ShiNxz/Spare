/** What the app knows about a person's money: loading, the monthly picture, and running the rules after new data. */
import {
	addDays,
	addMonths,
	budgetLines,
	chargesOf,
	categorize,
	currencyOf,
	type Category,
	type Cycle,
	cycleOf,
	dayOfMonth,
	type Day,
	daysBetween,
	detectRecurring,
	everydayPerDay,
	findAlerts,
	forecast,
	formatIls,
	goalPlan,
	incomeKindOf,
	inCycle,
	isTransferText,
	median,
	merchantKeyOf,
	monthlyShare,
	netSpend,
	nextAfter,
	type NewAlert,
	placeOf,
	previousCycle,
	type Recurring,
	setAsidePerMonth,
	similarMerchants,
	steadyIncome,
	sumOf,
	today as todayIs,
	type Tx,
	countsOn,
} from 'core'
import {
	alerts,
	and,
	type BankAccount,
	bankAccounts,
	budgets,
	type Database,
	desc,
	eq,
	type Executor,
	gte,
	goalDeposits,
	goals,
	householdMembers,
	households,
	inArray,
	isNull,
	merchantRules,
	ne,
	or,
	profiles,
	type Profile,
	recurrings,
	type RecurringRow,
	sql,
	transactions,
	type TransactionRow,
} from 'db'
import { attachNote, isRefused, releaseNotes, releaseRecurring } from './attach'

export const HISTORY_DAYS = 420

export const profileOf = async (db: Executor, userId: string): Promise<Profile> => {
	const [found] = await db.select().from(profiles).where(eq(profiles.userId, userId))
	if (found) return found
	await db.insert(profiles).values({ userId }).onConflictDoNothing()
	const [made] = await db.select().from(profiles).where(eq(profiles.userId, userId))
	return made as Profile
}

export const toTx = (row: TransactionRow, accounts: ReadonlyMap<string, BankAccount>): Tx => ({
	id: row.id,
	accountId: row.accountId,
	accountKind: accounts.get(row.accountId)?.kind ?? 'bank',
	bookedOn: row.bookedOn,
	chargedOn: row.chargedOn,
	amount: row.amount,
	description: row.description,
	merchantKey: row.merchantKey,
	category: row.category,
	kind: row.kind,
	incomeKind: row.incomeKind,
	installmentNumber: row.installmentNumber,
	installmentTotal: row.installmentTotal,
	pending: row.pending,
})

const toRecurring = (row: RecurringRow): Recurring => ({ ...row })

export interface Book {
	today: Day
	profile: Profile
	accounts: BankAccount[]
	rows: TransactionRow[]
	txs: Tx[]
	recurring: (Recurring & {
		id: string
		status: RecurringRow['status']
		setAside: boolean
		shared: boolean
		decided: boolean
		manual: boolean
		chosen: string[]
		refused: string[]
	})[]
	startDay: number
	cycle: Cycle
	previous: Cycle
	/** Bank and cash money now, null when nothing reports a balance. */
	balance: number | null
}

/** The day the salary usually lands, for a month that starts with it. */
const salaryDay = (txs: readonly Tx[]): number | null => {
	const days = txs.filter(tx => tx.incomeKind === 'salary' && tx.amount > 0).map(tx => dayOfMonth(tx.bookedOn))
	return days.length ? Math.round(median(days.slice(-6))) : null
}

export const loadBook = async (db: Executor, userId: string, today: Day = todayIs()): Promise<Book> => {
	const profile = await profileOf(db, userId)
	const accounts = await db
		.select()
		.from(bankAccounts)
		.where(eq(bankAccounts.userId, userId))
		.orderBy(bankAccounts.createdAt)
	const byId = new Map(accounts.map(a => [a.id, a]))
	const rows = await db
		.select()
		.from(transactions)
		.where(
			and(
				eq(transactions.userId, userId),
				isNull(transactions.matchedId),
				gte(transactions.bookedOn, addDays(today, -HISTORY_DAYS)),
			),
		)
		.orderBy(desc(transactions.bookedOn), desc(transactions.createdAt))
	// 0 is a note whose shekels are not known yet: it says nothing about usual amounts.
	const txs = rows.filter(row => row.amount !== 0).map(row => toTx(row, byId))
	const items = await db
		.select()
		.from(recurrings)
		.where(and(eq(recurrings.userId, userId), isNull(recurrings.matchedId)))
		.orderBy(recurrings.nextOn)
	const startDay =
		profile.monthStart === 'salary' ? (salaryDay([...txs].reverse()) ?? profile.monthStartDay) : profile.monthStartDay
	const cycle = cycleOf(today, startDay)
	const money = accounts.filter(
		a => (a.kind === 'bank' || a.kind === 'cash') && a.balance !== null && a.currency === 'ILS',
	)
	return {
		today,
		profile,
		accounts,
		rows,
		txs,
		recurring: items.map(row => ({
			...toRecurring(row),
			id: row.id,
			status: row.status,
			setAside: row.setAside,
			shared: row.shared,
			decided: row.decided,
			manual: row.manual,
			chosen: row.chosen,
			refused: row.refused,
		})),
		startDay,
		cycle,
		previous: previousCycle(cycle, startDay),
		balance: money.length ? sumOf(money.map(a => a.balance ?? 0)) : null,
	}
}

export const forecastOf = (book: Book, extra?: { on: Day; amount: number }[]) =>
	forecast({
		today: book.today,
		cycle: book.cycle,
		txs: book.txs,
		recurring: book.recurring,
		balance: book.balance,
		...(extra ? { extra } : {}),
	})

export const budgetsOf = async (db: Executor, userId: string, book: Book, bills = forecastOf(book).expectedBills) => {
	const rows = await db.select().from(budgets).where(eq(budgets.userId, userId)).orderBy(budgets.createdAt)
	const lines = budgetLines({
		budgets: rows,
		txs: book.txs,
		cycle: book.cycle,
		previous: book.previous,
		today: book.today,
		bills,
		fixedMerchants: new Set(book.recurring.filter(r => r.status !== 'dismissed').map(r => r.merchantKey)),
	})
	return lines.map((line, i) => ({
		...line,
		category: line.category as Category,
		amount: rows[i]?.amount ?? 0,
		rollover: rows[i]?.rollover ?? false,
	}))
}

/** A usual month in each category, to start a budget from. */
export const usualByCategory = (book: Book): Record<string, number> => {
	const cycles: Cycle[] = []
	let cycle = book.previous
	for (let i = 0; i < 3; i++) {
		cycles.push(cycle)
		cycle = previousCycle(cycle, book.startDay)
	}
	const known = cycles.filter(c => book.txs.some(tx => inCycle(countsOn(tx), c)))
	const out: Record<string, number> = {}
	for (const category of new Set(book.txs.filter(tx => tx.kind === 'expense').map(tx => tx.category))) {
		const totals = known.map(
			c => -netSpend(book.txs.filter(tx => tx.category === category && inCycle(countsOn(tx), c))),
		)
		const usual = Math.round(sumOf(totals) / Math.max(1, totals.length))
		if (usual > 0) out[category] = Math.ceil(usual / 5000) * 5000
	}
	return out
}

export const householdOf = async (db: Executor, userId: string) => {
	const [row] = await db
		.select({ household: households })
		.from(householdMembers)
		.innerJoin(households, eq(households.id, householdMembers.householdId))
		.where(eq(householdMembers.userId, userId))
	return row?.household ?? null
}

export const goalsOf = async (db: Executor, userId: string, book: Pick<Book, 'today'>) => {
	const household = await householdOf(db, userId)
	// Columns are named with their table by hand: here drizzle writes a bare "id", which would be the deposit's own.
	const rows = await db
		.select({
			goal: goals,
			saved:
				sql<number>`coalesce((select sum(${goalDeposits.amount}) from ${goalDeposits} where ${goalDeposits}."goal_id" = ${goals}."id"), 0)`.mapWith(
					Number,
				),
		})
		.from(goals)
		.where(household ? or(eq(goals.userId, userId), eq(goals.householdId, household.id)) : eq(goals.userId, userId))
		.orderBy(goals.createdAt)
	return rows.map(({ goal, saved }) => ({
		...goal,
		createdAt: goal.createdAt.toISOString(),
		saved,
		mine: goal.userId === userId,
		plan: goalPlan({ ...goal, saved }, book.today),
	}))
}

/** Net spending per category, largest first. */
const spendByCategory = (txs: readonly Tx[]) => {
	const all: Record<string, number> = {}
	for (const tx of txs)
		if (tx.kind === 'expense' || tx.kind === 'refund') all[tx.category] = (all[tx.category] ?? 0) - tx.amount
	return Object.entries(all)
		.map(([category, amount]) => ({ category: category as Category, amount }))
		.filter(c => c.amount > 0)
		.sort((a, b) => b.amount - a.amount)
}

/** The bank balance on the past days of this month, worked back from today's. Empty when no balance is known. */
const balanceHistory = (book: Book): { on: Day; balance: number }[] => {
	if (book.balance === null) return []
	const banks = new Set(
		book.accounts.filter(a => a.kind === 'bank' && a.balance !== null && a.currency === 'ILS').map(a => a.id),
	)
	const moves = book.txs.filter(tx => banks.has(tx.accountId) && !tx.pending && tx.bookedOn <= book.today)
	const out: { on: Day; balance: number }[] = []
	for (let on = book.cycle.start; on < book.today; on = addDays(on, 1))
		out.push({ on, balance: book.balance - sumOf(moves.filter(tx => tx.bookedOn > on).map(tx => tx.amount)) })
	return out
}

/** The home screen, and what the money manager reads first. */
export const overviewOf = async (db: Executor, userId: string, today?: Day) => {
	const book = await loadBook(db, userId, today)
	const f = forecastOf(book)
	const active = book.recurring.filter(r => r.status !== 'dismissed' && r.status !== 'ended')
	const here = book.txs.filter(tx => inCycle(countsOn(tx), book.cycle))
	const aside = active
		.filter(r => r.cadence === 'yearly' && r.amount < 0)
		.map(r => ({
			id: r.id,
			name: r.name,
			nextOn: r.nextOn,
			amount: r.amount,
			perMonth: setAsidePerMonth(r.amount, r.nextOn, book.today),
			on: r.setAside,
		}))
	// Goals and yearly payments the person chose to save for are promised money too.
	const goalRows = await goalsOf(db, userId, book)
	const saving =
		sumOf(aside.filter(a => a.on).map(a => a.perMonth)) +
		sumOf(goalRows.filter(g => g.mine && g.plan.rest > 0).map(g => g.monthly))
	const depositedHere = sumOf(
		(
			await db
				.select({ amount: goalDeposits.amount, on: goalDeposits.on })
				.from(goalDeposits)
				.where(eq(goalDeposits.userId, userId))
		)
			.filter(d => inCycle(d.on, book.cycle))
			.map(d => d.amount),
	)
	const promised = Math.max(saving, depositedHere)
	const free = f.free - promised
	const cycles: Cycle[] = []
	for (let c = book.previous, i = 0; i < 6; i++, c = previousCycle(c, book.startDay)) cycles.push(c)
	const spentBefore = book.txs.filter(
		tx =>
			inCycle(countsOn(tx), book.previous) &&
			daysBetween(book.previous.start, countsOn(tx)) <= daysBetween(book.cycle.start, book.today),
	)
	return {
		today: book.today,
		cycle: book.cycle,
		startDay: book.startDay,
		balance: book.balance,
		received: f.received,
		spent: f.spent,
		spentSamePointBefore: netSpend(spentBefore),
		expectedIncome: f.expectedIncome,
		expectedBills: f.expectedBills,
		everyday: f.everyday,
		promised,
		left: f.left - promised,
		free,
		perDay: f.daysLeft > 0 ? Math.floor(Math.max(0, free) / f.daysLeft) : Math.max(0, free),
		daysLeft: f.daysLeft,
		history: balanceHistory(book),
		line: f.line,
		lowest: f.lowest,
		cardBills: f.cardBills,
		aside,
		income: steadyIncome(book.txs, cycles),
		fixedPerMonth: sumOf(active.filter(r => r.amount < 0).map(monthlyShare)),
		automaticCount: active.filter(r => r.amount < 0).length,
		questions: active.filter(r => r.status === 'suggested' && r.confidence < 0.75).length + unclearPayers(book).length,
		byCategory: spendByCategory(here),
		/** The same, up to this point of the month before. */
		byCategoryBefore: spendByCategory(spentBefore),
		incomeByKind: (['salary', 'self_employed', 'allowance', 'other'] as const).map(kind => ({
			kind,
			amount: sumOf(
				here.filter(tx => tx.kind === 'income' && (tx.incomeKind ?? 'other') === kind).map(tx => tx.amount),
			),
		})),
		everydayPerDay: everydayPerDay(book.txs, active, book.cycle, book.today),
	}
}

/** Payers whose income has no kind yet: asked once, remembered for good. */
export const unclearPayers = (book: Book) => {
	const seen = new Map<string, { merchantKey: string; name: string; amount: number; on: Day; count: number }>()
	for (const tx of book.txs) {
		if (tx.kind !== 'income' || tx.incomeKind) continue
		const found = seen.get(tx.merchantKey)
		if (found) found.count++
		else
			seen.set(tx.merchantKey, {
				merchantKey: tx.merchantKey,
				name: tx.description,
				amount: tx.amount,
				on: tx.bookedOn,
				count: 1,
			})
	}
	return [...seen.values()]
}

export interface RawTx {
	externalKey: string
	bookedOn: Day
	chargedOn: Day
	amount: number
	description: string
	memo?: string | null
	pending?: boolean
	originalAmount?: number | null
	originalCurrency?: string | null
	installmentNumber?: number | null
	installmentTotal?: number | null
	source: TransactionRow['source']
	category?: Category
}

/** Whether a new transaction is marked shared with the household by itself. */
const startsShared = (account: BankAccount, rule: { shared: boolean | null } | undefined, amount: number) =>
	rule?.shared ?? (account.autoShare && amount < 0)

/** Whether others in the household would see a transaction written into this account now. */
export const wouldShow = async (db: Executor, account: BankAccount, name: string, amount: number): Promise<boolean> => {
	if (account.visibility === 'shared') return true
	const [rule] = await db
		.select({ shared: merchantRules.shared })
		.from(merchantRules)
		.where(and(eq(merchantRules.userId, account.userId), eq(merchantRules.merchantKey, merchantKeyOf(name))))
	return startsShared(account, rule, amount)
}

/**
 * Saves transactions of one account. A known one keeps everything a person chose; only what the bank may change
 * (amount, dates, pending) is updated. Returns how many are new.
 */
export const saveTransactions = async (db: Executor, account: BankAccount, list: readonly RawTx[]): Promise<number> => {
	if (list.length === 0) return 0
	const rules = await db.select().from(merchantRules).where(eq(merchantRules.userId, account.userId))
	const byMerchant = new Map(rules.map(rule => [rule.merchantKey, rule]))
	const values = list.map(raw => {
		const merchantKey = merchantKeyOf(raw.description)
		const rule = byMerchant.get(merchantKey)
		const income = raw.amount > 0 && account.kind !== 'card'
		return {
			userId: account.userId,
			accountId: account.id,
			externalKey: raw.externalKey,
			bookedOn: raw.bookedOn,
			chargedOn: raw.chargedOn,
			amount: raw.amount,
			originalAmount: raw.originalAmount ?? null,
			originalCurrency: raw.originalCurrency ?? null,
			description: raw.description,
			merchantKey,
			memo: raw.memo ?? null,
			pending: raw.pending ?? false,
			installmentNumber: raw.installmentNumber ?? null,
			installmentTotal: raw.installmentTotal ?? null,
			category:
				raw.category ?? (income ? 'income' : (rule?.category ?? categorize(raw.description, -Math.abs(raw.amount)))),
			categoryBy: raw.category ? ('user' as const) : rule?.category ? ('rule' as const) : ('auto' as const),
			kind: income ? ('income' as const) : raw.amount > 0 ? ('refund' as const) : ('expense' as const),
			incomeKind: income ? (rule?.incomeKind ?? incomeKindOf(raw.description)) : null,
			shared: startsShared(account, rule, raw.amount),
			source: raw.source,
		}
	})
	let added = 0
	for (let i = 0; i < values.length; i += 500) {
		const saved = await db
			.insert(transactions)
			.values(values.slice(i, i + 500))
			.onConflictDoUpdate({
				target: [transactions.accountId, transactions.externalKey],
				set: {
					amount: sql`excluded.amount`,
					chargedOn: sql`excluded.charged_on`,
					pending: sql`excluded.pending`,
					updatedAt: sql`now()`,
				},
			})
			.returning({ isNew: sql<boolean>`(xmax = 0)` })
		added += saved.filter(row => row.isNew).length
	}
	return added
}

const daysAround = (day: Day, most: number): Day[] =>
	Array.from({ length: most * 2 + 1 }, (_, i) => addDays(day, i - most))
/** For a long calculation: call it at every step, and everyone else gets in at least every 20 ms. */
export const breather = () => {
	let last = performance.now()
	return async () => {
		if (performance.now() - last < 20) return
		await new Promise<void>(resolve => setImmediate(resolve))
		last = performance.now()
	}
}

/** Far more comparisons of names than a person's data needs, and still only a second or two of work. */
const MOST_COMPARED = 100_000
/** `similarMerchants` for one run: a pair is compared once, and past the limit only equal names are similar. */
export const nameMatcher = () => {
	const known = new Map<string, Map<string, boolean>>()
	let left = MOST_COMPARED
	return (a: string, b: string): boolean => {
		if (a === b) return true
		const row = known.get(b) ?? new Map<string, boolean>()
		if (!row.size) known.set(b, row)
		const before = row.get(a)
		if (before !== undefined) return before
		if (left <= 0) return false
		left--
		const same = similarMerchants(a, b)
		row.set(a, same)
		return same
	}
}

const CARD_WORDS =
	/ישראכרט|isracard|כ\.?א\.?ל\b|\bcal\b|כאל|מקס|\bmax\b|לאומי קארד|אמריקן|amex|american|דיינרס|diners|מסטרקארד|mastercard|ויזה|visa|כרטיס/i

/**
 * What must not count twice: the bank's line for a linked card's bill, and money moving between the person's own
 * accounts. What the person set by hand stays.
 */
export const markDoubles = async (db: Executor, userId: string): Promise<void> => {
	const accounts = await db.select().from(bankAccounts).where(eq(bankAccounts.userId, userId))
	const byId = new Map(accounts.map(a => [a.id, a]))
	const cards = accounts.filter(a => a.kind === 'card')
	const rows = await db
		.select()
		.from(transactions)
		.where(and(eq(transactions.userId, userId), eq(transactions.kindBy, 'auto'), isNull(transactions.matchedId)))
	const cardTotals = new Map<string, number>()
	for (const row of rows)
		if (byId.get(row.accountId)?.kind === 'card') {
			const key = `${row.accountId}:${row.chargedOn}`
			cardTotals.set(key, (cardTotals.get(key) ?? 0) + row.amount)
		}
	const totals = new Map<Day, number[]>()
	for (const [key, list] of Map.groupBy(cardTotals, ([key]) => key.slice(-10)))
		totals.set(
			key,
			list.flatMap(([, amount]) => (amount < 0 ? [amount] : [])).sort((a, b) => a - b),
		)
	const next = new Map<string, TransactionRow['kind']>()
	const moves = rows.filter(row => ['bank', 'savings', 'cash'].includes(byId.get(row.accountId)?.kind ?? ''))
	// Who moved an amount on a day, and who said it was a transfer. By day and amount: every row against every other
	// one held the whole server for minutes.
	const sides = new Map<string, { accounts: Set<string>; transfers: Set<string> }>()
	for (const row of moves) {
		const key = `${row.bookedOn}:${row.amount}`
		const side = sides.get(key) ?? { accounts: new Set(), transfers: new Set() }
		side.accounts.add(row.accountId)
		if (isTransferText(row.description)) side.transfers.add(row.accountId)
		sides.set(key, side)
	}
	for (const row of moves) {
		let kind: TransactionRow['kind'] = row.amount > 0 ? 'income' : 'expense'
		if (row.amount < 0 && byId.get(row.accountId)?.kind === 'bank' && cards.length) {
			const exact = daysAround(row.bookedOn, 4).some(on => {
				const amounts = totals.get(on) ?? []
				return (amounts[placeOf(amounts, row.amount - 100)] ?? 0) <= Math.min(-1, row.amount + 100)
			})
			if (exact || (CARD_WORDS.test(row.description) && !/עמל|דמי/.test(row.description))) kind = 'card_payment'
		}
		const pair = daysAround(row.bookedOn, 3).some(on => {
			const side = sides.get(`${on}:${-row.amount}`)
			const others = isTransferText(row.description) ? side?.accounts : side?.transfers
			return others ? others.size > (others.has(row.accountId) ? 1 : 0) : false
		})
		if (pair) kind = 'transfer'
		if (kind !== row.kind) next.set(row.id, kind)
	}
	for (const kind of new Set(next.values())) {
		const ids = [...next].filter(([, k]) => k === kind).map(([id]) => id)
		for (let i = 0; i < ids.length; i += 1000)
			await db
				.update(transactions)
				.set({ kind })
				.where(inArray(transactions.id, ids.slice(i, i + 1000)))
	}
}

/** Charges a note is compared with: of the same money within days of it, and of any money for a foreign one. */
const NEAR_MAX = 20
const NEAR_MAX_FOREIGN = 200

/**
 * An Apple Pay note steps aside when the card reports the charge: it counts once, and what the person chose for it
 * moves on. Not to a charge the person said is another payment. A payment typed in by hand is only asked about
 * (lib/same), except that a "yes" holds when a pending line comes back as another row.
 */
export const matchNotes = async (db: Executor, userId: string): Promise<number> => {
	await releaseNotes(db, userId)
	const written = await db
		.select()
		.from(transactions)
		.where(and(eq(transactions.userId, userId), inArray(transactions.source, ['apple_pay', 'manual'])))
	// Newest first: should there be too many to compare, the old ones go without.
	const notes = written
		.filter(note => !note.matchedId && (note.source === 'apple_pay' || note.moved))
		.sort((a, b) => (a.bookedOn < b.bookedOn ? 1 : a.bookedOn > b.bookedOn ? -1 : 0))
	if (notes.length === 0) return 0
	const from = notes.reduce((a, b) => (b.bookedOn < a ? b.bookedOn : a), notes[0]?.bookedOn ?? '')
	const charges = await db
		.select()
		.from(transactions)
		.where(
			and(
				eq(transactions.userId, userId),
				eq(transactions.source, 'bank'),
				gte(transactions.bookedOn, addDays(from, -5)),
			),
		)
	const ids = new Set(charges.map(c => c.id))
	// One charge stands for one Apple Pay note and for one typed payment, each on its own.
	const freeFor = (source: TransactionRow['source']) => {
		const taken = new Set(written.filter(note => note.source === source).map(note => note.matchedId))
		const left = charges.filter(c => !taken.has(c.id))
		return {
			byMoney: Map.groupBy(left, c => `${c.bookedOn}:${c.amount}`),
			byName: Map.groupBy(left, c => `${c.bookedOn}:${c.amount}:${c.merchantKey}`),
			byOriginal: Map.groupBy(left, c => `${c.bookedOn}:${c.originalAmount}`),
		}
	}
	const free = new Map<TransactionRow['source'], ReturnType<typeof freeFor>>()
	const similar = nameMatcher()
	const breathe = breather()
	const drop = (list: TransactionRow[] | undefined, row: TransactionRow) => list?.splice(list.indexOf(row), 1)
	let matched = 0
	for (const note of notes) {
		await breathe()
		const typed = note.source === 'manual'
		const lists = free.get(note.source) ?? freeFor(note.source)
		free.set(note.source, lists)
		const { byMoney, byName, byOriginal } = lists
		const foreign = note.originalAmount !== null
		const named = (c: TransactionRow) => similar(c.merchantKey, note.merchantKey)
		// Nearest day first, the day itself before its neighbours.
		const days = [0, -1, 1, -2, 2, -3, 3, ...(typed ? [] : [-4, 4, -5, 5])].map(n => addDays(note.bookedOn, n))
		const near = (from: Map<string, TransactionRow[]>, what: number | string | null, most = NEAR_MAX) => {
			const found: TransactionRow[] = []
			for (const day of days) {
				if (found.length >= most) break
				const here = from.get(`${day}:${what}`)?.slice(0, most + note.refused.length) ?? []
				found.push(...here.filter(c => !isRefused(note, c, ids)).slice(0, most - found.length))
			}
			return found
		}
		const all = foreign ? near(byOriginal, note.originalAmount) : near(byMoney, note.amount)
		const sameMoney = foreign
			? all.filter(c => named(c) || currencyOf(c.originalCurrency ?? '') === note.originalCurrency)
			: all
		const saidAt = typed ? (note.moved?.at ?? '') : ''
		const best =
			sameMoney.find(c => named(c) && c.createdAt.toISOString() >= saidAt) ??
			(!typed && sameMoney.length === 1 && all.length < NEAR_MAX ? sameMoney[0] : undefined) ??
			// The very same name counts however many others cost the same.
			(foreign || typed ? undefined : near(byName, `${note.amount}:${note.merchantKey}`, 1)[0]) ??
			// Not every card reports the original amount: then the name has to do, for what came after the note.
			(foreign
				? near(byOriginal, null, NEAR_MAX_FOREIGN).find(c => c.amount < 0 && c.createdAt > note.createdAt && named(c))
				: undefined)
		if (!best) continue
		drop(byMoney.get(`${best.bookedOn}:${best.amount}`), best)
		drop(byName.get(`${best.bookedOn}:${best.amount}:${best.merchantKey}`), best)
		drop(byOriginal.get(`${best.bookedOn}:${best.originalAmount}`), best)
		matched++
		await attachNote(db, note, best)
	}
	return matched
}

const monthsBetween = (from: Day, to: Day) =>
	(Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7))

const cameBackAlert = (item: { id: string; name: string }, on: Day, amount: number): NewAlert => ({
	kind: 'revived',
	key: `cancel:${item.id}:${on}`,
	level: 'high',
	url: `/recurring/${item.id}`,
	title: 'תשלום שהסתיים חזר לחייב',
	body: `${item.name}: ${formatIls(Math.abs(amount), true)}, אחרי שבוטל או הסתיים`,
})

/** Runs detection and stores the result: numbers follow the bank, answers a person gave stay. */
export const refreshRecurring = async (db: Executor, userId: string, today: Day = todayIs()): Promise<void> => {
	await releaseRecurring(db, userId)
	const book = await loadBook(db, userId, today)
	const found = detectRecurring(book.txs, today)
	const before = new Map(book.recurring.map(r => [r.key, r]))
	const cameBack: NewAlert[] = []
	for (const item of found) {
		const known = before.get(item.key)
		const { status: detected, ...numbers } = item
		const auto =
			detected === 'ended'
				? ('ended' as const)
				: item.confidence >= 0.75
					? ('confirmed' as const)
					: ('suggested' as const)
		// "Not automatic" stands. "Yes, automatic" stands until the charges stop.
		// "Cancelled" stands until a charge dated after it: then it is active again, and the person hears of it.
		const cancelled = known?.decided === true && known.status === 'ended'
		const again = cancelled && item.lastOn > (known.endsOn ?? known.lastOn)
		const endsOn = item.endsOn ?? (known?.decided && !again ? known.endsOn : null)
		const over = detected === 'ended' || (cancelled && !again)
		// What the person set by hand stays: only the dates move with the charges.
		const pinned = known?.manual
			? {
					amount: known.amount,
					variable: known.variable,
					cadence: known.cadence,
					dayOfMonth: known.dayOfMonth,
					nextOn: item.lastOn > known.lastOn ? nextAfter(item.lastOn, known.cadence, known.dayOfMonth) : known.nextOn,
				}
			: {}
		const nextOn = pinned.nextOn ?? item.nextOn
		const status = known?.decided
			? known.status === 'dismissed'
				? 'dismissed'
				: over || (endsOn && nextOn > endsOn && item.cadence !== 'installments')
					? 'ended'
					: 'confirmed'
			: auto
		if (again && known.endsOn && status === 'confirmed') cameBack.push(cameBackAlert(known, item.lastOn, item.amount))
		await db
			.insert(recurrings)
			.values({ userId, ...numbers, status })
			.onConflictDoUpdate({
				target: [recurrings.userId, recurrings.key],
				set: {
					...numbers,
					...pinned,
					endsOn: cancelled && !again ? known.endsOn : endsOn,
					...(known?.decided ? { name: known.name, category: known.category } : {}),
					...(known?.chosen.includes('incomeKind') ? { incomeKind: known.incomeKind } : {}),
					status,
					updatedAt: sql`now()`,
				},
			})
	}
	const keys = new Set(found.map(item => item.key))
	const gone = book.recurring.filter(r => !keys.has(r.key) && !r.manual && !r.decided).map(r => r.id)
	if (gone.length) await db.delete(recurrings).where(inArray(recurrings.id, gone))
	// A typed-in item has no charges to learn from: its next day just moves on.
	for (const item of book.recurring.filter(
		r => r.manual && !keys.has(r.key) && r.nextOn < today && r.status === 'confirmed',
	)) {
		const months = { weekly: 0, monthly: 1, installments: 1, bimonthly: 2, quarterly: 3, yearly: 12 }[item.cadence]
		// Straight to the present, not period by period: an old day must not cost thousands of steps.
		const behind = months ? monthsBetween(item.nextOn, today) : daysBetween(item.nextOn, today)
		let nextOn = months
			? addMonths(item.nextOn, Math.max(1, Math.floor(behind / months)) * months, item.dayOfMonth)
			: addDays(item.nextOn, Math.ceil(behind / 7) * 7)
		if (nextOn < today) nextOn = addMonths(nextOn, months, item.dayOfMonth)
		await db
			.update(recurrings)
			.set({ nextOn, status: item.endsOn && nextOn > item.endsOn ? 'ended' : 'confirmed' })
			.where(eq(recurrings.id, item.id))
	}
	// A typed-in item that was cancelled is watched too, by the name it was given.
	const breathe = breather()
	for (const item of book.recurring.filter(r => r.manual && !keys.has(r.key) && r.status === 'ended' && r.endsOn)) {
		await breathe()
		const charge = chargesOf(item, book.txs).at(-1)
		if (!charge || !item.endsOn || charge.bookedOn <= item.endsOn) continue
		await db
			.update(recurrings)
			.set({
				status: 'confirmed',
				endsOn: null,
				lastOn: charge.bookedOn,
				nextOn: nextAfter(charge.bookedOn, item.cadence, item.dayOfMonth),
			})
			.where(eq(recurrings.id, item.id))
		cameBack.push(cameBackAlert(item, charge.bookedOn, charge.amount))
	}
	await addAlerts(db, userId, cameBack)
}

export const addAlerts = async (db: Executor, userId: string, list: readonly NewAlert[]): Promise<number> => {
	if (list.length === 0) return 0
	const rows = list.map(({ kind, key, title, body, url, level }) => ({ userId, kind, key, title, body, url, level }))
	let added = 0
	// One statement cannot carry them all when there are thousands.
	for (let i = 0; i < rows.length; i += 500)
		added += (
			await db
				.insert(alerts)
				.values(rows.slice(i, i + 500))
				.onConflictDoNothing()
				.returning({ id: alerts.id })
		).length
	return added
}

/** Closes what is no longer true: the money came, or the payment it is about is gone or stands behind another. */
export const closeSettled = (db: Executor, userId: string) =>
	db.execute(sql`
		update alerts a set handled_at = now(), read_at = coalesce(read_at, now())
		where a.user_id = ${userId} and a.handled_at is null and (
			(a.kind in ('income_missing', 'missing_recurring') and not exists (
				select 1 from recurrings r where r.user_id = a.user_id and r.matched_id is null
					and r.status in ('suggested', 'confirmed') and r.next_on::text <= right(a.key, 10)
					and a.key in ('inc:' || r.key || ':' || right(a.key, 10), 'miss:' || r.key || ':' || right(a.key, 10))))
			or (a.key ~ '^(dup|new|odd|up|back|refund):' and not exists (
				select 1 from transactions t where t.id = split_part(a.key, ':', 2) and t.user_id = a.user_id
					and t.matched_id is null and (a.kind <> 'refund_missing' or t.refund_expected is not null)))
			or (a.kind = 'connection' and not exists (
				select 1 from connections c where c.id = split_part(a.key, ':', 2) and c.user_id = a.user_id
					and (c.last_sync_at is null or c.last_sync_at < a.created_at))))`)

export const refreshAlerts = async (db: Executor, userId: string, today: Day = todayIs()): Promise<number> => {
	const book = await loadBook(db, userId, today)
	if (book.rows.length === 0) {
		await closeSettled(db, userId)
		return 0
	}
	const f = forecastOf(book)
	const waiting = book.rows.filter(row => row.refundExpected && row.refundSince)
	const returned = (row: TransactionRow) =>
		book.rows.some(
			r =>
				r.kind === 'refund' &&
				r.merchantKey === row.merchantKey &&
				r.bookedOn >= (row.refundSince ?? '') &&
				Math.abs(r.amount - (row.refundExpected ?? 0)) <= 100,
		)
	const arrived = waiting.filter(returned).map(row => row.id)
	if (arrived.length)
		await db
			.update(transactions)
			.set({ refundExpected: null, refundSince: null })
			.where(inArray(transactions.id, arrived))
	await closeSettled(db, userId)
	const joined = book.profile.onboardedAt ? book.profile.onboardedAt.toISOString().slice(0, 10) : today
	const since = [addDays(today, -10), addDays(joined, -3)].sort().at(-1) as Day
	return addAlerts(
		db,
		userId,
		findAlerts({
			today,
			cycle: book.cycle,
			txs: book.txs,
			recurring: book.recurring,
			forecast: f,
			budgets: await budgetsOf(db, userId, book, f.expectedBills),
			refundsExpected: waiting
				.filter(row => !returned(row))
				.map(row => ({
					txId: row.id,
					name: row.description,
					amount: row.refundExpected ?? 0,
					since: row.refundSince ?? today,
				})),
			floor: book.profile.floor,
			since,
			historyFrom: book.rows.at(-1)?.bookedOn ?? today,
		}),
	)
}

/** The steps of a refresh, for a transaction that holds the person's refresh lock. */
export const refreshInside = async (tx: Executor, userId: string): Promise<void> => {
	await matchNotes(tx, userId)
	await markDoubles(tx, userId)
	await refreshRecurring(tx, userId)
	await refreshAlerts(tx, userId)
}

/** Waits for the lock on a connection of its own: only for what runs once at a time per person anyway. */
export const lockRefresh = async (tx: Executor, userId: string): Promise<void> => {
	await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`refresh:${userId}`}))`)
}

const refreshAlone = async (db: Database, userId: string): Promise<void> => {
	for (;;) {
		const done = await db.transaction(async tx => {
			const lock = await tx.execute<{ free: boolean }>(
				sql`select pg_try_advisory_xact_lock(hashtext(${`refresh:${userId}`})) as free`,
			)
			if (!lock.rows[0]?.free) return false
			await refreshInside(tx, userId)
			return true
		})
		if (done) return
		// The jobs process or a restore is at it. The wait holds no connection.
		await Bun.sleep(200)
	}
}

const refreshing = new Map<string, Promise<void>>()
const nextRefresh = new Map<string, Promise<void>>()
/**
 * After any new data: notes the bank caught up with, doubles, detection, alerts. One at a time per person: whoever
 * asks while one runs shares the next one, so a person's parallel requests never fill the connection pool.
 */
export const refreshPerson = (db: Database, userId: string): Promise<void> => {
	const run = () => {
		const mine = refreshAlone(db, userId).finally(() => refreshing.delete(userId))
		refreshing.set(userId, mine)
		return mine
	}
	const queued = nextRefresh.get(userId)
	if (queued) return queued
	const now = refreshing.get(userId)
	if (!now) return run()
	const next = now
		.catch(() => undefined)
		.then(() => {
			nextRefresh.delete(userId)
			return run()
		})
	nextRefresh.set(userId, next)
	return next
}

/** The person's answer about a merchant, kept as a rule and applied to what is already there. */
export const teachMerchant = async (
	db: Executor,
	userId: string,
	merchantKey: string,
	change: { category?: Category; incomeKind?: NonNullable<TransactionRow['incomeKind']>; shared?: boolean },
	by: 'user' | 'ai' = 'user',
) => {
	await db
		.insert(merchantRules)
		.values({ userId, merchantKey, ...change })
		.onConflictDoUpdate({ target: [merchantRules.userId, merchantRules.merchantKey], set: change })
	const mine = and(eq(transactions.userId, userId), eq(transactions.merchantKey, merchantKey))
	if (change.category) {
		await db
			.update(transactions)
			.set({ category: change.category, categoryBy: by === 'ai' ? 'ai' : 'rule' })
			.where(and(mine, ne(transactions.categoryBy, 'user'), ne(transactions.kind, 'income')))
		await db
			.update(recurrings)
			.set({ category: change.category })
			.where(and(eq(recurrings.userId, userId), eq(recurrings.merchantKey, merchantKey)))
	}
	if (change.incomeKind) {
		await db
			.update(transactions)
			.set({ incomeKind: change.incomeKind })
			.where(and(mine, eq(transactions.kind, 'income')))
		await db
			.update(recurrings)
			.set({ incomeKind: change.incomeKind })
			.where(and(eq(recurrings.userId, userId), eq(recurrings.merchantKey, merchantKey)))
	}
	if (change.shared !== undefined) {
		await db
			.update(transactions)
			.set({ shared: change.shared })
			.where(and(mine, ne(transactions.sharedBy, 'user')))
		await db
			.update(recurrings)
			.set({ shared: change.shared })
			.where(and(eq(recurrings.userId, userId), eq(recurrings.merchantKey, merchantKey)))
	}
}

/** Months side by side: income, fixed, everyday, per category. */
export const trendsOf = async (db: Executor, userId: string, months = 6, topMerchants = 8) => {
	const book = await loadBook(db, userId)
	const fixed = new Set(book.recurring.filter(r => r.status !== 'dismissed').map(r => r.merchantKey))
	const cycles: Cycle[] = [book.cycle]
	while (cycles.length < months) cycles.push(previousCycle(cycles.at(-1) as Cycle, book.startDay))
	return cycles.reverse().map(cycle => {
		const here = book.txs.filter(tx => inCycle(countsOn(tx), cycle))
		const spend = here.filter(tx => tx.kind === 'expense' || tx.kind === 'refund')
		const categories: Record<string, number> = {}
		for (const tx of spend) categories[tx.category] = (categories[tx.category] ?? 0) - tx.amount
		const merchants = new Map<
			string,
			{ key: string; name: string; category: Category; amount: number; count: number; fixed: boolean }
		>()
		for (const tx of spend) {
			const found = merchants.get(tx.merchantKey) ?? {
				key: tx.merchantKey,
				name: tx.description,
				category: tx.category,
				amount: 0,
				count: 0,
				fixed: fixed.has(tx.merchantKey),
			}
			found.amount -= tx.amount
			if (tx.kind === 'expense') found.count++
			merchants.set(tx.merchantKey, found)
		}
		const income = here.filter(tx => tx.kind === 'income')
		const payers = new Map<string, { name: string; kind: Tx['incomeKind']; amount: number }>()
		for (const tx of income) {
			const found = payers.get(tx.merchantKey) ?? { name: tx.description, kind: tx.incomeKind, amount: 0 }
			found.amount += tx.amount
			payers.set(tx.merchantKey, found)
		}
		return {
			cycle,
			/** The first day with anything on it: a first month that starts late is only part of a month. */
			firstOn: here.reduce<Day | null>((min, tx) => (min && min <= countsOn(tx) ? min : countsOn(tx)), null),
			income: sumOf(income.map(tx => tx.amount)),
			salary: sumOf(income.filter(tx => tx.incomeKind === 'salary').map(tx => tx.amount)),
			selfEmployed: sumOf(income.filter(tx => tx.incomeKind === 'self_employed').map(tx => tx.amount)),
			allowance: sumOf(income.filter(tx => tx.incomeKind === 'allowance').map(tx => tx.amount)),
			payers: [...payers.values()].sort((a, b) => b.amount - a.amount),
			spent: -netSpend(spend),
			fixed: -netSpend(spend.filter(tx => fixed.has(tx.merchantKey) || (tx.installmentTotal ?? 0) > 1)),
			categories: Object.entries(categories)
				.map(([category, amount]) => ({ category: category as Category, amount }))
				.filter(c => c.amount > 0)
				.sort((a, b) => b.amount - a.amount),
			merchants: [...merchants.values()]
				.filter(m => m.amount > 0)
				.sort((a, b) => b.amount - a.amount)
				.slice(0, topMerchants),
		}
	})
}
