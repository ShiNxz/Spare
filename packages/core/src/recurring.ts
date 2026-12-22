/**
 * Finds automatic payments (and regular income) in a list of transactions: what, how much, how often, when next, and
 * when it ends. Pure rules, so every decision can be tested and explained.
 */
import { addDays, addMonths, type Day, dayOfMonth, daysBetween } from './dates'
import type { Recurring, Tx } from './finance-types'
import { median } from './money'
import type { Cadence } from './vocab'

/** Under this the app asks the person ("is this automatic?") instead of deciding. */
export const ASK_BELOW = 0.75
const KEEP_FROM = 0.45

const WINDOWS: { cadence: Cadence; days: number; slack: number; months: number }[] = [
	{ cadence: 'weekly', days: 7, slack: 1, months: 0 },
	{ cadence: 'monthly', days: 30.4, slack: 6, months: 1 },
	{ cadence: 'bimonthly', days: 60.9, slack: 9, months: 2 },
	{ cadence: 'quarterly', days: 91.3, slack: 12, months: 3 },
	{ cadence: 'yearly', days: 365.2, slack: 20, months: 12 },
]

/** Categories that are bills by nature: two sightings are enough to suggest one. */
const BILL_LIKE = new Set([
	'subscriptions',
	'communication',
	'insurance',
	'bills',
	'loans',
	'home',
	'kids',
	'donations',
])
/** Places people go back to. A changing amount there is a habit, however regular; only a fixed amount is a debit. */
const HABITS = new Set(['eating', 'groceries', 'transport', 'shopping', 'leisure', 'health', 'travel', 'other'])
/** One sighting in the history, yet probably once a year. Always asked about, never assumed. */
const YEARLY_TEXT =
	/ביטוח (רכב|דירה|מקיף|חובה)|רישוי|טסט|אגר[הת] (רכב|רישוי|רדיו)|שנתי|annual|yearly|דומיין|domain|godaddy|namecheap|דמי חבר/i

export const nextAfter = (last: Day, cadence: Cadence, dom: number): Day => {
	const window = WINDOWS.find(w => w.cadence === cadence)
	if (cadence === 'weekly') return addDays(last, 7)
	return addMonths(last, window?.months ?? 1, dom)
}

/** The typical day: the median, with days after the 25th and before the 5th read as one side of the month's turn. */
const typicalDay = (days: readonly Day[]): number => {
	const doms = days.map(dayOfMonth)
	const wraps = doms.some(d => d >= 26) && doms.some(d => d <= 5)
	const value = Math.round(median(wraps ? doms.map(d => (d <= 5 ? d + 31 : d)) : doms))
	return value > 31 ? value - 31 : Math.max(1, value)
}

interface Fit {
	cadence: Cadence
	/** Share of gaps that fit the cadence (a skipped month still fits as two). */
	regular: number
}

const fitCadence = (days: readonly Day[]): Fit | null => {
	const gaps = days.slice(1).map((day, i) => daysBetween(days[i] as Day, day))
	if (gaps.length === 0) return null
	let best: Fit | null = null
	for (const window of WINDOWS) {
		const near = gaps.filter(gap => Math.abs(gap - window.days) <= window.slack).length
		const skipped = gaps.filter(gap => {
			const times = Math.round(gap / window.days)
			return times >= 2 && times <= 3 && Math.abs(gap - times * window.days) <= window.slack
		}).length
		// A skip counts for less, and only beside real hits: otherwise every bimonthly bill would look monthly.
		if (near === 0 || (gaps.length > 1 && near < skipped)) continue
		const regular = (near + skipped * 0.6) / gaps.length
		if (!best || regular > best.regular) best = { cadence: window.cadence, regular }
	}
	return best && best.regular >= 0.7 ? best : null
}

/** Groups amounts within 4% of each other: two subscriptions at one merchant (Apple, Google) are two series. */
const clusterByAmount = (txs: readonly Tx[]): Tx[][] => {
	const clusters: { center: number; items: Tx[] }[] = []
	for (const tx of [...txs].sort((a, b) => Math.abs(a.amount) - Math.abs(b.amount))) {
		const last = clusters[clusters.length - 1]
		if (last && Math.abs(Math.abs(tx.amount) - last.center) <= Math.max(100, last.center * 0.04)) {
			last.items.push(tx)
			// They come smallest first, so the median is the middle one. Sorting them again each time is quadratic.
			const mid = last.items.length >> 1
			const [low, high] = [last.items[last.items.length % 2 ? mid : mid - 1], last.items[mid]]
			last.center = (Math.abs(low?.amount ?? 0) + Math.abs(high?.amount ?? 0)) / 2
		} else clusters.push({ center: Math.abs(tx.amount), items: [tx] })
	}
	return clusters.map(c => c.items.sort((a, b) => (a.bookedOn < b.bookedOn ? -1 : 1)))
}

const build = (txs: readonly Tx[], fit: Fit, keySuffix: string): Recurring | null => {
	const sorted = [...txs].sort((a, b) => (a.bookedOn < b.bookedOn ? -1 : 1))
	const first = sorted[0]
	const last = sorted[sorted.length - 1]
	if (!first || !last) return null
	const amounts = sorted.map(t => t.amount)
	const typical = Math.round(median(amounts.slice(-4)))
	const magnitudes = amounts.map(Math.abs)
	const min = Math.min(...magnitudes)
	const max = Math.max(...magnitudes)
	// A subscription that got more expensive once is still a fixed price: the new one, not something in between.
	const moves = amounts.slice(1).filter((a, i) => Math.abs(a - (amounts[i] as number)) > Math.abs(a) * 0.02).length
	const stepped = sorted.length >= 5 && moves <= sorted.length / 5
	const spread = typical === 0 ? 1 : stepped ? 0 : median(amounts.map(a => Math.abs(a - typical))) / Math.abs(typical)
	const variable = spread > 0.02
	const days = sorted.map(t => t.bookedOn)
	const dom = typicalDay(days)
	const enough = Math.min(1, sorted.length / (fit.cadence === 'yearly' ? 3 : 5))
	const steady = spread <= 0.02 ? 1 : spread <= 0.15 ? 0.8 : spread <= 0.5 ? 0.55 : 0.2
	const bill =
		BILL_LIKE.has(last.category) || last.incomeKind === 'salary' || last.incomeKind === 'allowance' ? 0.15 : 0
	const confidence = Math.min(1, 0.4 * fit.regular + 0.25 * enough + 0.3 * steady + bill)
	return {
		key: `${last.amount < 0 ? 'out' : 'in'}:${last.merchantKey}${keySuffix}`,
		name: last.description,
		merchantKey: last.merchantKey,
		accountId: last.accountId,
		accountKind: last.accountKind,
		category: last.category,
		cadence: fit.cadence,
		amount: variable ? typical : last.amount,
		minAmount: min,
		maxAmount: max,
		variable,
		dayOfMonth: dom,
		firstOn: first.bookedOn,
		lastOn: last.bookedOn,
		nextOn: nextAfter(last.bookedOn, fit.cadence, dom),
		endsOn: null,
		seen: sorted.length,
		confidence: Math.round(confidence * 100) / 100,
		incomeKind: last.incomeKind,
	}
}

/** One purchase paid in parts: the merchant, how many parts, and the month of the first. */
const planKey = (tx: Tx): string | null => {
	if (!tx.installmentTotal || tx.installmentTotal < 2 || !tx.installmentNumber || tx.amount >= 0) return null
	// The same purchase repeats its total, while two purchases at one shop differ by it or by the monthly amount.
	const start = addMonths(tx.chargedOn, 1 - tx.installmentNumber, 1).slice(0, 7)
	return `${tx.merchantKey}:${tx.installmentTotal}:${start}`
}

const installments = (txs: readonly Tx[]): Recurring[] => {
	const plans = Map.groupBy(
		txs.filter(tx => planKey(tx)),
		tx => planKey(tx) as string,
	)
	const out: Recurring[] = []
	for (const [key, items] of plans) {
		const last = items.reduce((a, b) => ((a.installmentNumber ?? 0) >= (b.installmentNumber ?? 0) ? a : b))
		const left = (last.installmentTotal as number) - (last.installmentNumber as number)
		const dom = dayOfMonth(last.chargedOn)
		out.push({
			key: `inst:${key}`,
			name: last.description,
			merchantKey: last.merchantKey,
			accountId: last.accountId,
			accountKind: last.accountKind,
			category: last.category,
			cadence: 'installments',
			amount: last.amount,
			minAmount: Math.abs(last.amount),
			maxAmount: Math.abs(last.amount),
			variable: false,
			dayOfMonth: dom,
			firstOn: addMonths(last.chargedOn, 1 - (last.installmentNumber as number), dom),
			lastOn: last.chargedOn,
			nextOn: left > 0 ? addMonths(last.chargedOn, 1, dom) : last.chargedOn,
			endsOn: addMonths(last.chargedOn, left, dom),
			seen: last.installmentNumber as number,
			confidence: 1,
			incomeKind: null,
			status: left > 0 ? undefined : 'ended',
		})
	}
	return out
}

/** A series whose next charge is this late is over (unless the person says otherwise). */
export const isStale = (item: Pick<Recurring, 'nextOn' | 'cadence'>, today: Day): boolean => {
	const grace = item.cadence === 'weekly' ? 10 : item.cadence === 'yearly' ? 60 : item.cadence === 'monthly' ? 35 : 45
	return daysBetween(item.nextOn, today) > grace
}

export const detectRecurring = (all: readonly Tx[], today: Day): Recurring[] => {
	const usable = all.filter(
		tx => !tx.pending && tx.amount !== 0 && (tx.kind === 'expense' || tx.kind === 'income') && tx.category !== 'cash',
	)
	const out = installments(usable)
	const groups = Map.groupBy(
		usable.filter(tx => (tx.installmentTotal ?? 0) < 2),
		tx => `${tx.amount < 0 ? 'out' : 'in'}:${tx.merchantKey}`,
	)
	for (const group of groups.values()) {
		group.sort((a, b) => (a.bookedOn < b.bookedOn ? -1 : 1))
		const days = [...new Set(group.map(t => t.bookedOn))]
		const whole = days.length === group.length ? fitCadence(days) : null
		const found: Recurring[] = []
		// Weekly for the whole merchant only with a steady amount: a weekly supermarket trip is a habit, not a debit.
		const series = whole ? build(group, whole, '') : null
		if (
			series &&
			!(whole?.cadence === 'weekly' && series.variable) &&
			(group.length >= 3 ||
				(BILL_LIKE.has(series.category) && whole?.cadence !== 'weekly') ||
				whole?.cadence === 'yearly')
		)
			found.push(series)
		else if (group.length >= 3) {
			for (const cluster of clusterByAmount(group)) {
				if (cluster.length < 3) continue
				const fit = fitCadence([...new Set(cluster.map(t => t.bookedOn))])
				if (!fit || fit.cadence === 'weekly') continue
				const item = build(cluster, fit, `:${Math.round(Math.abs(cluster[cluster.length - 1]?.amount ?? 0) / 100)}`)
				// Same price at a shop is weaker evidence than a merchant that only ever charges monthly.
				if (item)
					found.push({
						...item,
						confidence: Math.round(item.confidence * (BILL_LIKE.has(item.category) ? 1 : 0.75) * 100) / 100,
					})
			}
		}
		const only = group.length === 1 ? group[0] : undefined
		if (only && only.amount < 0 && YEARLY_TEXT.test(only.description)) {
			const item = build(group, { cadence: 'yearly', regular: 1 }, '')
			if (item) found.push({ ...item, confidence: 0.5 })
		}
		for (const item of found) {
			if (item.confidence < KEEP_FROM) continue
			if (item.variable && item.amount < 0 && HABITS.has(item.category)) continue
			out.push(isStale(item, today) ? { ...item, status: 'ended' } : item)
		}
	}
	return out.sort((a, b) => (a.nextOn < b.nextOn ? -1 : a.nextOn > b.nextOn ? 1 : a.amount - b.amount))
}

/** Every day in [from, to] this item is due. */
export const dueDays = (
	item: Pick<Recurring, 'nextOn' | 'cadence' | 'dayOfMonth' | 'endsOn'> & { status?: string },
	from: Day,
	to: Day,
): Day[] => {
	if (item.status === 'ended' || item.status === 'dismissed') return []
	const out: Day[] = []
	let day = item.nextOn
	for (let i = 0; i < 400 && day <= to; i++) {
		if (item.endsOn && day > item.endsOn) break
		if (day >= from) out.push(day)
		day = nextAfter(day, item.cadence, item.dayOfMonth)
	}
	return out
}

/** What one item costs per month on average: a yearly 1,200 is 100 a month. */
export const monthlyShare = (item: Pick<Recurring, 'amount' | 'cadence'>): number => {
	const months = { weekly: 7 / 30.4, monthly: 1, installments: 1, bimonthly: 2, quarterly: 3, yearly: 12 }[item.cadence]
	return Math.round(item.amount / months)
}

/** The charges one item was found from, oldest first: the same grouping detection uses. */
export const chargesOf = (
	item: Pick<Recurring, 'key' | 'merchantKey' | 'amount' | 'minAmount' | 'maxAmount'>,
	txs: readonly Tx[],
): Tx[] => {
	const plan = item.key.startsWith('inst:')
	// A suffix after the merchant means several series at one merchant, told apart by amount.
	const several = !plan && /^(in|out):/.test(item.key) && item.key !== `${item.key.split(':')[0]}:${item.merchantKey}`
	return txs
		.filter(tx => {
			if (tx.merchantKey !== item.merchantKey || (tx.kind !== 'expense' && tx.kind !== 'income')) return false
			if (plan) return `inst:${planKey(tx)}` === item.key
			const size = Math.abs(tx.amount)
			return (
				(tx.installmentTotal ?? 0) < 2 &&
				Math.sign(tx.amount) === Math.sign(item.amount) &&
				(!several || (size >= item.minAmount * 0.98 && size <= item.maxAmount * 1.02))
			)
		})
		.sort((a, b) => (a.bookedOn < b.bookedOn ? -1 : a.bookedOn > b.bookedOn ? 1 : a.chargedOn < b.chargedOn ? -1 : 1))
}
