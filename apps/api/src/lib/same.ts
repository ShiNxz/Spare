/**
 * "Is this the same payment?": what a person typed in and the bank shows too. The app only asks. Until there is an
 * answer both count, and nothing is joined or deleted by itself.
 */
import { addDays, AppError, daysBetween } from 'core'
import {
	and,
	bankAccounts,
	type Database,
	desc,
	eq,
	type Executor,
	gte,
	inArray,
	isNotNull,
	isNull,
	ne,
	or,
	recurrings,
	transactions,
	type TransactionRow,
} from 'db'
import { attachNote, attachRecurring, detachNote, detachRecurring, isRefused } from './attach'
import { type Book, breather, nameMatcher, refreshPerson } from './finance'

const DAYS = 3
/** Typed payments looked at, the newest first, and charges compared with each. */
const TYPED_MAX = 500
const NEAR_MAX = 20
/** Refused lines kept on one payment, the last ones. */
const REFUSED_MAX = 50

/** Answered "the same" about a pending line that is gone now. */
const isWaiting = (typed: TransactionRow) => typed.moved !== null && !typed.matchedId
/** The final charge after such an answer may be of another amount (a tip, a rate): then it is asked about again. */
const isFinalOf = (typed: TransactionRow, line: TransactionRow) =>
	isWaiting(typed) &&
	line.createdAt.toISOString() >= (typed.moved?.at ?? '') &&
	line.amount * typed.amount > 0 &&
	Math.abs(line.amount - typed.amount) <= Math.abs(typed.amount) * 0.3

/** Pairs of one typed payment and one charge, the closest first. Each charge is asked about once at a time. */
const pairsOf = async (db: Executor, userId: string, amount?: number) => {
	const typed = await db
		.select()
		.from(transactions)
		.where(
			and(
				eq(transactions.userId, userId),
				eq(transactions.source, 'manual'),
				isNull(transactions.matchedId),
				ne(transactions.amount, 0),
				amount === undefined ? undefined : or(eq(transactions.amount, amount), isNotNull(transactions.moved)),
			),
		)
		.orderBy(desc(transactions.bookedOn), desc(transactions.id))
		.limit(TYPED_MAX)
	const oldest = typed.at(-1)
	if (!oldest) return []
	const waiting = typed.filter(isWaiting)
	const since = waiting.map(one => one.moved?.at ?? '').sort()[0]
	const charges = await db
		.select({ line: transactions, account: bankAccounts.name })
		.from(transactions)
		.innerJoin(bankAccounts, eq(bankAccounts.id, transactions.accountId))
		.where(
			and(
				eq(transactions.userId, userId),
				eq(transactions.source, 'bank'),
				gte(transactions.bookedOn, addDays(oldest.bookedOn, -DAYS)),
				or(
					inArray(transactions.amount, [...new Set(typed.map(t => t.amount))]),
					since ? gte(transactions.createdAt, new Date(since)) : undefined,
				),
			),
		)
		.orderBy(desc(transactions.id))
	const taken = new Set(
		(
			await db
				.select({ id: transactions.matchedId })
				.from(transactions)
				.where(
					and(
						eq(transactions.userId, userId),
						isNotNull(transactions.matchedId),
						// An Apple Pay note on the same charge is a third record of one payment, not another payment.
						eq(transactions.source, 'manual'),
					),
				)
		).map(row => row.id),
	)
	const free = charges.filter(c => !taken.has(c.line.id))
	const ids = new Set(charges.map(c => c.line.id))
	const byDay = waiting.length ? Map.groupBy(free, c => c.line.bookedOn) : null
	const byMoney = Map.groupBy(free, c => `${c.line.bookedOn}:${c.line.amount}`)
	const byName = Map.groupBy(free, c => `${c.line.bookedOn}:${c.line.amount}:${c.line.merchantKey}`)
	const similar = nameMatcher()
	const breathe = breather()
	const close: { typed: TransactionRow; line: TransactionRow; account: string; far: number }[] = []
	for (const one of typed) {
		await breathe()
		const near = (list: typeof free | undefined) =>
			(list?.slice(0, NEAR_MAX + one.refused.length) ?? []).filter(c => !isRefused(one, c.line, ids)).slice(0, NEAR_MAX)
		for (let shift = -DAYS; shift <= DAYS; shift++) {
			const money = `${addDays(one.bookedOn, shift)}:${one.amount}`
			// The very same name counts however many others cost the same.
			for (const c of near(byName.get(`${money}:${one.merchantKey}`)))
				close.push({ typed: one, ...c, far: Math.abs(shift) })
			for (const c of near(byMoney.get(money)))
				if (c.line.merchantKey !== one.merchantKey && similar(c.line.merchantKey, one.merchantKey))
					close.push({ typed: one, ...c, far: Math.abs(shift) + 0.5 })
			// Only after everything of the same amount.
			for (const c of isWaiting(one)
				? near(byDay?.get(addDays(one.bookedOn, shift))?.filter(c => isFinalOf(one, c.line)))
				: [])
				if (c.line.amount !== one.amount && similar(c.line.merchantKey, one.merchantKey))
					close.push({ typed: one, ...c, far: 10 + Math.abs(shift) })
		}
	}
	close.sort((a, b) => a.far - b.far)
	const used = new Set<string>()
	return close.filter(({ typed, line }) => {
		if (used.has(typed.id) || used.has(line.id)) return false
		used.add(typed.id).add(line.id)
		return true
	})
}

const side = (row: TransactionRow) => ({ id: row.id, name: row.description, on: row.bookedOn, amount: row.amount })
const viewOf = ({ typed, line, account }: Awaited<ReturnType<typeof pairsOf>>[number]) => ({
	typed: side(typed),
	bank: { ...side(line), account },
})
export type SamePayment = ReturnType<typeof viewOf>

export const samePayments = async (db: Executor, userId: string) => (await pairsOf(db, userId)).map(viewOf)

/** The open question about one transaction, seen from either side. */
export const sameAs = async (db: Executor, row: TransactionRow): Promise<SamePayment | null> => {
	if (row.matchedId || !['manual', 'bank'].includes(row.source)) return null
	const pair = (await pairsOf(db, row.userId, row.amount)).find(p => p.typed.id === row.id || p.line.id === row.id)
	return pair ? viewOf(pair) : null
}

type Item = Book['recurring'][number]
const isTyped = (item: Pick<Item, 'key'>) => item.key.startsWith('manual:')

/** The same between an automatic payment typed in by hand and one found in the charges, by the typed one's id. */
export const sameRecurring = (items: readonly Item[], taken: ReadonlySet<string | null>): Map<string, Item> => {
	const found = items.filter(
		i =>
			!isTyped(i) && i.cadence !== 'installments' && ['suggested', 'confirmed'].includes(i.status) && !taken.has(i.id),
	)
	const similar = nameMatcher()
	const close: { typed: Item; line: Item; far: number }[] = []
	for (const typed of items) {
		if (!isTyped(typed) || typed.status !== 'confirmed') continue
		const size = Math.abs(typed.amount)
		for (const line of found) {
			if (line.cadence !== typed.cadence || line.amount * typed.amount <= 0 || typed.refused.includes(line.key))
				continue
			const off = Math.abs(line.amount - typed.amount)
			const near = off <= Math.max(100, size * 0.1)
			if (!near && !(line.variable && size >= line.minAmount && size <= line.maxAmount)) continue
			if (similar(line.merchantKey, typed.merchantKey))
				close.push({ typed, line, far: (line.merchantKey === typed.merchantKey ? 0 : 1) + off / (off + size) })
		}
	}
	close.sort((a, b) => a.far - b.far || (a.typed.id < b.typed.id ? -1 : 1))
	const out = new Map<string, Item>()
	const used = new Set<string>()
	for (const { typed, line } of close)
		if (!out.has(typed.id) && !used.has(line.id)) {
			out.set(typed.id, line)
			used.add(line.id)
		}
	return out
}

/** "Yes, the same": the bank's line stays and the typed one is hidden behind it. */
export const sayPaymentSame = async (db: Database, userId: string, id: string, bankId: string): Promise<void> => {
	await db.transaction(async tx => {
		const rows = await tx
			.select()
			.from(transactions)
			.where(and(eq(transactions.userId, userId), inArray(transactions.id, [id, bankId])))
			.orderBy(transactions.id)
			.for('update')
		const typed = rows.find(row => row.id === id && row.source === 'manual')
		const line = rows.find(row => row.id === bankId && row.source === 'bank')
		if (!typed || !line) throw new AppError('NOT_FOUND')
		if (typed.matchedId === line.id) return
		const [other] = await tx
			.select()
			.from(transactions)
			.where(and(eq(transactions.matchedId, line.id), eq(transactions.source, 'manual')))
			.limit(1)
		if (typed.matchedId || other) throw new AppError('CONFLICT', 'One of them already stands for another payment')
		if (
			(typed.amount !== line.amount && !isFinalOf(typed, line)) ||
			Math.abs(daysBetween(typed.bookedOn, line.bookedOn)) > DAYS
		)
			throw new AppError('INVALID', 'These are not alike')
		await attachNote(tx, typed, line)
	})
	await refreshPerson(db, userId)
}

/** "Two payments": about the charge that was asked about, or to take back a match. Works for Apple Pay notes too. */
export const sayPaymentApart = async (db: Database, userId: string, id: string, bankId?: string): Promise<void> => {
	await db.transaction(async tx => {
		const [note] = await tx
			.select()
			.from(transactions)
			.where(
				and(
					eq(transactions.id, id),
					eq(transactions.userId, userId),
					inArray(transactions.source, ['manual', 'apple_pay']),
				),
			)
			.for('update')
		if (!note) throw new AppError('NOT_FOUND')
		const lineId = bankId ?? note.matchedId
		if (!lineId) throw new AppError('INVALID', 'Another payment than which?')
		const [line] = await tx
			.select()
			.from(transactions)
			.where(and(eq(transactions.id, lineId), eq(transactions.userId, userId), eq(transactions.source, 'bank')))
		if (!line) throw new AppError('NOT_FOUND')
		if (note.matchedId === line.id) await detachNote(tx, note)
		const said = { id: line.id, on: line.bookedOn, amount: line.amount, name: line.merchantKey }
		await tx
			.update(transactions)
			.set({ refused: [...note.refused.filter(r => r.id !== line.id), said].slice(-REFUSED_MAX) })
			.where(eq(transactions.id, note.id))
	})
	await refreshPerson(db, userId)
}

export const sayRecurringSame = async (db: Database, userId: string, id: string, bankId: string): Promise<void> => {
	await db.transaction(async tx => {
		const rows = await tx
			.select()
			.from(recurrings)
			.where(and(eq(recurrings.userId, userId), inArray(recurrings.id, [id, bankId])))
			.orderBy(recurrings.id)
			.for('update')
		const typed = rows.find(row => row.id === id && isTyped(row))
		const line = rows.find(row => row.id === bankId && !isTyped(row))
		if (!typed || !line) throw new AppError('NOT_FOUND')
		if (typed.matchedId === line.id) return
		const [other] = await tx.select().from(recurrings).where(eq(recurrings.matchedId, line.id)).limit(1)
		if (typed.matchedId || other) throw new AppError('CONFLICT', 'One of them already stands for another payment')
		if (typed.amount * line.amount <= 0 || !['suggested', 'confirmed'].includes(line.status))
			throw new AppError('INVALID', 'These are not alike')
		await attachRecurring(tx, typed, line)
	})
	await refreshPerson(db, userId)
}

export const sayRecurringApart = async (db: Database, userId: string, id: string, bankId?: string): Promise<void> => {
	await db.transaction(async tx => {
		const [typed] = await tx
			.select()
			.from(recurrings)
			.where(and(eq(recurrings.id, id), eq(recurrings.userId, userId)))
			.for('update')
		if (!typed || !isTyped(typed)) throw new AppError('NOT_FOUND')
		const lineId = bankId ?? typed.matchedId
		if (!lineId) throw new AppError('INVALID', 'Another payment than which?')
		const [line] = await tx
			.select()
			.from(recurrings)
			.where(and(eq(recurrings.id, lineId), eq(recurrings.userId, userId)))
		if (!line || isTyped(line)) throw new AppError('NOT_FOUND')
		if (typed.matchedId === line.id) await detachRecurring(tx, typed)
		await tx
			.update(recurrings)
			.set({ refused: [...new Set([...typed.refused, line.key])].slice(-REFUSED_MAX) })
			.where(eq(recurrings.id, typed.id))
	})
	await refreshPerson(db, userId)
}
