/** Demo mode: a made-up year in accounts of its own, removed in one step. */
import { demoTransactions, today } from 'core'
import {
	and,
	alerts,
	bankAccounts,
	budgets,
	type Database,
	eq,
	goalDeposits,
	goals,
	inArray,
	isNull,
	merchantRules,
	profiles,
	recurrings,
	transactions,
} from 'db'
import { refreshPerson, saveTransactions } from './finance'

const KEYS = ['demo:bank', 'demo:card']
const GOAL = { name: 'יפן באביב', icon: 'plane', target: 1_800_000, monthly: 90_000 }
const DEPOSIT = { amount: 720_000, on: '2026-01-01' }
const BUDGETS = [
	{ category: 'groceries', amount: 180_000, rollover: true },
	{ category: 'eating', amount: 50_000 },
	{ category: 'transport', amount: 90_000 },
] as const

export const removeDemo = async (db: Database, userId: string) => {
	await db.transaction(async tx => {
		const accounts = await tx
			.select({ id: bankAccounts.id })
			.from(bankAccounts)
			.where(and(eq(bankAccounts.userId, userId), inArray(bankAccounts.externalKey, KEYS)))
		if (accounts.length)
			await tx.delete(bankAccounts).where(
				inArray(
					bankAccounts.id,
					accounts.map(a => a.id),
				),
			)
		const left = await tx
			.select({ id: transactions.id })
			.from(transactions)
			.where(eq(transactions.userId, userId))
			.limit(1)
		// What was made on top of the demo goes with it, unless real data is there too.
		if (left.length === 0) {
			for (const table of [recurrings, budgets, goals, merchantRules, alerts])
				await tx.delete(table).where(eq(table.userId, userId))
		}
		// The demo's own goal and budgets go in any case: beside real data nothing would say they are made up.
		const made = await tx
			.select({ id: goals.id })
			.from(goals)
			.innerJoin(goalDeposits, eq(goalDeposits.goalId, goals.id))
			.where(
				and(
					eq(goals.userId, userId),
					eq(goals.name, GOAL.name),
					eq(goals.target, GOAL.target),
					eq(goalDeposits.amount, DEPOSIT.amount),
					eq(goalDeposits.on, DEPOSIT.on),
				),
			)
		for (const { id } of made) await tx.delete(goals).where(eq(goals.id, id))
		for (const { category, amount } of BUDGETS)
			await tx
				.delete(budgets)
				.where(and(eq(budgets.userId, userId), eq(budgets.category, category), eq(budgets.amount, amount)))
		await tx.update(profiles).set({ demo: false }).where(eq(profiles.userId, userId))
	})
	await refreshPerson(db, userId)
}

export const startDemo = async (db: Database, userId: string) => {
	await db
		.insert(profiles)
		.values({ userId, demo: true })
		.onConflictDoUpdate({ target: profiles.userId, set: { demo: true } })
	const list = demoTransactions(today())
	for (const kind of ['bank', 'card'] as const) {
		const [account] = await db
			.insert(bankAccounts)
			.values({
				userId,
				kind,
				name: kind === 'bank' ? 'בנק לדוגמה' : 'כרטיס לדוגמה',
				number: kind === 'bank' ? '4821' : '1190',
				externalKey: `demo:${kind}`,
				balance: kind === 'bank' ? 684_000 : null,
				balanceAt: new Date(),
			})
			.onConflictDoNothing()
			.returning()
		if (!account) continue
		await saveTransactions(
			db,
			account,
			list
				.filter(tx => tx.account === kind)
				.map((tx, i) => ({
					externalKey: `demo:${i}`,
					bookedOn: tx.on,
					chargedOn: tx.chargedOn,
					amount: tx.amount,
					description: tx.description,
					installmentNumber: tx.installment?.[0] ?? null,
					installmentTotal: tx.installment?.[1] ?? null,
					source: 'demo' as const,
				})),
		)
	}
	const [any] = await db
		.select({ id: goals.id })
		.from(goals)
		.where(and(eq(goals.userId, userId), isNull(goals.householdId)))
		.limit(1)
	if (!any) {
		const [goal] = await db
			.insert(goals)
			.values({ userId, ...GOAL })
			.returning()
		if (goal) await db.insert(goalDeposits).values({ goalId: goal.id, userId, ...DEPOSIT })
		await db
			.insert(budgets)
			.values(BUDGETS.map(budget => ({ userId, ...budget })))
			.onConflictDoNothing()
	}
	await refreshPerson(db, userId)
}
