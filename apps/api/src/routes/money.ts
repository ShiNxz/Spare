/** The budget itself: the month, transactions, automatic payments, budgets, goals, alerts, trends. */
import { addDays, AppError, CATEGORIES, type Category, isDay, median, SPEND_CATEGORIES, sumOf, today } from 'core'
import {
	alerts,
	and,
	bankAccounts,
	comments,
	count,
	desc,
	eq,
	goalDeposits,
	goals,
	ilike,
	inArray,
	isNull,
	ne,
	or,
	recurrings,
	sql,
	transactions,
	users,
} from 'db'
import { Elysia, t } from 'elysia'
import { authPlugin } from '../auth'
import type { Deps } from '../deps'
import {
	addManual,
	addRecurring,
	changeTransaction,
	createGoal,
	decideRecurring,
	depositToGoal,
	goalFor,
	setBudget,
} from '../lib/actions'
import {
	addAlerts,
	budgetsOf,
	forecastOf,
	goalsOf,
	householdOf,
	loadBook,
	overviewOf,
	refreshPerson,
	teachMerchant,
	trendsOf,
	usualByCategory,
} from '../lib/finance'
import { amongIn, circleOf, splitFor, visibleTransaction } from '../lib/people'
import { calendarOf, recurringOf } from '../lib/recurring'
import { sameAs, samePayments, sayPaymentApart, sayPaymentSame, sayRecurringApart, sayRecurringSame } from '../lib/same'
import {
	AccountKindT,
	AmountT,
	CategoryT,
	DayT,
	IdT,
	IncomeKindT,
	NameT,
	NumbersT,
	oneOf,
	PositiveT,
	VisibilityT,
} from './schemas'

const PAGE = 60
const CadenceT = oneOf(['weekly', 'monthly', 'bimonthly', 'quarterly', 'yearly'])
const ok = { ok: true as const }
const IdParams = t.Object({ id: IdT })
const WithT = t.Object({ with: IdT })
/** The comments of a transaction, with those written on the note that stands behind it. */
const saidOn = (id: string) =>
	sql`${comments.transactionId} in (select t.id from transactions t where t.id = ${id} or t.matched_id = ${id})`
/** core's `countsOn` in SQL: an installment belongs to the day it is charged, anything else to the day it was bought. */
const countedOn = sql<string>`(case when ${transactions.installmentTotal} > 1 then ${transactions.chargedOn} else ${transactions.bookedOn} end)::text`

/** What an alert is about, read from its key (packages/core/src/alerts.ts builds it). */
const alertAbout = (key: string) => {
	const tx = /^(?:dup|new|odd|up|back|refund):(.+)$/.exec(key)
	const item = /^rec:(.+)$/.exec(key) ?? /^(?:year|miss|inc):(.+):\d{4}-\d{2}-\d{2}$/.exec(key)
	const budget = /^(?:over|fast):([a-z]+):/.exec(key)
	return {
		transactionId: tx?.[1] ?? null,
		recurringKey: item?.[1] ?? null,
		recurringId: /^cancel:([^:]+):/.exec(key)?.[1] ?? null,
		category: budget?.[1] ?? null,
	}
}

export const moneyRoutes = (deps: Deps) => {
	const { db, turns } = deps
	return (
		new Elysia()
			.use(authPlugin(deps))
			.get('/overview', async ({ viewer: { user } }) => turns(user.id, () => overviewOf(db, user.id)), { auth: true })
			.get(
				'/transactions',
				async ({ viewer: { user }, query }) => {
					for (const day of [query.from, query.to]) if (day && !isDay(day)) throw new AppError('INVALID', 'Not a day')
					const like = query.q?.trim() ? `%${query.q.trim().replace(/[\\%_]/g, '\\$&')}%` : null
					const amount =
						query.q && /^[\d.,]{1,12}$/.test(query.q.trim())
							? Math.round(Number(query.q.replaceAll(',', '')) * 100)
							: null
					const word = query.q?.trim() ?? ''
					const named = word.length > 1 ? SPEND_CATEGORIES.filter(key => CATEGORIES[key].includes(word)) : []
					const where = and(
						eq(transactions.userId, user.id),
						isNull(transactions.matchedId),
						query.from ? sql`${countedOn} >= ${query.from}` : undefined,
						query.to ? sql`${countedOn} <= ${query.to}` : undefined,
						// Only what counts: a category's list adds up to what the category shows elsewhere.
						query.category
							? and(eq(transactions.category, query.category), inArray(transactions.kind, ['expense', 'refund']))
							: undefined,
						query.account ? eq(transactions.accountId, query.account) : undefined,
						query.merchant ? eq(transactions.merchantKey, query.merchant) : undefined,
						query.show === 'income' ? eq(transactions.kind, 'income') : undefined,
						query.show === 'shared' ? eq(transactions.shared, true) : undefined,
						query.show === 'expense' ? inArray(transactions.kind, ['expense', 'refund']) : undefined,
						query.show === 'moves' ? inArray(transactions.kind, ['transfer', 'card_payment']) : undefined,
						query.show === 'pending' ? eq(transactions.pending, true) : undefined,
						query.show === 'installments' ? sql`${transactions.installmentTotal} > 1` : undefined,
						query.incomeKind ? eq(transactions.incomeKind, query.incomeKind) : undefined,
						query.min ? sql`abs(${transactions.amount}) >= ${query.min}` : undefined,
						query.max ? sql`abs(${transactions.amount}) <= ${query.max}` : undefined,
						like
							? or(
									ilike(transactions.description, like),
									ilike(transactions.note, like),
									ilike(transactions.memo, like),
									amount ? sql`abs(${transactions.amount}) = ${amount}` : undefined,
									named.length ? inArray(transactions.category, named) : undefined,
								)
							: undefined,
					)
					const groups = await db
						.select({
							on: countedOn,
							kind: transactions.kind,
							category: transactions.category,
							amount: sql<string>`sum(${transactions.amount})`,
							count: count(),
						})
						.from(transactions)
						.where(where)
						.groupBy(countedOn, transactions.kind, transactions.category)
					const [unpriced] = await db
						.select({ n: count() })
						.from(transactions)
						.where(and(where, eq(transactions.amount, 0)))
					/** `unpriced`: foreign notes whose shekels are not known yet, so they are in no sum. */
					const sums = { count: 0, out: 0, in: 0, skipped: 0, unpriced: unpriced?.n ?? 0 }
					const days: Record<string, { out: number; in: number }> = {}
					const byCategory: Partial<Record<Category, number>> = {}
					for (const group of groups) {
						const value = Number(group.amount)
						const day = days[group.on] ?? { out: 0, in: 0 }
						days[group.on] = day
						sums.count += group.count
						if (group.kind === 'income') {
							sums.in += value
							day.in += value
						} else if (group.kind === 'expense' || group.kind === 'refund') {
							sums.out -= value
							day.out -= value
							byCategory[group.category] = (byCategory[group.category] ?? 0) - value
						} else sums.skipped += group.count
					}
					const rows = await db
						.select({
							tx: transactions,
							account: { name: bankAccounts.name, kind: bankAccounts.kind, number: bankAccounts.number },
						})
						.from(transactions)
						.innerJoin(bankAccounts, eq(bankAccounts.id, transactions.accountId))
						.where(where)
						.orderBy(desc(countedOn), desc(transactions.createdAt), desc(transactions.id))
						.offset(query.offset ?? 0)
						.limit(PAGE + 1)
					const shown = new Set(
						rows.slice(0, PAGE).map(({ tx }) => ((tx.installmentTotal ?? 0) > 1 ? tx.chargedOn : tx.bookedOn)),
					)
					return {
						more: rows.length > PAGE,
						sums: {
							...sums,
							categories: Object.entries(byCategory)
								.map(([category, value]) => ({ category: category as Category, amount: value }))
								.filter(c => c.amount > 0)
								.sort((a, b) => b.amount - a.amount),
						},
						/** Whole days, also when the page ends in the middle of one. */
						days: Object.fromEntries(Object.entries(days).filter(([day]) => shown.has(day))),
						rows: rows.slice(0, PAGE).map(({ tx, account }) => ({
							id: tx.id,
							on: tx.bookedOn,
							countsOn: (tx.installmentTotal ?? 0) > 1 ? tx.chargedOn : tx.bookedOn,
							name: tx.description,
							amount: tx.amount,
							category: tx.category,
							kind: tx.kind,
							incomeKind: tx.incomeKind,
							pending: tx.pending,
							shared: tx.shared,
							source: tx.source,
							note: tx.note,
							installment: tx.installmentTotal
								? { number: tx.installmentNumber ?? 1, total: tx.installmentTotal }
								: null,
							original:
								tx.originalCurrency && tx.originalAmount !== null
									? { amount: tx.originalAmount, currency: tx.originalCurrency }
									: null,
							account,
						})),
					}
				},
				{
					auth: true,
					query: t.Object({
						q: t.Optional(t.String({ maxLength: 80 })),
						from: t.Optional(DayT),
						to: t.Optional(DayT),
						category: t.Optional(CategoryT),
						account: t.Optional(IdT),
						merchant: t.Optional(t.String({ maxLength: 200 })),
						show: t.Optional(oneOf(['all', 'income', 'expense', 'shared', 'moves', 'pending', 'installments'])),
						min: t.Optional(t.Numeric({ minimum: 0, maximum: 1_000_000_000 })),
						max: t.Optional(t.Numeric({ minimum: 0, maximum: 1_000_000_000 })),
						incomeKind: t.Optional(IncomeKindT),
						offset: t.Optional(t.Numeric({ minimum: 0, maximum: 100_000 })),
					}),
				},
			)
			.get(
				'/transactions/:id',
				async ({ viewer: { user }, params }) => {
					const { tx, account } = await visibleTransaction(db, user.id, params.id)
					const mine = tx.userId === user.id
					// Who wrote here and no longer shares a home with the owner is not shown to the people there now.
					const circle = await circleOf(db, tx.userId)
					const notes = await db
						.select({
							id: comments.id,
							text: comments.text,
							at: comments.createdAt,
							userId: comments.userId,
							name: users.name,
						})
						.from(comments)
						.innerJoin(users, eq(users.id, comments.userId))
						.where(and(saidOn(tx.id), inArray(comments.userId, circle.ids)))
						.orderBy(comments.createdAt)
					// "Where I shopped": the same merchant over the last year, only in the person's own data.
					const same = mine
						? await db
								.select({ id: transactions.id, on: countedOn, amount: transactions.amount, kind: transactions.kind })
								.from(transactions)
								.where(
									and(
										eq(transactions.userId, user.id),
										eq(transactions.merchantKey, tx.merchantKey),
										isNull(transactions.matchedId),
										ne(transactions.amount, 0),
										sql`${countedOn} >= ${addDays(today(), -365)}`,
										sql`${countedOn} <= ${today()}`,
									),
								)
								.orderBy(desc(countedOn), desc(transactions.id))
						: []
					const [regular] = mine
						? await db
								.select()
								.from(recurrings)
								.where(
									and(
										eq(recurrings.userId, user.id),
										eq(recurrings.merchantKey, tx.merchantKey),
										isNull(recurrings.matchedId),
										inArray(recurrings.status, ['suggested', 'confirmed']),
									),
								)
								.orderBy(sql`abs(${recurrings.amount} - ${tx.amount})`)
								.limit(1)
						: []
					const replaced = mine
						? await db
								.select({
									id: transactions.id,
									source: transactions.source,
									on: transactions.bookedOn,
									name: transactions.description,
									at: transactions.createdAt,
								})
								.from(transactions)
								.where(and(eq(transactions.userId, user.id), eq(transactions.matchedId, tx.id)))
						: []
					const [owner] = await db.select({ name: users.name }).from(users).where(eq(users.id, tx.userId))
					const among = await amongIn(db, tx)
					const split = splitFor(user.id, tx.userId, among ?? [], tx.parts)
					const months: Record<string, { amount: number; visits: number }> = {}
					for (const s of same) {
						const month = months[s.on.slice(0, 7)] ?? { amount: 0, visits: 0 }
						months[s.on.slice(0, 7)] = month
						month.amount += Math.abs(s.amount)
						month.visits++
					}
					return {
						id: tx.id,
						mine,
						owner: { id: tx.userId, name: owner?.name ?? '' },
						on: tx.bookedOn,
						chargedOn: tx.chargedOn,
						name: tx.description,
						merchantKey: tx.merchantKey,
						amount: tx.amount,
						category: tx.category,
						/** Who chose the category: the app by itself, a rule, the person or the money manager. */
						categoryBy: tx.categoryBy,
						kind: tx.kind,
						incomeKind: tx.incomeKind,
						pending: tx.pending,
						shared: tx.shared,
						parts: split.parts,
						/** Whose parts count (core homeParts). Null when its owner is in no home. */
						among: among && split.among,
						/** The Apple Pay note and the payment typed in by hand that this charge replaced: one of each at most. */
						replaced: replaced.map(note => ({
							id: note.id,
							typed: note.source === 'manual',
							on: note.on,
							name: note.name,
							at: note.at.toISOString(),
						})),
						/** The same payment, typed in and from the bank? Both count until the person says. */
						same: mine ? await sameAs(db, tx) : null,
						/** The bank's charge that replaced this note. */
						matchedTo: mine ? tx.matchedId : null,
						recurring: regular
							? {
									id: regular.id,
									name: regular.name,
									cadence: regular.cadence,
									amount: regular.amount,
									nextOn: regular.nextOn,
									status: regular.status,
								}
							: null,
						source: tx.source,
						memo: mine ? tx.memo : null,
						note: tx.note,
						refundExpected: tx.refundExpected,
						installment: tx.installmentTotal ? { number: tx.installmentNumber ?? 1, total: tx.installmentTotal } : null,
						original:
							tx.originalCurrency && tx.originalAmount !== null
								? { amount: tx.originalAmount, currency: tx.originalCurrency }
								: null,
						account: { name: account.name, number: account.number, kind: account.kind },
						comments: notes.map(n => ({
							id: n.id,
							text: n.text,
							at: n.at.toISOString(),
							name: n.name,
							me: n.userId === user.id,
						})),
						merchant: {
							visits: same.length,
							total: -sumOf(same.map(s => s.amount)),
							usual: same.length ? median(same.map(s => Math.abs(s.amount))) : 0,
							recent: same.filter(s => s.id !== tx.id).slice(0, 6),
							months: Object.entries(months).map(([month, m]) => ({ month, ...m })),
						},
					}
				},
				{ auth: true, params: IdParams },
			)
			.patch(
				'/transactions/:id',
				async ({ viewer: { user }, params, body }) => {
					await changeTransaction(db, user.id, params.id, body)
					return ok
				},
				{
					auth: true,
					params: IdParams,
					body: t.Object({
						category: t.Optional(CategoryT),
						incomeKind: t.Optional(IncomeKindT),
						kind: t.Optional(oneOf(['expense', 'income', 'transfer', 'card_payment', 'refund'])),
						shared: t.Optional(t.Boolean()),
						note: t.Optional(t.Nullable(t.String({ maxLength: 300 }))),
						refundExpected: t.Optional(t.Nullable(PositiveT)),
						parts: t.Optional(t.Nullable(NumbersT)),
						always: t.Optional(t.Boolean()),
					}),
				},
			)
			.post(
				'/transactions',
				async ({ viewer: { user }, body }) => {
					// The form shows it as private until the person shares it, so that is how it is saved.
					const row = await addManual(db, user.id, { ...body, shared: body.shared ?? 'private' })
					return { id: row.id, same: (await sameAs(db, row)) !== null }
				},
				{
					auth: true,
					body: t.Object({
						name: NameT,
						amount: AmountT,
						on: t.Optional(DayT),
						category: t.Optional(CategoryT),
						incomeKind: t.Optional(IncomeKindT),
						/** One of the person's own accounts that no bank reports; cash when left out. */
						account: t.Optional(IdT),
						shared: t.Optional(t.Boolean()),
						note: t.Optional(t.String({ maxLength: 300 })),
					}),
				},
			)
			/**
			 * Only what was typed in: what the bank reported stays as the bank reported it. Not what stands behind a
			 * charge: the comments on it would go too, and with it the way to say these are two payments.
			 */
			.delete(
				'/transactions/:id',
				async ({ viewer: { user }, params }) => {
					const typed = and(
						eq(transactions.id, params.id),
						eq(transactions.userId, user.id),
						inArray(transactions.source, ['manual', 'apple_pay']),
					)
					const gone = await db
						.delete(transactions)
						.where(and(typed, isNull(transactions.matchedId)))
						.returning({ id: transactions.id })
					if (!gone.length)
						throw (await db.$count(transactions, typed))
							? new AppError('CONFLICT', 'It stands behind a charge')
							: new AppError('NOT_FOUND')
					await refreshPerson(db, user.id)
					return ok
				},
				{ auth: true, params: IdParams },
			)
			/** Typed payments that look like a bank charge. The recurring ones come with GET /recurring. */
			.get('/same', async ({ viewer: { user } }) => samePayments(db, user.id), { auth: true })
			/** "The same payment": `with` is the bank's charge, which stays; the typed one is hidden behind it. */
			.post(
				'/transactions/:id/same',
				async ({ viewer: { user }, params, body }) => {
					await sayPaymentSame(db, user.id, params.id, body.with)
					return ok
				},
				{ auth: true, params: IdParams, body: WithT },
			)
			/** "Two payments": about the charge in `with`, or, without it, to take back a match. */
			.post(
				'/transactions/:id/apart',
				async ({ viewer: { user }, params, body }) => {
					await sayPaymentApart(db, user.id, params.id, body?.with)
					return ok
				},
				{ auth: true, params: IdParams, body: t.Optional(WithT) },
			)
			.post(
				'/transactions/:id/comments',
				async ({ viewer: { user }, params, body }) => {
					const { tx } = await visibleTransaction(db, user.id, params.id)
					const [comment] = await db
						.insert(comments)
						.values({ transactionId: tx.id, userId: user.id, text: body.text.trim() })
						.returning()
					// The owner hears of a partner's comment, and earlier commenters who still share the home of the answer.
					const circle = await circleOf(db, tx.userId)
					const others = new Set([
						tx.userId,
						...(
							await db
								.select({ id: comments.userId })
								.from(comments)
								.where(and(saidOn(tx.id), inArray(comments.userId, circle.ids)))
						).map(c => c.id),
					])
					others.delete(user.id)
					for (const other of others)
						await addAlerts(db, other, [
							{
								kind: 'comment',
								key: `cmt:${comment?.id}`,
								level: 'low',
								url: `/transactions/${tx.id}`,
								title: `${user.name || 'מישהו'} כתב/ה על ${tx.description}`,
								body: body.text.trim().slice(0, 200),
							},
						])
					return ok
				},
				{ auth: true, params: IdParams, body: t.Object({ text: t.String({ minLength: 1, maxLength: 500 }) }) },
			)
			/** One's own comment only. */
			.delete(
				'/transactions/:id/comments/:commentId',
				async ({ viewer: { user }, params }) => {
					const gone = await db
						.delete(comments)
						.where(and(eq(comments.id, params.commentId), saidOn(params.id), eq(comments.userId, user.id)))
						.returning({ id: comments.id })
					if (!gone.length) throw new AppError('NOT_FOUND')
					// Its words are in the alerts about it too.
					await db.delete(alerts).where(eq(alerts.key, `cmt:${params.commentId}`))
					return ok
				},
				{ auth: true, params: t.Object({ id: IdT, commentId: IdT }) },
			)
			.get('/recurring', async ({ viewer: { user } }) => turns(user.id, () => recurringOf(db, user.id)), { auth: true })
			.get(
				'/calendar',
				async ({ viewer: { user }, query }) => {
					if (!isDay(`${query.month}-01`)) throw new AppError('INVALID', 'Not a month')
					return turns(user.id, () => calendarOf(db, user.id, query.month))
				},
				{ auth: true, query: t.Object({ month: t.String({ pattern: '^\\d{4}-\\d{2}$' }) }) },
			)
			.post('/recurring', async ({ viewer: { user }, body }) => ({ id: (await addRecurring(db, user.id, body)).id }), {
				auth: true,
				body: t.Object({
					name: NameT,
					amount: AmountT,
					cadence: CadenceT,
					nextOn: DayT,
					category: t.Optional(CategoryT),
					endsOn: t.Optional(t.Nullable(DayT)),
					incomeKind: t.Optional(IncomeKindT),
				}),
			})
			.patch(
				'/recurring/:id',
				async ({ viewer: { user }, params, body }) => {
					await decideRecurring(db, user.id, params.id, body)
					// These two depend on the charges themselves.
					if (body.followBank || body.status === 'confirmed') await refreshPerson(db, user.id)
					return ok
				},
				{
					auth: true,
					params: IdParams,
					body: t.Object({
						status: t.Optional(oneOf(['confirmed', 'dismissed', 'ended'])),
						name: t.Optional(NameT),
						setAside: t.Optional(t.Boolean()),
						shared: t.Optional(t.Boolean()),
						category: t.Optional(CategoryT),
						amount: t.Optional(PositiveT),
						cadence: t.Optional(CadenceT),
						nextOn: t.Optional(DayT),
						endsOn: t.Optional(t.Nullable(DayT)),
						followBank: t.Optional(t.Boolean()),
					}),
				},
			)
			/** Only what was typed in: an item found in the charges would be found again. */
			.delete(
				'/recurring/:id',
				async ({ viewer: { user }, params }) => {
					const gone = await db
						.delete(recurrings)
						.where(and(eq(recurrings.id, params.id), eq(recurrings.userId, user.id), ilike(recurrings.key, 'manual:%')))
						.returning({ id: recurrings.id })
					if (!gone.length) throw new AppError('NOT_FOUND')
					return ok
				},
				{ auth: true, params: IdParams },
			)
			.post(
				'/recurring/:id/same',
				async ({ viewer: { user }, params, body }) => {
					await sayRecurringSame(db, user.id, params.id, body.with)
					return ok
				},
				{ auth: true, params: IdParams, body: WithT },
			)
			.post(
				'/recurring/:id/apart',
				async ({ viewer: { user }, params, body }) => {
					await sayRecurringApart(db, user.id, params.id, body?.with)
					return ok
				},
				{ auth: true, params: IdParams, body: t.Optional(WithT) },
			)
			/** What kind of income a payer is: remembered, and applied to all its payments. */
			.post(
				'/payers',
				async ({ viewer: { user }, body }) => {
					await teachMerchant(db, user.id, body.merchantKey, { incomeKind: body.incomeKind })
					await refreshPerson(db, user.id)
					return ok
				},
				{
					auth: true,
					body: t.Object({ merchantKey: t.String({ minLength: 1, maxLength: 200 }), incomeKind: IncomeKindT }),
				},
			)
			.get(
				'/budgets',
				async ({ viewer: { user } }) =>
					turns(user.id, async () => {
						const book = await loadBook(db, user.id)
						return { cycle: book.cycle, lines: await budgetsOf(db, user.id, book), usual: usualByCategory(book) }
					}),
				{ auth: true },
			)
			.put(
				'/budgets',
				async ({ viewer: { user }, body }) => {
					await turns(user.id, () => setBudget(db, user.id, body.category, body.amount, body.rollover))
					return ok
				},
				{
					auth: true,
					body: t.Object({
						category: CategoryT,
						amount: t.Integer({ minimum: 0, maximum: 1_000_000_000 }),
						rollover: t.Optional(t.Boolean()),
					}),
				},
			)
			.get(
				'/goals',
				async ({ viewer: { user } }) =>
					turns(user.id, async () => {
						const book = await loadBook(db, user.id)
						const { fixedPerMonth, income, byCategory } = await overviewOf(db, user.id)
						const months = await trendsOf(db, user.id, 4)
						const full = months.slice(0, -1).filter(m => m.spent > 0)
						const monthly = full.length
							? Math.round(sumOf(full.map(m => m.spent)) / full.length)
							: Math.max(-fixedPerMonth, sumOf(byCategory.map(c => c.amount)))
						const rows = await goalsOf(db, user.id, book)
						const put = rows.length
							? await db
									.select({
										goalId: goalDeposits.goalId,
										id: users.id,
										name: users.name,
										amount: sql<number>`sum(${goalDeposits.amount})`.mapWith(Number),
									})
									.from(goalDeposits)
									.innerJoin(users, eq(users.id, goalDeposits.userId))
									.where(
										inArray(
											goalDeposits.goalId,
											rows.map(g => g.id),
										),
									)
									.groupBy(goalDeposits.goalId, users.id, users.name)
							: []
						return {
							goals: rows.map(goal => ({
								...goal,
								/** Who put in how much, the most first. */
								people: put
									.filter(p => p.goalId === goal.id)
									.map(({ id, name, amount }) => ({ id, name, amount, me: id === user.id }))
									.sort((a, b) => b.amount - a.amount),
							})),
							emergency: {
								months: book.profile.emergencyMonths,
								monthlySpend: monthly,
								target: monthly * book.profile.emergencyMonths,
							},
							income,
						}
					}),
				{ auth: true },
			)
			.post('/goals', async ({ viewer: { user }, body }) => ({ id: (await createGoal(db, user.id, body)).id }), {
				auth: true,
				body: t.Object({
					name: NameT,
					target: PositiveT,
					monthly: t.Optional(t.Integer({ minimum: 0, maximum: 100_000_000 })),
					dueOn: t.Optional(t.Nullable(DayT)),
					icon: t.Optional(t.String({ maxLength: 20 })),
					kind: t.Optional(oneOf(['goal', 'emergency'])),
					shared: t.Optional(t.Boolean()),
				}),
			})
			.patch(
				'/goals/:id',
				async ({ viewer: { user }, params, body: { shared, ...body } }) => {
					if (body.dueOn && !isDay(body.dueOn)) throw new AppError('INVALID', 'dueOn is not a day')
					const household = shared ? await householdOf(db, user.id) : null
					if (shared && !household) throw new AppError('INVALID', 'There is no household to share with')
					const [row] = await db
						.update(goals)
						.set({
							name: sql`${goals.name}`,
							...body,
							...(shared === undefined ? {} : { householdId: household?.id ?? null }),
						})
						.where(and(eq(goals.id, params.id), eq(goals.userId, user.id)))
						.returning({ id: goals.id })
					if (!row) throw new AppError('NOT_FOUND')
					return ok
				},
				{
					auth: true,
					params: IdParams,
					body: t.Object({
						name: t.Optional(NameT),
						target: t.Optional(PositiveT),
						monthly: t.Optional(t.Integer({ minimum: 0, maximum: 100_000_000 })),
						dueOn: t.Optional(t.Nullable(DayT)),
						icon: t.Optional(t.String({ maxLength: 20 })),
						shared: t.Optional(t.Boolean()),
					}),
				},
			)
			.post(
				'/goals/:id/deposits',
				async ({ viewer: { user }, params, body }) => ({
					saved: (await depositToGoal(db, user.id, params.id, body.amount)).saved,
				}),
				{ auth: true, params: IdParams, body: t.Object({ amount: AmountT }) },
			)
			.get(
				'/goals/:id/deposits',
				async ({ viewer: { user }, params }) => {
					await goalFor(db, user.id, params.id)
					return db
						.select({ id: goalDeposits.id, amount: goalDeposits.amount, on: goalDeposits.on, name: users.name })
						.from(goalDeposits)
						.innerJoin(users, eq(users.id, goalDeposits.userId))
						.where(eq(goalDeposits.goalId, params.id))
						.orderBy(desc(goalDeposits.createdAt))
						.limit(50)
				},
				{ auth: true, params: IdParams },
			)
			.delete(
				'/goals/:id',
				async ({ viewer: { user }, params }) => {
					const gone = await db
						.delete(goals)
						.where(and(eq(goals.id, params.id), eq(goals.userId, user.id)))
						.returning({ id: goals.id })
					if (!gone.length) throw new AppError('NOT_FOUND')
					return ok
				},
				{ auth: true, params: IdParams },
			)
			.get(
				'/alerts',
				async ({ viewer: { user } }) => {
					const rows = await db
						.select()
						.from(alerts)
						.where(eq(alerts.userId, user.id))
						.orderBy(desc(alerts.createdAt), desc(alerts.id))
						.limit(100)
					const items = await db.select().from(recurrings).where(eq(recurrings.userId, user.id))
					const byKey = new Map(items.map(item => [item.key, item]))
					return rows.map(a => {
						const about = alertAbout(a.key)
						const told = about.recurringKey
							? byKey.get(about.recurringKey)
							: items.find(i => i.id === about.recurringId)
						const item = told?.matchedId ? items.find(i => i.id === told.matchedId) : told
						return {
							id: a.id,
							kind: a.kind,
							title: a.title,
							body: a.body,
							url: a.url,
							level: a.level,
							read: a.readAt !== null,
							/** The question was answered. Reading alone does not answer it. */
							handled: a.handledAt !== null,
							at: a.createdAt.toISOString(),
							transactionId: about.transactionId,
							category: about.category,
							/** The day it was due, for an alert about money that did not come. */
							dueOn: /^(?:miss|inc):/.test(a.key) ? a.key.slice(-10) : null,
							recurring: item
								? {
										id: item.id,
										name: item.name,
										amount: item.amount,
										cadence: item.cadence,
										category: item.category,
										nextOn: item.nextOn,
										status: item.status,
										decided: item.decided,
										setAside: item.setAside,
									}
								: null,
						}
					})
				},
				{ auth: true },
			)
			.post(
				'/alerts/read',
				async ({ viewer: { user } }) => {
					await db
						.update(alerts)
						.set({ readAt: new Date() })
						.where(and(eq(alerts.userId, user.id), isNull(alerts.readAt)))
					return ok
				},
				{ auth: true },
			)
			.post(
				'/alerts/:id/read',
				async ({ viewer: { user }, params }) => {
					const [row] = await db
						.update(alerts)
						.set({ readAt: sql`coalesce(${alerts.readAt}, now())` })
						.where(and(eq(alerts.id, params.id), eq(alerts.userId, user.id)))
						.returning({ id: alerts.id })
					if (!row) throw new AppError('NOT_FOUND')
					return ok
				},
				{ auth: true, params: IdParams },
			)
			.post(
				'/alerts/:id/handled',
				async ({ viewer: { user }, params }) => {
					const [row] = await db
						.update(alerts)
						.set({
							readAt: sql`coalesce(${alerts.readAt}, now())`,
							handledAt: sql`coalesce(${alerts.handledAt}, now())`,
						})
						.where(and(eq(alerts.id, params.id), eq(alerts.userId, user.id)))
						.returning({ id: alerts.id })
					if (!row) throw new AppError('NOT_FOUND')
					return ok
				},
				{ auth: true, params: IdParams },
			)
			.get(
				'/trends',
				async ({ viewer: { user }, query }) => turns(user.id, () => trendsOf(db, user.id, query.months ?? 6, 60)),
				{
					auth: true,
					query: t.Object({ months: t.Optional(t.Numeric({ minimum: 2, maximum: 13 })) }),
				},
			)
			/** Nothing is saved: a one-time change on a day, and a change every month. */
			.post(
				'/what-if',
				async ({ viewer: { user }, body }) =>
					turns(user.id, async () => {
						const book = await loadBook(db, user.id)
						const on = body.on && body.on > book.today ? body.on : book.today
						const base = await overviewOf(db, user.id)
						const before = forecastOf(book)
						const once = body.once ?? 0
						const monthly = body.monthly ?? 0
						const after = forecastOf(book, [
							...(once ? [{ on, amount: once }] : []),
							...(monthly ? [{ on, amount: monthly }] : []),
						])
						const usualLeft =
							base.income.typical -
							(await trendsOf(db, user.id, 4))
								.slice(0, -1)
								.reduce((a, m, _i, all) => a + m.spent / Math.max(1, all.length), 0)
						return {
							before: { left: base.left, lowest: before.lowest },
							after: { left: base.left + (after.left - before.left), lowest: after.lowest },
							usualLeft: Math.round(usualLeft),
							yearly: once + monthly * 12,
							line: after.line,
						}
					}),
				{
					auth: true,
					body: t.Object({ once: t.Optional(AmountT), on: t.Optional(DayT), monthly: t.Optional(AmountT) }),
				},
			)
			.get(
				'/accounts',
				async ({ viewer: { user } }) =>
					(
						await db.select().from(bankAccounts).where(eq(bankAccounts.userId, user.id)).orderBy(bankAccounts.createdAt)
					).map(a => ({
						id: a.id,
						connectionId: a.connectionId,
						kind: a.kind,
						company: a.company,
						name: a.name,
						number: a.number,
						currency: a.currency,
						balance: a.balance,
						balanceAt: a.balanceAt?.toISOString() ?? null,
						visibility: a.visibility,
						autoShare: a.autoShare,
						demo: a.externalKey?.startsWith('demo:') ?? false,
					})),
				{ auth: true },
			)
			.patch(
				'/accounts/:id',
				async ({ viewer: { user }, params, body }) => {
					const [found] = await db
						.select()
						.from(bankAccounts)
						.where(and(eq(bankAccounts.id, params.id), eq(bankAccounts.userId, user.id)))
					if (!found) throw new AppError('NOT_FOUND')
					if (body.balance !== undefined && found.connectionId)
						throw new AppError('INVALID', 'The bank reports this balance')
					await db
						.update(bankAccounts)
						.set({
							...body,
							name: body.name ?? found.name,
							...(body.balance === undefined ? {} : { balanceAt: new Date() }),
						})
						.where(eq(bankAccounts.id, found.id))
					return ok
				},
				{
					auth: true,
					params: IdParams,
					body: t.Object({
						name: t.Optional(NameT),
						visibility: t.Optional(VisibilityT),
						autoShare: t.Optional(t.Boolean()),
						balance: t.Optional(t.Nullable(AmountT)),
					}),
				},
			)
			.post(
				'/accounts',
				async ({ viewer: { user }, body }) => {
					const [row] = await db
						.insert(bankAccounts)
						.values({
							userId: user.id,
							kind: body.kind,
							name: body.name,
							balance: body.balance,
							balanceAt: new Date(),
							externalKey: `manual:${crypto.randomUUID()}`,
						})
						.returning({ id: bankAccounts.id })
					return { id: row?.id ?? '' }
				},
				{ auth: true, body: t.Object({ kind: AccountKindT, name: NameT, balance: t.Nullable(AmountT) }) },
			)
			/** Only an account no bank reports, with everything written in it: a connected one goes with its connection. */
			.delete(
				'/accounts/:id',
				async ({ viewer: { user }, params }) => {
					const gone = await db
						.delete(bankAccounts)
						.where(
							and(eq(bankAccounts.id, params.id), eq(bankAccounts.userId, user.id), isNull(bankAccounts.connectionId)),
						)
						.returning({ id: bankAccounts.id })
					if (!gone.length) throw new AppError('NOT_FOUND')
					await refreshPerson(db, user.id)
					return ok
				},
				{ auth: true, params: IdParams },
			)
	)
}
