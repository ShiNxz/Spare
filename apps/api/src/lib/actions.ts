/** Changes that the screens, the money manager and AI apps all make the same way. */
import { AppError, type Category, categorize, type IncomeKind, isDay, merchantKeyOf, today } from 'core'
import {
	and,
	bankAccounts,
	budgets,
	type Database,
	desc,
	eq,
	type Executor,
	goalDeposits,
	goals,
	isNull,
	listItems,
	merchantRules,
	ne,
	recurrings,
	sql,
	transactions,
} from 'db'
import { afterRestore, MOST } from './backup'
import { goalsOf, householdOf, refreshAlerts, refreshPerson, saveTransactions, teachMerchant } from './finance'
import { searchProducts, shoppingScope } from './market'
import { amongIn, circleOf } from './people'

/** What a backup file can hold is also the most one person may add up to, one at a time. */
const roomFor = (have: number, most: number) => {
	if (have >= most) throw new AppError('CONFLICT', 'No room for more', { reason: 'full' })
}

export const createGoal = async (
	db: Database,
	userId: string,
	input: {
		name: string
		target: number
		monthly?: number
		dueOn?: string | null
		icon?: string
		kind?: 'goal' | 'emergency'
		shared?: boolean
	},
) => {
	if (input.dueOn && !isDay(input.dueOn)) throw new AppError('INVALID', 'dueOn is not a day')
	const household = input.shared ? await householdOf(db, userId) : null
	if (input.shared && !household) throw new AppError('INVALID', 'There is no household to share with')
	roomFor(await db.$count(goals, eq(goals.userId, userId)), MOST.goals)
	const [goal] = await db
		.insert(goals)
		.values({
			userId,
			name: input.name,
			target: input.target,
			monthly: input.monthly ?? 0,
			dueOn: input.dueOn ?? null,
			icon: input.icon ?? 'star',
			kind: input.kind ?? 'goal',
			householdId: household?.id ?? null,
		})
		.returning()
	return goal as NonNullable<typeof goal>
}

export const goalFor = async (db: Executor, userId: string, id: string) => {
	const goal = (await goalsOf(db, userId, { today: today() })).find(g => g.id === id)
	if (!goal) throw new AppError('NOT_FOUND')
	return goal
}

export const depositToGoal = async (db: Executor, userId: string, goalId: string, amount: number) => {
	const goal = await goalFor(db, userId, goalId)
	if (goal.saved + amount < 0) throw new AppError('INVALID', 'There is less than that in the goal')
	await db.insert(goalDeposits).values({ goalId, userId, amount, on: today() })
	return goalFor(db, userId, goalId)
}

export const setBudget = async (
	db: Database,
	userId: string,
	category: Category,
	amount: number,
	rollover?: boolean,
) => {
	if (category === 'income') throw new AppError('INVALID', 'Income has no budget')
	if (amount === 0) await db.delete(budgets).where(and(eq(budgets.userId, userId), eq(budgets.category, category)))
	else
		await db
			.insert(budgets)
			.values({ userId, category, amount, rollover: rollover ?? false })
			.onConflictDoUpdate({
				target: [budgets.userId, budgets.category],
				set: { amount, ...(rollover === undefined ? {} : { rollover }) },
			})
	await refreshAlerts(db, userId)
}

export const decideRecurring = async (
	db: Executor,
	userId: string,
	id: string,
	change: {
		status?: 'confirmed' | 'dismissed' | 'ended'
		name?: string
		setAside?: boolean
		shared?: boolean
		category?: Category
		/** The size only: whether it comes in or goes out does not change. */
		amount?: number
		cadence?: 'weekly' | 'monthly' | 'bimonthly' | 'quarterly' | 'yearly'
		nextOn?: string
		endsOn?: string | null
		/** Drop the numbers set by hand and go back to what the charges show. */
		followBank?: boolean
	},
) => {
	const [known] = await db
		.select()
		.from(recurrings)
		.where(and(eq(recurrings.id, id), eq(recurrings.userId, userId)))
	if (!known) throw new AppError('NOT_FOUND')
	const { amount, cadence, nextOn, endsOn, followBank, ...rest } = change
	if ((nextOn && !isDay(nextOn)) || (endsOn && !isDay(endsOn))) throw new AppError('INVALID', 'Not a day')
	const numbers = amount !== undefined || cadence !== undefined || nextOn !== undefined
	if (known.cadence === 'installments' && (numbers || endsOn !== undefined))
		throw new AppError('INVALID', 'The card sets these payments')
	const typed = known.key.startsWith('manual:')
	const size = amount === undefined ? Math.abs(known.amount) : Math.abs(amount)
	const day = nextOn ?? known.nextOn
	const [row] = await db
		.update(recurrings)
		.set({
			updatedAt: sql`now()`,
			...rest,
			...(numbers
				? {
						manual: true,
						amount: known.amount < 0 ? -size : size,
						...(amount === undefined ? {} : { variable: false }),
						...(typed ? { minAmount: size, maxAmount: size } : {}),
						cadence: cadence ?? known.cadence,
						nextOn: day,
						dayOfMonth: nextOn ? Number(nextOn.slice(8)) : known.dayOfMonth,
						firstOn: day < known.firstOn ? day : known.firstOn,
					}
				: {}),
			...(followBank && !typed ? { manual: false, endsOn: null } : {}),
			...(endsOn === undefined ? {} : { endsOn }),
			// The day it was cancelled: a charge after it means it came back.
			...(change.status === 'ended' ? { endsOn: today() } : {}),
			...(change.status === 'confirmed' &&
			known.status === 'ended' &&
			endsOn === undefined &&
			known.cadence !== 'installments'
				? { endsOn: null }
				: {}),
			...(change.status || change.name || change.category || numbers || endsOn !== undefined ? { decided: true } : {}),
			chosen: [...new Set([...known.chosen, ...Object.keys(change).filter(key => key !== 'followBank')])],
		})
		.where(and(eq(recurrings.id, id), eq(recurrings.userId, userId)))
		.returning()
	if (!row) throw new AppError('NOT_FOUND')
	if (change.category || change.shared !== undefined)
		await teachMerchant(db, userId, row.merchantKey, {
			...(change.category ? { category: change.category } : {}),
			...(change.shared === undefined ? {} : { shared: change.shared }),
		})
	return row
}

/** The account for things typed by hand: made on first use. */
export const cashAccount = async (db: Executor, userId: string) => {
	await db
		.insert(bankAccounts)
		.values({ userId, kind: 'cash', name: 'מזומן', externalKey: 'cash' })
		.onConflictDoNothing()
	const [account] = await db
		.select()
		.from(bankAccounts)
		.where(and(eq(bankAccounts.userId, userId), eq(bankAccounts.externalKey, 'cash')))
	return account as NonNullable<typeof account>
}

/** The last one of this name, for what nobody chose now: what the form shows while the name is typed. */
const lastNamed = async (db: Executor, userId: string, merchantKey: string, kind: 'expense' | 'income') => {
	const [row] = await db
		.select({ category: transactions.category, incomeKind: transactions.incomeKind })
		.from(transactions)
		.where(
			and(
				eq(transactions.userId, userId),
				eq(transactions.merchantKey, merchantKey),
				eq(transactions.kind, kind),
				isNull(transactions.matchedId),
				kind === 'expense' ? ne(transactions.category, 'income') : undefined,
			),
		)
		.orderBy(desc(transactions.bookedOn), desc(transactions.createdAt))
		.limit(1)
	const [rule] = await db
		.select()
		.from(merchantRules)
		.where(and(eq(merchantRules.userId, userId), eq(merchantRules.merchantKey, merchantKey)))
	return { category: rule?.category ?? row?.category, incomeKind: rule?.incomeKind ?? row?.incomeKind }
}

export const addManual = async (
	db: Database,
	userId: string,
	input: {
		name: string
		amount: number
		on?: string
		category?: Category
		incomeKind?: IncomeKind
		/** An account of theirs that no bank reports. Without it, cash. */
		account?: string
		source?: 'manual' | 'apple_pay'
		originalAmount?: number
		originalCurrency?: string
		/** Left out, the account and the rules decide; `private` keeps it to the person without calling it a choice. */
		shared?: boolean | 'private'
		note?: string
	},
	by: 'user' | 'ai' = 'user',
) => {
	const on = input.on ?? today()
	if (!isDay(on) || on > today()) throw new AppError('INVALID', 'on is not a past day')
	await afterRestore(userId)
	roomFor(await db.$count(transactions, eq(transactions.userId, userId)), MOST.transactions)
	const [chosen] = input.account
		? await db
				.select()
				.from(bankAccounts)
				.where(
					and(eq(bankAccounts.id, input.account), eq(bankAccounts.userId, userId), isNull(bankAccounts.connectionId)),
				)
		: []
	if (input.account && !chosen) throw new AppError('INVALID', 'Not an account to write in by hand')
	const account = chosen ?? (await cashAccount(db, userId))
	const externalKey = `${input.source ?? 'manual'}:${crypto.randomUUID()}`
	const out = input.amount < 0
	const last =
		(input.source ?? 'manual') === 'manual' && !(out ? input.category : input.incomeKind)
			? await lastNamed(db, userId, merchantKeyOf(input.name), out ? 'expense' : 'income')
			: null
	await saveTransactions(db, account, [
		{
			externalKey,
			bookedOn: on,
			chargedOn: on,
			amount: input.amount,
			description: input.name,
			source: input.source ?? 'manual',
			originalAmount: input.originalAmount ?? null,
			originalCurrency: input.originalCurrency ?? null,
		},
	])
	const mine = and(eq(transactions.accountId, account.id), eq(transactions.externalKey, externalKey))
	const incomeKind = input.incomeKind ?? last?.incomeKind
	// All of it before the refresh: whatever looks at the payment next sees what was chosen for it.
	const known = {
		...(out && input.category ? { category: input.category, categoryBy: by } : {}),
		...(out && last?.category ? { category: last.category } : {}),
		...(input.amount > 0 && incomeKind ? { incomeKind } : {}),
		...(input.shared === 'private'
			? { shared: false }
			: input.shared === undefined
				? {}
				: { shared: input.shared, sharedBy: 'user' as const }),
		...(input.note ? { note: input.note } : {}),
	}
	if (Object.keys(known).length) await db.update(transactions).set(known).where(mine)
	await refreshPerson(db, userId)
	const [row] = await db.select().from(transactions).where(mine)
	return row as NonNullable<typeof row>
}

export interface TxChange {
	category?: Category
	incomeKind?: IncomeKind
	kind?: 'expense' | 'income' | 'transfer' | 'card_payment' | 'refund'
	shared?: boolean
	note?: string | null
	refundExpected?: number | null
	parts?: Record<string, number> | null
	/** Remember for this merchant and apply to the past too. */
	always?: boolean
}

export const changeTransaction = async (
	db: Database,
	userId: string,
	id: string,
	change: TxChange,
	by: 'user' | 'ai' = 'user',
) => {
	const [row] = await db
		.select()
		.from(transactions)
		.where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
	if (!row) throw new AppError('NOT_FOUND')
	// Nobody sees or counts this row any more: a change here would say it did something and do nothing.
	if (row.matchedId) throw new AppError('CONFLICT', 'The bank reported this payment: change that charge')
	const { always, category, incomeKind, kind, shared, note, refundExpected, parts } = change
	if (parts) {
		const sum = Object.values(parts).reduce((a, b) => a + b, 0)
		if (sum !== -row.amount || Object.values(parts).some(p => !Number.isInteger(p)))
			throw new AppError('INVALID', 'The parts do not add up to the amount')
		// Same direction as the amount (a refund's parts are negative), and only between the people of the home.
		if (Object.values(parts).some(p => p !== 0 && Math.sign(p) !== -Math.sign(row.amount)))
			throw new AppError('INVALID', 'A part goes against the amount')
		const { ids } = await circleOf(db, userId)
		if (Object.keys(parts).some(member => !ids.includes(member)))
			throw new AppError('INVALID', 'A part belongs to someone outside the household')
		// It would not count, and the one who paid would carry it without being told.
		const among = (await amongIn(db, row)) ?? ids
		if (Object.entries(parts).some(([member, part]) => part !== 0 && !among.includes(member)))
			throw new AppError('INVALID', 'A part belongs to someone who joined after this purchase')
	}
	if (always && (category || incomeKind || shared !== undefined))
		await teachMerchant(
			db,
			userId,
			row.merchantKey,
			{
				...(category ? { category } : {}),
				...(incomeKind ? { incomeKind } : {}),
				...(shared === undefined ? {} : { shared }),
			},
			by,
		)
	await db
		.update(transactions)
		.set({
			...(category ? { category, categoryBy: by } : {}),
			...(incomeKind && row.amount > 0 ? { incomeKind } : {}),
			...(kind ? { kind, kindBy: 'user' as const } : {}),
			...(shared === undefined ? {} : { shared, sharedBy: 'user' as const }),
			...(note === undefined ? {} : { note }),
			...(refundExpected === undefined ? {} : { refundExpected, refundSince: refundExpected ? today() : null }),
			...(parts === undefined ? {} : { parts, ...(parts ? { shared: true, sharedBy: 'user' as const } : {}) }),
			updatedAt: sql`now()`,
		})
		.where(eq(transactions.id, id))
	if (kind || incomeKind || category) await refreshPerson(db, userId)
}

export const addToList = async (
	db: Executor,
	userId: string,
	input: { name: string; barcode?: string | null; qty?: number },
) => {
	const { householdId } = await shoppingScope(db, userId)
	// Without a chosen product the closest one is taken, so the list can be compared at once; it can be changed.
	const barcode =
		input.barcode === undefined ? ((await searchProducts(db, input.name, 1))[0]?.barcode ?? null) : input.barcode
	const [item] = await db
		.insert(listItems)
		.values({ userId, householdId, name: input.name, barcode, qty: input.qty ?? 1 })
		.returning()
	return item as NonNullable<typeof item>
}

export const addRecurring = async (
	db: Database,
	userId: string,
	input: {
		name: string
		amount: number
		cadence: 'monthly' | 'bimonthly' | 'quarterly' | 'yearly' | 'weekly'
		nextOn: string
		category?: Category
		endsOn?: string | null
		incomeKind?: IncomeKind
	},
	by: 'user' | 'ai' = 'user',
) => {
	if (!isDay(input.nextOn)) throw new AppError('INVALID', 'nextOn is not a day')
	if (input.endsOn && (!isDay(input.endsOn) || input.endsOn < input.nextOn))
		throw new AppError('INVALID', 'endsOn is not a day after nextOn')
	roomFor(
		await db.$count(recurrings, and(eq(recurrings.userId, userId), eq(recurrings.decided, true))),
		MOST.recurrings,
	)
	const abs = Math.abs(input.amount)
	const merchantKey = merchantKeyOf(input.name)
	const category =
		input.category ?? (await lastNamed(db, userId, merchantKey, 'expense')).category ?? categorize(input.name, -1)
	const [row] = await db
		.insert(recurrings)
		.values({
			userId,
			key: `manual:${crypto.randomUUID()}`,
			name: input.name,
			merchantKey,
			category: input.amount > 0 ? 'income' : category === 'income' ? 'other' : category,
			cadence: input.cadence,
			amount: input.amount,
			minAmount: abs,
			maxAmount: abs,
			dayOfMonth: Number(input.nextOn.slice(8)),
			firstOn: input.nextOn,
			lastOn: input.nextOn,
			nextOn: input.nextOn,
			endsOn: input.endsOn ?? null,
			incomeKind: input.amount > 0 ? (input.incomeKind ?? null) : null,
			seen: 0,
			confidence: 1,
			status: 'confirmed',
			decided: true,
			manual: true,
			chosen:
				by === 'ai'
					? []
					: [
							'name',
							...(['category', 'incomeKind', 'endsOn'] as const).filter(key => input[key] !== undefined && input[key]),
						],
		})
		.returning()
	await refreshPerson(db, userId)
	return row as NonNullable<typeof row>
}
