/** What the budget screens share: their data's types, links into the transactions, and the pace of one budget. */
import type { Api } from 'backend-api'
import { addDays, type Category, type Cycle, type Day, daysBetween } from 'core'

type Data<T extends (...args: never[]) => Promise<{ data: unknown }>> = NonNullable<Awaited<ReturnType<T>>['data']>
export type Budgets = Data<Api['budgets']['get']>
export type BudgetLine = Budgets['lines'][number]
export type Overview = Data<Api['overview']['get']>
export type Month = Data<Api['trends']['get']>[number]

export const VIEWS = [
	{ value: 'month', label: 'החודש' },
	{ value: 'what-if', label: 'מה אם' },
	{ value: 'history', label: 'חודשים והכנסות' },
] as const
export type View = (typeof VIEWS)[number]['value']

export const spendHref = (cycle: Cycle, category?: Category) =>
	`/transactions?${new URLSearchParams({ ...(category ? { category } : {}), from: cycle.start, to: cycle.end, show: 'expense' })}`

export const spentIn = (month: Month, category: Category) =>
	month.categories.find(c => c.category === category)?.amount ?? 0

/** Saves one budget; an amount of 0 removes it. The API takes spending categories only. */
export const putBudget = (api: Api, category: Category, amount: number, rollover?: boolean) =>
	api.budgets.put({
		category: category as Exclude<Category, 'income'>,
		amount,
		...(rollover === undefined ? {} : { rollover }),
	})

export type Pace =
	| { kind: 'over'; by: number }
	| { kind: 'used' }
	| { kind: 'fast'; endsOn: Day; by: number }
	| { kind: 'edge' }
	| { kind: 'ok'; spare: number }

/** Where a budget is heading. The first week of a month is too short to name a day, unless the server already warns. */
export const paceOf = (line: BudgetLine, cycle: Cycle, today: Day): Pace => {
	const rest = line.limit - line.spent
	if (rest < 0) return { kind: 'over', by: -rest }
	if (rest === 0) return { kind: 'used' }
	const daysLeft = daysBetween(today, cycle.end)
	const over = line.projected - line.limit
	if (over > 0 && daysLeft > 0) {
		if (line.state === 'fast' || daysBetween(cycle.start, today) >= 7) {
			const perDay = (line.projected - line.spent) / daysLeft
			const endsOn = addDays(today, Math.min(daysLeft, Math.max(1, Math.ceil(rest / perDay))))
			return line.state === 'fast' ? { kind: 'fast', endsOn, by: over } : { kind: 'edge' }
		}
	}
	return { kind: 'ok', spare: Math.max(0, daysLeft === 0 ? rest : line.limit - line.projected) }
}
