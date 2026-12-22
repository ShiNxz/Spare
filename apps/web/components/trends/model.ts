/** Months turned into what the trends screens show. Pure, so the page can run it on the server. */
import { CATEGORIES, type Category, daysBetween, INCOME_KINDS, type IncomeKind, sumOf } from 'core'
import type { Api } from 'backend-api'
import { fullDay, monthName, monthYear } from '@/lib/format'

export type Month = NonNullable<Awaited<ReturnType<Api['trends']['get']>>['data']>[number]
export type Merchant = Month['merchants'][number]

export const FIXED_COLOR = '#4b3bd3'
export const EVERYDAY_COLOR = '#8f84ec'
export const IN_COLOR = '#2fb673'
export const OUT_COLOR = '#4b3bd3'
/** The order is what keeps neighbours apart for colour-blind eyes too (checked with a validator): do not reorder. */
const SLOTS = ['#4b3bd3', '#ee8a2f', '#2f8df5', '#1fa971', '#8f84ec', '#e2559b']
export const OTHER_COLOR = '#c4bfdc'
export const INCOME_COLORS: Record<IncomeKind, string> = {
	salary: '#4b3bd3',
	self_employed: '#ee8a2f',
	allowance: '#2f8df5',
	other: '#1fa971',
}

export const keyOf = (month: Month) => month.cycle.start.slice(0, 7)
export const nameOf = (month: Month) => monthName(month.cycle.start)
export const net = (month: Month) => month.income - month.spent
export const share = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0)

/** Leading months from before the data starts are dropped, not shown as months of zero. */
export const known = (months: readonly Month[]) => {
	const first = months.findIndex(m => m.firstOn !== null)
	return first < 0 ? [] : months.slice(first)
}
/** A month that can be averaged: it is over, and the data covers it from its start. */
export const isFull = (month: Month, today: string) =>
	month.cycle.end < today && month.firstOn !== null && daysBetween(month.cycle.start, month.firstOn) <= 6

export const point = (month: Month, today: string) => ({
	key: keyOf(month),
	label: new Intl.DateTimeFormat('he-IL', { month: 'short', timeZone: 'UTC' }).format(new Date(month.cycle.start)),
	full: monthYear(month.cycle.start),
	note:
		month.cycle.end >= today
			? 'עד היום'
			: isFull(month, today)
				? undefined
				: month.firstOn
					? `הנתונים מתחילים ב-${fullDay(month.firstOn)}`
					: 'אין נתונים',
})
export type Point = ReturnType<typeof point> & { href?: string }

const amountIn = (month: Month, category: Category) => month.categories.find(c => c.category === category)?.amount ?? 0
export const average = (months: readonly Month[], pick: (month: Month) => number) =>
	months.length ? Math.round(sumOf(months.map(pick)) / months.length) : 0

/**
 * The categories that get a colour of their own: the six largest over everything known, so another range or month never
 * repaints them. The rest are one grey "other".
 */
export const slotsOf = (months: readonly Month[]) => {
	const totals = new Map<Category, number>()
	for (const month of months)
		for (const c of month.categories) totals.set(c.category, (totals.get(c.category) ?? 0) + c.amount)
	return [...totals]
		.sort((a, b) => b[1] - a[1])
		.slice(0, SLOTS.length)
		.map(([category], i) => ({ key: category, name: CATEGORIES[category], color: SLOTS[i] as string }))
}
export type Slot = ReturnType<typeof slotsOf>[number]
export const slotValues = (month: Month, slots: readonly Slot[]) => {
	const own = slots.map(slot => amountIn(month, slot.key))
	return [...own, sumOf(month.categories.map(c => c.amount)) - sumOf(own)]
}

export interface Change {
	category: Category
	now: number
	usual: number
	diff: number
	why: string | null
}

const usualMerchant = (others: readonly Month[], key: string) => {
	const found = others.flatMap(m => m.merchants.filter(x => x.key === key))
	return {
		amount: sumOf(found.map(f => f.amount)) / others.length,
		count: sumOf(found.map(f => f.count)) / others.length,
	}
}

/** The business behind a category's change, said only as far as the numbers go. */
const whyOf = (month: Month, others: readonly Month[], category: Category, up: boolean, open: boolean) => {
	const here = month.merchants.filter(m => m.category === category)
	const names = new Map(
		[...others.flatMap(m => m.merchants), ...here].filter(m => m.category === category).map(m => [m.key, m.name]),
	)
	let best: { name: string; diff: number; now?: Merchant; usual: { amount: number; count: number } } | null = null
	for (const [key, name] of names) {
		const now = here.find(m => m.key === key)
		const usual = usualMerchant(others, key)
		const diff = (now?.amount ?? 0) - usual.amount
		if (up ? diff > (best?.diff ?? 0) : diff < (best?.diff ?? 0)) best = { name, diff, now, usual }
	}
	if (!best) return null
	const { name, now, usual } = best
	const times = Math.round(usual.count)
	if (up) {
		if (usual.amount === 0) return `בעיקר ${name}, שלא היה בחודשים שהושוו`
		if (now && times >= 1 && now.count > times) return `יותר פעמים אצל ${name}: ${now.count} במקום ${times}`
		return `סכום גבוה מהרגיל אצל ${name}`
	}
	if (!now) return open ? `עוד לא היה החודש חיוב של ${name}` : `הפעם לא היה חיוב של ${name}`
	if (now.count < times) return `פחות פעמים אצל ${name}: ${now.count} במקום ${times}`
	return `סכום נמוך מהרגיל אצל ${name}`
}

export const changesOf = (month: Month, others: readonly Month[], today: string): Change[] => {
	if (!others.length) return []
	const all = new Set([month, ...others].flatMap(m => m.categories.map(c => c.category)))
	return [...all]
		.map(category => {
			const now = amountIn(month, category)
			const usual = average(others, m => amountIn(m, category))
			const diff = now - usual
			return {
				category,
				now,
				usual,
				diff,
				why: Math.abs(diff) >= 1000 ? whyOf(month, others, category, diff > 0, month.cycle.end >= today) : null,
			}
		})
		.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
}

/** The same business over several months. */
export const topMerchants = (months: readonly Month[]) => {
	const all = new Map<string, Merchant & { months: number }>()
	for (const month of months)
		for (const m of month.merchants) {
			const found = all.get(m.key)
			all.set(
				m.key,
				found
					? { ...found, amount: found.amount + m.amount, count: found.count + m.count, months: found.months + 1 }
					: { ...m, months: 1 },
			)
		}
	return [...all.values()].sort((a, b) => b.amount - a.amount)
}

export const incomeOf = (month: Month): Record<IncomeKind, number> => ({
	salary: month.salary,
	self_employed: month.selfEmployed,
	allowance: month.allowance,
	other: month.income - month.salary - month.selfEmployed - month.allowance,
})
export const incomeSeries = (months: readonly Month[]) =>
	(Object.keys(INCOME_KINDS) as IncomeKind[])
		.filter(kind => months.some(m => incomeOf(m)[kind] > 0))
		.map(kind => ({ key: kind, name: INCOME_KINDS[kind], color: INCOME_COLORS[kind] }))
