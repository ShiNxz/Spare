/**
 * One payment written twice: the bank's line stays, the other row is attached to it and hidden. Only what the person
 * chose moves over, never over a choice already made on the bank's line, and it can all be given back.
 */
import { isDeepStrictEqual } from 'node:util'
import { incomeKindOf } from 'core'
import {
	and,
	bankAccounts,
	eq,
	type Executor,
	isNotNull,
	merchantRules,
	type Moved,
	recurrings,
	type RecurringRow,
	sql,
	transactions,
	type TransactionRow,
} from 'db'

/** What a row held before `after` was put there, beside it. */
const movedOf = (row: object, after: Record<string, unknown>): Moved => ({
	at: new Date().toISOString(),
	before: Object.fromEntries(Object.keys(after).map(key => [key, (row as Record<string, unknown>)[key] ?? null])),
	after,
})
/** Whether these still hold what was moved: what was changed since is the person's own. */
const untouched = (row: object, moved: Moved, keys: readonly string[]) =>
	keys.every(key => key in moved.after && isDeepStrictEqual((row as Record<string, unknown>)[key], moved.after[key]))
const pick = (from: Record<string, unknown>, keys: readonly string[]) =>
	Object.fromEntries(keys.map(key => [key, from[key]]))

const ruleOf = async (db: Executor, row: { userId: string; merchantKey: string }) =>
	(
		await db
			.select()
			.from(merchantRules)
			.where(and(eq(merchantRules.userId, row.userId), eq(merchantRules.merchantKey, row.merchantKey)))
	)[0]

export const attachNote = async (db: Executor, note: TransactionRow, line: TransactionRow): Promise<void> => {
	const after: Partial<TransactionRow> = {}
	if (note.kindBy === 'user' && line.kindBy !== 'user') Object.assign(after, { kind: note.kind, kindBy: 'user' })
	const kind = after.kind ?? line.kind
	if (note.categoryBy === 'user' && line.categoryBy !== 'user' && note.category !== 'income' && kind !== 'income')
		Object.assign(after, { category: note.category, categoryBy: 'user' })
	if (line.sharedBy !== 'user') {
		const parts = note.amount === line.amount ? note.parts : null
		if (note.sharedBy === 'user')
			// Parts already on the line were written when someone left the home, after the note's own.
			Object.assign(after, {
				shared: note.shared,
				sharedBy: 'user',
				parts: note.shared ? (line.parts ?? parts) : parts,
			})
		// Parts written when someone left the home.
		else if (parts && !line.parts) after.parts = parts
	}
	if (note.incomeKind && kind === 'income') {
		// Who said what kind of income it is was not written down: another kind than the app's own guess is a choice.
		const chosen = line.incomeKind !== incomeKindOf(line.description) || (await ruleOf(db, line))?.incomeKind
		if (!line.incomeKind || (!chosen && note.incomeKind !== incomeKindOf(note.description)))
			after.incomeKind = note.incomeKind
	}
	if (note.note && !line.note) after.note = note.note
	if (note.refundExpected && !line.refundExpected)
		Object.assign(after, { refundExpected: note.refundExpected, refundSince: note.refundSince })
	await db
		.update(transactions)
		.set({ matchedId: line.id, moved: movedOf(line, after) })
		.where(eq(transactions.id, note.id))
	if (Object.keys(after).length) await db.update(transactions).set(after).where(eq(transactions.id, line.id))
}

const TOGETHER = [
	['category', 'categoryBy'],
	['kind', 'kindBy'],
	['incomeKind'],
	['note'],
	['refundExpected', 'refundSince'],
]

/**
 * Whether the person said this note is not this line. A refused line that is gone (it was pending) is known by its
 * facts in the one that replaced it. `ids`: the bank lines there are now.
 */
export const isRefused = (
	note: Pick<TransactionRow, 'refused'>,
	line: Pick<TransactionRow, 'id' | 'bookedOn' | 'amount' | 'merchantKey'>,
	ids: { has(id: string): boolean },
) =>
	note.refused.some(
		r =>
			r.id === line.id ||
			(!ids.has(r.id) && r.on === line.bookedOn && r.amount === line.amount && r.name === line.merchantKey),
	)

/** "These are two payments": the bank's line goes back to what it was, and the note counts again. */
export const detachNote = async (db: Executor, note: TransactionRow): Promise<void> => {
	await db.update(transactions).set({ matchedId: null, moved: null }).where(eq(transactions.id, note.id))
	const { moved } = note
	if (!note.matchedId || !moved) return
	const [found] = await db
		.select({ line: transactions, autoShare: bankAccounts.autoShare })
		.from(transactions)
		.innerJoin(bankAccounts, eq(bankAccounts.id, transactions.accountId))
		.where(and(eq(transactions.id, note.matchedId), eq(transactions.userId, note.userId)))
	if (!found) return
	const { line } = found
	const rule = await ruleOf(db, line)
	const back: Record<string, unknown> = {}
	for (const keys of TOGETHER) if (untouched(line, moved, keys)) Object.assign(back, pick(moved.before, keys))
	// A rule taught in the meantime skipped this line, because a person had chosen for it.
	if (back.category && back.categoryBy !== 'ai' && rule?.category)
		Object.assign(back, { category: rule.category, categoryBy: 'rule' })
	// Never open again to a home it was not opened to: sharing may have been stopped since. A split set since stays.
	if (untouched(line, moved, ['shared', 'sharedBy', 'parts']))
		Object.assign(back, {
			shared: rule?.shared ?? (moved.before.shared === true && found.autoShare),
			sharedBy: 'auto',
			parts: null,
		})
	else if (untouched(line, moved, ['parts'])) back.parts = null
	if (Object.keys(back).length) await db.update(transactions).set(back).where(eq(transactions.id, line.id))
}

/** A bank line that is gone (a pending one replaced, a connection removed) no longer stands for anything. */
export const releaseNotes = (db: Executor, userId: string) =>
	db
		.update(transactions)
		.set({ matchedId: null })
		.where(
			and(
				eq(transactions.userId, userId),
				isNotNull(transactions.matchedId),
				sql`not exists (select 1 from transactions other where other.id = ${transactions}."matched_id")`,
			),
		)

const CHOICES = ['name', 'category', 'shared', 'setAside', 'incomeKind', 'endsOn'] as const

export const attachRecurring = async (db: Executor, typed: RecurringRow, line: RecurringRow): Promise<void> => {
	const keys = CHOICES.filter(
		key =>
			typed.chosen.includes(key) &&
			!line.chosen.includes(key) &&
			!(key === 'category' && line.amount > 0) &&
			!(key === 'endsOn' && line.endsOn),
	)
	const after = { ...pick(typed as never, keys), decided: true, status: 'confirmed' as const }
	await db
		.update(recurrings)
		.set({ matchedId: line.id, moved: movedOf(line, after) })
		.where(eq(recurrings.id, typed.id))
	await db
		.update(recurrings)
		.set({ ...after, chosen: [...line.chosen, ...keys] })
		.where(eq(recurrings.id, line.id))
}

export const detachRecurring = async (db: Executor, typed: RecurringRow): Promise<void> => {
	await db.update(recurrings).set({ matchedId: null, moved: null }).where(eq(recurrings.id, typed.id))
	const { moved } = typed
	if (!typed.matchedId || !moved) return
	const [line] = await db
		.select()
		.from(recurrings)
		.where(and(eq(recurrings.id, typed.matchedId), eq(recurrings.userId, typed.userId)))
	if (!line) return
	const undone = CHOICES.filter(key => untouched(line, moved, [key]))
	const own = line.chosen.filter(key => !undone.includes(key as (typeof CHOICES)[number]))
	const back: Record<string, unknown> = pick(moved.before, undone)
	if (back.shared === true) back.shared = (await ruleOf(db, line))?.shared === true
	// Another answer about it since then stands.
	if (!own.length && untouched(line, moved, ['decided', 'status']))
		Object.assign(back, pick(moved.before, ['decided', 'status']))
	await db
		.update(recurrings)
		.set({ ...back, chosen: own })
		.where(eq(recurrings.id, line.id))
}

export const releaseRecurring = (db: Executor, userId: string) =>
	db
		.update(recurrings)
		.set({ matchedId: null, moved: null })
		.where(
			and(
				eq(recurrings.userId, userId),
				isNotNull(recurrings.matchedId),
				sql`not exists (select 1 from recurrings other where other.id = ${recurrings}."matched_id")`,
			),
		)
