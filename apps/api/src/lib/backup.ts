/** A person's data as one file, and back. Bank logins are never in it: they are sealed to this server. */
import { AppError, CADENCE_KEYS, CATEGORY_KEYS, INCOME_KIND_KEYS, isDay, TX_KINDS } from 'core'
import {
	and,
	bankAccounts,
	budgets,
	type Database,
	eq,
	type Executor,
	goalDeposits,
	goals,
	inArray,
	listItems,
	merchantRules,
	or,
	recurrings,
	type RefusedLine,
	sql,
	transactions,
} from 'db'
import { lockRefresh } from './finance'
import { shoppingScope } from './market'

const FORMAT = 'yitra-backup-1'

const restoring = new Map<string, Promise<unknown>>()
/** Marks a person's restore as running until it ends either way. */
export const whileRestoring = async <T>(userId: string, work: Promise<T>): Promise<T> => {
	// A second one, about to be refused, does not take the first one's place.
	if (restoring.has(userId)) return work
	restoring.set(userId, work)
	try {
		return await work
	} finally {
		restoring.delete(userId)
	}
}
/** What a person writes during their restore would wait for its rows inside the database, a connection each. */
export const afterRestore = async (userId: string): Promise<void> => {
	await restoring.get(userId)?.catch(() => undefined)
}

export const makeBackup = async (db: Database, userId: string) => {
	const accounts = await db.select().from(bankAccounts).where(eq(bankAccounts.userId, userId))
	const mine = await db.select().from(goals).where(eq(goals.userId, userId))
	return {
		format: FORMAT,
		madeAt: new Date().toISOString(),
		accounts,
		transactions: await db.select().from(transactions).where(eq(transactions.userId, userId)),
		rules: await db.select().from(merchantRules).where(eq(merchantRules.userId, userId)),
		// The ones the app found by itself are found again after a restore.
		recurrings: await db
			.select()
			.from(recurrings)
			.where(and(eq(recurrings.userId, userId), or(eq(recurrings.decided, true), eq(recurrings.manual, true)))),
		budgets: await db.select().from(budgets).where(eq(budgets.userId, userId)),
		goals: mine,
		deposits: mine.length
			? await db
					.select()
					.from(goalDeposits)
					.where(
						inArray(
							goalDeposits.goalId,
							mine.map(g => g.id),
						),
					)
			: [],
		list: await db.select().from(listItems).where(eq(listItems.userId, userId)),
	}
}

type Raw = Record<string, unknown>
const bad = (what: string) => new AppError('INVALID', `The backup file is not readable: ${what}`)
/**
 * The most rows a file may hold, and for some the most a person may (lib/actions), far over what a person has: each one costs a query, except transactions. Thirty
 * thousand of those are twenty years, and about what fits in the largest file the server takes.
 */
export const MOST = {
	accounts: 200,
	transactions: 30_000,
	rules: 5_000,
	recurrings: 500,
	budgets: 5_000,
	goals: 500,
	deposits: 20_000,
	list: 5_000,
}
const listIn = (body: Raw, key: keyof typeof MOST, most = MOST[key]): Raw[] => {
	const value = body[key] ?? []
	if (!Array.isArray(value) || value.length > most || value.some(v => !v || typeof v !== 'object')) throw bad(key)
	return value as Raw[]
}
const text = (v: unknown, max = 500) => (typeof v === 'string' ? v.slice(0, max) : null)
function fail(what: string): never {
	throw bad(what)
}
const need = (v: unknown, what: string): string => text(v) ?? fail(what)
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) ? v : null)
/** As long as core's merchantKeyOf makes them: they are compared with each other, and long ones are slow. */
const nameKey = (v: unknown, what: string): string => need(v, what).slice(0, 80)
const needInt = (v: unknown, what: string): number => int(v) ?? fail(what)
const day = (v: unknown, what: string): string =>
	typeof v === 'string' && isDay(v) && v >= '1970-01-01' ? v : fail(what)
const dayOfMonth = (v: unknown, what: string): number => {
	const value = needInt(v, what)
	return value >= 1 && value <= 31 ? value : fail(what)
}
const dayOrNull = (v: unknown) => (typeof v === 'string' && isDay(v) ? v : null)
const among = <const T extends string>(v: unknown, values: readonly T[], or: NoInfer<T>): T =>
	values.includes(v as T) ? (v as T) : or
const amongOrNull = <T extends string>(v: unknown, values: readonly T[]): T | null =>
	values.includes(v as T) ? (v as T) : null

const refusedIn = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, 50) : [])

/** A choice never to share stays; what was open to the home of that day is private until it is shared again. */
const privately = (r: Raw) => ({
	shared: false,
	sharedBy: r.shared === true ? ('auto' as const) : among(r.sharedBy, ['auto', 'user'], 'auto'),
})

/**
 * Adds what is missing and never deletes: restoring twice changes nothing the second time. Rows get this person's id
 * and new ids of their own. All of it comes back private, except the shopping list: the file does not say with whom it
 * was shared.
 */
export const restoreBackup = async (
	db: Executor,
	userId: string,
	input: unknown,
): Promise<{ transactions: number }> => {
	const body = input as Raw
	if (!body || typeof body !== 'object' || body.format !== FORMAT) throw bad('format')
	return db.transaction(async tx => {
		// One restore at a time per person.
		const lock = await tx.execute<{ free: boolean }>(
			sql`select pg_try_advisory_xact_lock(hashtext(${`restore:${userId}`})) as free`,
		)
		if (!lock.rows[0]?.free) throw new AppError('RATE_LIMITED', 'A restore is already running')
		await lockRefresh(tx, userId)
		const accountIds = new Map<string, string>()
		for (const a of listIn(body, 'accounts')) {
			const externalKey = text(a.externalKey, 100) ?? `restored:${need(a.id, 'accounts')}`
			await tx
				.insert(bankAccounts)
				.values({
					userId,
					externalKey,
					kind: among(a.kind, ['bank', 'card', 'savings', 'cash'], 'bank'),
					company: text(a.company, 40),
					name: need(a.name, 'accounts').slice(0, 80),
					number: text(a.number, 10) ?? '',
					currency: text(a.currency, 3) ?? 'ILS',
					balance: int(a.balance),
				})
				.onConflictDoNothing()
			const [row] = await tx
				.select({ id: bankAccounts.id })
				.from(bankAccounts)
				.where(and(eq(bankAccounts.userId, userId), eq(bankAccounts.externalKey, externalKey)))
			if (row) accountIds.set(String(a.id), row.id)
		}
		const rows = listIn(body, 'transactions').flatMap(r => {
			const accountId = accountIds.get(String(r.accountId))
			// Notes that a card charge replaced stay out: their match is by an id that changes.
			if (!accountId || r.matchedId) return []
			return [
				{
					userId,
					accountId,
					externalKey: need(r.externalKey, 'transactions'),
					bookedOn: day(r.bookedOn, 'transactions'),
					chargedOn: day(r.chargedOn, 'transactions'),
					// Older files kept a foreign Apple Pay note as if its number were shekels.
					amount: r.source === 'apple_pay' && r.originalAmount === r.amount ? 0 : needInt(r.amount, 'transactions'),
					originalAmount: int(r.originalAmount),
					originalCurrency: text(r.originalCurrency, 5),
					description: need(r.description, 'transactions'),
					merchantKey: nameKey(r.merchantKey, 'transactions'),
					memo: text(r.memo),
					note: text(r.note),
					installmentNumber: int(r.installmentNumber),
					installmentTotal: int(r.installmentTotal),
					category: among(r.category, CATEGORY_KEYS, 'other'),
					categoryBy: among(r.categoryBy, ['auto', 'rule', 'user', 'ai'], 'auto'),
					kind: among(r.kind, TX_KINDS, 'expense'),
					kindBy: among(r.kindBy, ['auto', 'user'], 'auto'),
					incomeKind: amongOrNull(r.incomeKind, INCOME_KIND_KEYS),
					...privately(r),
					source: among(r.source, ['bank', 'manual', 'apple_pay', 'demo'], 'bank'),
					// The ids are new here: what was refused is known by its day, amount and name.
					refused: refusedIn(r.refused).flatMap(v => {
						const { id, on, amount, name } = (v ?? {}) as Raw
						const known = { id: text(id, 60), on: dayOrNull(on), amount: int(amount), name: text(name, 80) }
						return known.id && known.on && known.amount !== null && known.name ? [known as RefusedLine] : []
					}),
				},
			]
		})
		let added = 0
		for (let i = 0; i < rows.length; i += 500)
			added += (
				await tx
					.insert(transactions)
					.values(rows.slice(i, i + 500))
					.onConflictDoNothing()
					.returning({ id: transactions.id })
			).length
		// File after file adds up to the same limit.
		if ((await tx.$count(transactions, eq(transactions.userId, userId))) > MOST.transactions) throw bad('transactions')
		for (const r of listIn(body, 'rules'))
			await tx
				.insert(merchantRules)
				.values({
					userId,
					merchantKey: nameKey(r.merchantKey, 'rules'),
					category: amongOrNull(r.category, CATEGORY_KEYS),
					incomeKind: amongOrNull(r.incomeKind, INCOME_KIND_KEYS),
					shared: r.shared === false ? false : null,
				})
				.onConflictDoNothing()
		// The app finds automatic payments again by itself; what the person decided or typed is kept.
		// Older files list all of them, so only the kept ones are held to the limit.
		const payments = listIn(body, 'recurrings', MOST.transactions).filter(
			r => !r.matchedId && (r.decided === true || r.manual === true),
		)
		if (payments.length > MOST.recurrings) throw bad('recurrings')
		for (const r of payments)
			await tx
				.insert(recurrings)
				.values({
					userId,
					key: need(r.key, 'recurrings'),
					name: need(r.name, 'recurrings'),
					merchantKey: nameKey(r.merchantKey, 'recurrings'),
					category: among(r.category, CATEGORY_KEYS, 'other'),
					cadence: among(r.cadence, CADENCE_KEYS, 'monthly'),
					amount: needInt(r.amount, 'recurrings'),
					minAmount: needInt(r.minAmount, 'recurrings'),
					maxAmount: needInt(r.maxAmount, 'recurrings'),
					variable: r.variable === true,
					dayOfMonth: dayOfMonth(r.dayOfMonth, 'recurrings'),
					firstOn: day(r.firstOn, 'recurrings'),
					lastOn: day(r.lastOn, 'recurrings'),
					nextOn: day(r.nextOn, 'recurrings'),
					endsOn: dayOrNull(r.endsOn),
					seen: int(r.seen) ?? 0,
					confidence: typeof r.confidence === 'number' ? r.confidence : 1,
					incomeKind: amongOrNull(r.incomeKind, INCOME_KIND_KEYS),
					status: among(r.status, ['suggested', 'confirmed', 'dismissed', 'ended'], 'confirmed'),
					decided: true,
					manual: r.manual === true,
					setAside: r.setAside === true,
					refused: refusedIn(r.refused).flatMap(key => text(key) ?? []),
					// Older files do not say: then what was decided is never written over.
					chosen: Array.isArray(r.chosen)
						? r.chosen.filter((key): key is string => typeof key === 'string').slice(0, 20)
						: ['name', ...(String(r.key).startsWith('manual:') ? [] : ['category'])],
				})
				.onConflictDoNothing()
		const kept = and(eq(recurrings.userId, userId), eq(recurrings.decided, true))
		if ((await tx.$count(recurrings, kept)) > MOST.recurrings) throw bad('recurrings')
		for (const r of listIn(body, 'budgets'))
			await tx
				.insert(budgets)
				.values({
					userId,
					category: among(r.category, CATEGORY_KEYS, 'other'),
					amount: needInt(r.amount, 'budgets'),
					rollover: r.rollover === true,
				})
				.onConflictDoNothing()
		const have = new Set(
			(await tx.select({ name: goals.name }).from(goals).where(eq(goals.userId, userId))).map(g => g.name),
		)
		const deposits = Map.groupBy(listIn(body, 'deposits'), d => d.goalId)
		for (const g of listIn(body, 'goals')) {
			const name = need(g.name, 'goals')
			if (have.has(name)) continue
			const [goal] = await tx
				.insert(goals)
				.values({
					userId,
					name,
					kind: among(g.kind, ['goal', 'emergency'], 'goal'),
					icon: text(g.icon, 20) ?? 'star',
					target: needInt(g.target, 'goals'),
					monthly: int(g.monthly) ?? 0,
					dueOn: dayOrNull(g.dueOn),
				})
				.returning()
			const saved = deposits.get(g.id) ?? []
			for (let i = 0; goal && i < saved.length; i += 500)
				await tx.insert(goalDeposits).values(
					saved.slice(i, i + 500).map(d => ({
						goalId: goal.id,
						userId,
						amount: needInt(d.amount, 'deposits'),
						on: day(d.on, 'deposits'),
					})),
				)
		}
		// Into the list the person sees: in a home it is the home's, and the screen says so before.
		const { householdId, where } = await shoppingScope(tx, userId)
		const listed = new Set((await tx.select({ name: listItems.name }).from(listItems).where(where)).map(i => i.name))
		for (const i of listIn(body, 'list'))
			if (!listed.has(String(i.name)))
				await tx.insert(listItems).values({
					userId,
					householdId,
					name: need(i.name, 'list').slice(0, 80),
					barcode: text(i.barcode, 14),
					qty: Math.min(99, Math.max(1, int(i.qty) ?? 1)),
					done: i.done === true,
				})
		return { transactions: added }
	})
}
