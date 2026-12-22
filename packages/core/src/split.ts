/** Who paid, who owes: households and groups. */
import { splitByWeights, sumOf } from './money'

export interface SharedExpense {
	/** The member who paid. */
	payer: string
	/** What it cost. Positive; a refund is negative. */
	amount: number
	/** Exact parts per member when they were set by hand or by receipt items. They add up to `amount`. */
	parts?: Record<string, number> | null
}

export interface Transfer {
	from: string
	to: string
	amount: number
}

export const partsOf = (
	expense: SharedExpense,
	members: readonly { id: string; weight: number }[],
): Record<string, number> => {
	if (expense.parts && Object.keys(expense.parts).length) return expense.parts
	const parts = splitByWeights(
		expense.amount,
		members.map(m => m.weight),
	)
	return Object.fromEntries(members.map((m, i) => [m.id, parts[i] ?? 0]))
}

/**
 * What each person of a home carries of one purchase. Only the people in `among` count: a part of anyone else is
 * closed, and stays with the one who paid instead of being divided again. All of it is the payer's when they are not
 * in `among` themselves.
 */
export const homeParts = (
	expense: SharedExpense & { among: readonly string[] },
	members: readonly { id: string; weight: number }[],
): Record<string, number> => {
	const here = new Set(expense.among)
	const out: Record<string, number> = { [expense.payer]: expense.amount }
	if (!here.has(expense.payer)) return out
	const parts = partsOf(
		expense,
		members.filter(m => here.has(m.id)),
	)
	for (const [id, part] of Object.entries(parts)) {
		if (id === expense.payer || !here.has(id)) continue
		out[id] = part
		out[expense.payer] = (out[expense.payer] ?? 0) - part
	}
	return out
}

/** Positive: this member is owed. Everything adds up to zero. */
export const balances = (
	members: readonly { id: string; weight: number }[],
	expenses: readonly SharedExpense[],
	paid: readonly Transfer[] = [],
): Record<string, number> => {
	const out: Record<string, number> = Object.fromEntries(members.map(m => [m.id, 0]))
	const add = (id: string, amount: number) => {
		out[id] = (out[id] ?? 0) + amount
	}
	for (const expense of expenses) {
		add(expense.payer, expense.amount)
		for (const [id, part] of Object.entries(partsOf(expense, members))) add(id, -part)
	}
	for (const transfer of paid) {
		add(transfer.from, transfer.amount)
		add(transfer.to, -transfer.amount)
	}
	return out
}

/** The fewest simple payments that settle everyone (largest debt to largest credit). */
export const settle = (net: Record<string, number>): Transfer[] => {
	const owe = Object.entries(net)
		.filter(([, n]) => n < 0)
		.map(([id, n]) => ({ id, n: -n }))
		.sort((a, b) => b.n - a.n)
	const due = Object.entries(net)
		.filter(([, n]) => n > 0)
		.map(([id, n]) => ({ id, n }))
		.sort((a, b) => b.n - a.n)
	const out: Transfer[] = []
	let i = 0
	let j = 0
	while (i < owe.length && j < due.length) {
		const from = owe[i] as { id: string; n: number }
		const to = due[j] as { id: string; n: number }
		const amount = Math.min(from.n, to.n)
		if (amount > 0) out.push({ from: from.id, to: to.id, amount })
		from.n -= amount
		to.n -= amount
		if (from.n === 0) i++
		if (to.n === 0) j++
	}
	return out
}

/**
 * A receipt split by item: each item is shared equally by the people who had it, and what the items do not cover
 * (tip, service, a discount) follows each person's share of the items.
 */
export const splitReceipt = (
	total: number,
	items: readonly { price: number; who: readonly string[] }[],
): Record<string, number> => {
	const sums = new Map<string, number>()
	for (const item of items) {
		const parts = splitByWeights(
			item.price,
			item.who.map(() => 1),
		)
		for (const [i, id] of item.who.entries()) sums.set(id, (sums.get(id) ?? 0) + (parts[i] ?? 0))
	}
	const ids = [...sums.keys()]
	const values = ids.map(id => sums.get(id) ?? 0)
	const rest = splitByWeights(total - sumOf(values), values)
	return Object.fromEntries(ids.map((id, i) => [id, (values[i] ?? 0) + (rest[i] ?? 0)]))
}
