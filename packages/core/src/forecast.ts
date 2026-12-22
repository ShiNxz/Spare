/** What is left at the end of the month, and what the bank balance does until then. */
import { addDays, addMonths, type Cycle, type Day, dayIn, daysBetween, inCycle } from './dates'
import type { Recurring, Tx } from './finance-types'
import { median, placeOf, sumOf } from './money'
import { dueDays } from './recurring'

export interface ForecastInput {
	today: Day
	cycle: Cycle
	/** Newest history first or last, any order. Needs the last three cycles for the everyday average. */
	txs: readonly Tx[]
	recurring: readonly Recurring[]
	/** Money in bank and cash accounts now, or null when no account reports one. */
	balance: number | null
	/** Extra one-time changes for "what if": signed amounts on a day. */
	extra?: readonly { on: Day; amount: number }[]
}

export interface Due {
	key: string
	name: string
	on: Day
	amount: number
	category: string
	variable: boolean
}

export interface Forecast {
	received: number
	spent: number
	/** Still expected this month, from regular income. */
	expectedIncome: Due[]
	/** Automatic payments still to come this month. */
	expectedBills: Due[]
	/** Everyday spending expected for the days left, from the last months' average. Negative. */
	everyday: number
	/** Income minus everything, at the end of the month. */
	left: number
	/** What can still be spent without touching what is already promised: `left` before the everyday estimate. */
	free: number
	perDay: number
	daysLeft: number
	/** The bank balance day by day, today included; empty when no balance is known. */
	line: { on: Day; balance: number }[]
	lowest: { on: Day; balance: number } | null
	/** Card charges on their way to the bank, by day. */
	cardBills: { on: Day; amount: number }[]
}

const counts = (tx: Tx) => tx.kind === 'expense' || tx.kind === 'refund' || tx.kind === 'income'

/** Net spending of a list: expenses less refunds, as a negative number. */
export const netSpend = (txs: readonly Tx[]): number =>
	sumOf(txs.filter(tx => tx.kind === 'expense' || tx.kind === 'refund').map(tx => tx.amount))

/** A purchase counts in the month it was bought; an installment counts in the month it is charged. */
export const countsOn = (tx: Tx): Day => ((tx.installmentTotal ?? 0) > 1 ? tx.chargedOn : tx.bookedOn)

/** Everyday spending per day (not automatic, not one-off large buys): the median of the last cycles. */
export const everydayPerDay = (
	txs: readonly Tx[],
	recurring: readonly Recurring[],
	cycle: Cycle,
	today: Day,
): number => {
	const fixed = new Set(recurring.filter(r => r.status !== 'dismissed').map(r => r.merchantKey))
	const daily = txs.filter(
		tx =>
			tx.kind === 'expense' &&
			!fixed.has(tx.merchantKey) &&
			(tx.installmentTotal ?? 0) < 2 &&
			tx.bookedOn < cycle.start,
	)
	const length = daysBetween(cycle.start, cycle.end) + 1
	const windows: number[] = []
	for (let i = 1; i <= 3; i++) {
		const to = addDays(cycle.start, -1 - (i - 1) * length)
		const from = addDays(to, -length + 1)
		const part = daily.filter(tx => tx.bookedOn >= from && tx.bookedOn <= to)
		if (part.length === 0) continue
		// One washing machine must not make every day look expensive.
		const cap = Math.max(50_000, median(part.map(tx => Math.abs(tx.amount))) * 12)
		windows.push(sumOf(part.map(tx => Math.max(tx.amount, -cap))) / length)
	}
	if (windows.length > 0) return Math.round(median(windows))
	// No history before this month: this month's own pace, once there is a week of it.
	const now = txs.filter(
		tx => tx.kind === 'expense' && !fixed.has(tx.merchantKey) && inCycle(tx.bookedOn, cycle) && tx.bookedOn <= today,
	)
	const elapsed = daysBetween(cycle.start, today) + 1
	return elapsed >= 7 ? Math.round(sumOf(now.map(tx => tx.amount)) / elapsed) : 0
}

const usualChargeDay = (txs: readonly Tx[], accountId: string): number => {
	const days = txs
		.filter(tx => tx.accountId === accountId && tx.chargedOn !== tx.bookedOn)
		.map(tx => Number(tx.chargedOn.slice(8)))
	return days.length ? Math.round(median(days)) : 10
}

/** Up to six days away, either way. */
const NEAR = Array.from({ length: 13 }, (_, i) => i - 6)

const nextDom = (after: Day, dom: number): Day => {
	const here = dayIn(Number(after.slice(0, 4)), Number(after.slice(5, 7)) - 1, dom)
	return here > after ? here : addMonths(here, 1, dom)
}

export const forecast = (input: ForecastInput): Forecast => {
	const { today, cycle, txs, recurring, balance, extra = [] } = input
	const here = txs.filter(tx => counts(tx) && inCycle(countsOn(tx), cycle))
	const received = sumOf(here.filter(tx => tx.kind === 'income').map(tx => tx.amount))
	const spent = netSpend(here)

	const active = recurring.filter(r => r.status !== 'dismissed' && r.status !== 'ended')
	/** The amounts of each day at each merchant, smallest first: looking through all of them per item is quadratic. */
	const paid = new Map<string, number[]>()
	for (const [key, list] of Map.groupBy(here, tx => `${countsOn(tx)}:${tx.merchantKey}`))
		paid.set(
			key,
			list.map(tx => tx.amount).sort((a, b) => a - b),
		)
	const due: (Due & { item: Recurring })[] = active.flatMap(item => {
		// An installment already listed for this month (cards publish them ahead) is in `spent`.
		const room = Math.max(100, Math.abs(item.amount) * (item.variable ? 0.8 : 0.1))
		const least = item.amount > 0 ? Math.max(1, item.amount - room) : item.amount - room
		const most = item.amount < 0 ? Math.min(-1, item.amount + room) : item.amount + room
		const listed = (on: Day) =>
			NEAR.some(shift => {
				const amounts = paid.get(`${addDays(on, shift)}:${item.merchantKey}`) ?? []
				return (amounts[placeOf(amounts, least)] ?? Number.POSITIVE_INFINITY) <= most
			})
		// A few days late still counts as on its way, so it is not forgotten the day after it was due.
		return dueDays(item, addDays(today, -5), cycle.end)
			.filter(on => on >= cycle.start && !listed(on))
			.map(on => ({
				key: item.key,
				name: item.name,
				on: on < today ? today : on,
				amount: item.amount,
				category: item.category,
				variable: item.variable,
				item,
			}))
	})
	const expectedIncome = due.filter(d => d.amount > 0)
	const expectedBills = due.filter(d => d.amount < 0)
	const daysLeft = Math.max(0, daysBetween(today, cycle.end))
	const perDayAverage = everydayPerDay(txs, active, cycle, today)
	const everyday = Math.round(perDayAverage * daysLeft)
	const changes = sumOf(extra.filter(x => inCycle(x.on, cycle)).map(x => x.amount))
	const free =
		received + spent + sumOf(expectedIncome.map(d => d.amount)) + sumOf(expectedBills.map(d => d.amount)) + changes
	const left = free + everyday

	const billDays = new Map<Day, number>()
	for (const tx of txs)
		if (tx.accountKind === 'card' && tx.chargedOn > today && (tx.kind === 'expense' || tx.kind === 'refund'))
			billDays.set(tx.chargedOn, (billDays.get(tx.chargedOn) ?? 0) + tx.amount)

	const line: Forecast['line'] = []
	if (balance !== null) {
		const moves = new Map<Day, number>()
		const add = (on: Day, amount: number) => moves.set(on, (moves.get(on) ?? 0) + amount)
		for (const [on, amount] of billDays) add(on, amount)
		const chargeDays = new Map(
			[...new Set(due.map(d => d.item.accountId ?? ''))].map(id => [id, usualChargeDay(txs, id)]),
		)
		for (const d of due) {
			if (d.item.accountKind === 'card' && d.item.cadence !== 'installments')
				add(nextDom(d.on, chargeDays.get(d.item.accountId ?? '') ?? 10), d.amount)
			else add(d.on, d.amount)
		}
		for (const x of extra) add(x.on, x.amount)
		// Only what leaves the bank directly moves it daily; card spending from now on lands on the next bill.
		const recent = txs.filter(tx => tx.kind === 'expense' && tx.bookedOn > addDays(today, -90))
		const direct = sumOf(recent.filter(tx => tx.accountKind !== 'card').map(tx => tx.amount))
		const share = recent.length ? direct / (sumOf(recent.map(tx => tx.amount)) || 1) : 1
		let running = balance
		const horizon = Math.max(daysLeft, 0)
		for (let i = 0; i <= horizon; i++) {
			const on = addDays(today, i)
			running += moves.get(on) ?? 0
			if (i > 0) running += Math.round(perDayAverage * share)
			line.push({ on, balance: running })
		}
	}
	const lowest = line.length ? line.reduce((a, b) => (b.balance < a.balance ? b : a)) : null
	const strip = ({ item: _item, ...rest }: Due & { item: Recurring }): Due => rest
	return {
		received,
		spent,
		expectedIncome: expectedIncome.map(strip),
		expectedBills: expectedBills.map(strip),
		everyday,
		left,
		free,
		perDay: daysLeft > 0 ? Math.floor(Math.max(0, free) / daysLeft) : Math.max(0, free),
		daysLeft,
		line,
		lowest,
		cardBills: [...billDays].map(([on, amount]) => ({ on, amount })).sort((a, b) => (a.on < b.on ? -1 : 1)),
	}
}

/** What to put aside each month so a yearly payment is ready when it comes. */
export const setAsidePerMonth = (amount: number, nextOn: Day, today: Day): number => {
	const months = Math.max(1, Math.round(daysBetween(today, nextOn) / 30.4))
	return Math.ceil(Math.abs(amount) / Math.min(12, months) / 100) * 100
}

export interface BudgetLine {
	category: string
	/** This month's limit, with last month's surplus when it rolls over. Positive. */
	limit: number
	spent: number
	carried: number
	/** Where spending ends if it goes on at this pace. Positive. */
	projected: number
	state: 'ok' | 'fast' | 'over'
}

export const budgetLines = (input: {
	budgets: readonly { category: string; amount: number; rollover: boolean }[]
	txs: readonly Tx[]
	cycle: Cycle
	previous: Cycle
	today: Day
	/** Bills due later this month, per category: a paid rent is not a "pace". */
	bills?: readonly Due[]
	fixedMerchants?: ReadonlySet<string>
}): BudgetLine[] => {
	const spentIn = (category: string, cycle: Cycle, only?: (tx: Tx) => boolean) =>
		-netSpend(
			input.txs.filter(tx => tx.category === category && inCycle(countsOn(tx), cycle) && (only ? only(tx) : true)),
		)
	const total = daysBetween(input.cycle.start, input.cycle.end) + 1
	const elapsed = Math.min(total, Math.max(1, daysBetween(input.cycle.start, input.today) + 1))
	return input.budgets.map(budget => {
		const spent = Math.max(0, spentIn(budget.category, input.cycle))
		const had = input.txs.some(tx => inCycle(countsOn(tx), input.previous))
		const carried =
			budget.rollover && had ? Math.max(0, budget.amount - Math.max(0, spentIn(budget.category, input.previous))) : 0
		const limit = budget.amount + carried
		const fixed = input.fixedMerchants ?? new Set<string>()
		const paced = Math.max(
			0,
			spentIn(budget.category, input.cycle, tx => !fixed.has(tx.merchantKey)),
		)
		const coming = -sumOf((input.bills ?? []).filter(b => b.category === budget.category).map(b => b.amount))
		const projected = Math.round(spent - paced + (paced * total) / elapsed + coming)
		const state = spent > limit ? 'over' : projected > limit * 1.05 && spent > limit * 0.4 ? 'fast' : 'ok'
		return { category: budget.category, limit, spent, carried, projected, state }
	})
}

/** A steady monthly figure for someone whose income moves: the median of whole past months. */
export const steadyIncome = (
	txs: readonly Tx[],
	cycles: readonly Cycle[],
): { typical: number; low: number; months: number } => {
	const totals = cycles
		.map(cycle => sumOf(txs.filter(tx => tx.kind === 'income' && inCycle(tx.bookedOn, cycle)).map(tx => tx.amount)))
		.filter(total => total > 0)
	return { typical: Math.round(median(totals)), low: totals.length ? Math.min(...totals) : 0, months: totals.length }
}

/** Past a hundred years a day says nothing, and far enough past them there is no such date. */
const MONTHS_AHEAD = 1200

/** Months to a goal at a monthly pace, and the pace that meets a date. `readyOn` is null with no pace, or too slow a one. */
export const goalPlan = (goal: { target: number; saved: number; monthly: number; dueOn: Day | null }, today: Day) => {
	const rest = Math.max(0, goal.target - goal.saved)
	const months = goal.monthly > 0 ? Math.ceil(rest / goal.monthly) : null
	const until = goal.dueOn ? Math.max(1, Math.round(daysBetween(today, goal.dueOn) / 30.4)) : null
	const needed = until ? Math.ceil(rest / until / 100) * 100 : null
	return {
		rest,
		readyOn: rest === 0 ? today : months === null || months > MONTHS_AHEAD ? null : addMonths(today, months),
		neededMonthly: needed,
		onTrack: rest === 0 || needed === null || goal.monthly >= needed,
	}
}
