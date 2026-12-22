/** What is worth telling the person. Each alert has a key: the same event is told once. */
import { addDays, type Cycle, type Day, daysBetween, inCycle } from './dates'
import type { Recurring, Tx } from './finance-types'
import type { BudgetLine, Forecast } from './forecast'
import { formatIls, placeOf, sumOf } from './money'
import { CATEGORIES, type AlertKind, type Category } from './vocab'

export interface NewAlert {
	kind: AlertKind
	key: string
	title: string
	body: string
	url: string
	/** `high` is pushed to the phone right away, `low` waits in the list. */
	level: 'high' | 'low'
	transactionId?: string
}

const shortDay = (day: Day) => `${Number(day.slice(8))}.${Number(day.slice(5, 7))}`

export interface AlertInput {
	today: Day
	cycle: Cycle
	txs: readonly Tx[]
	recurring: readonly Recurring[]
	forecast: Forecast | null
	budgets: readonly BudgetLine[]
	/** Refunds the person said they expect: from which transaction, and since when. */
	refundsExpected: readonly { txId: string; name: string; amount: number; since: Day }[]
	/** Balance under which the app warns. */
	floor: number
	/** Only things that happened since then: a first import must not send a year of alerts. */
	since: Day
	/** The first day of history: a merchant is "new" only when there is history to compare with. */
	historyFrom: Day
}

/** "Charged twice" is told at most this many times for one shop and day: thousands help nobody. */
const TWICE_MAX = 3
/** How many earlier charges at a shop say what is usual there. Keeping tens of thousands in order takes seconds. */
const USUAL_OF = 200
const REPEATS_BY_NATURE = new Set<Category>(['transport', 'cash', 'eating', 'groceries'])

/** The median of a list that is sorted already. */
const middle = (sorted: readonly number[]): number =>
	((sorted[(sorted.length - 1) >> 1] ?? 0) + (sorted[sorted.length >> 1] ?? 0)) / 2

export const findAlerts = (input: AlertInput): NewAlert[] => {
	const { today, cycle, txs, recurring, forecast, since } = input
	const out: NewAlert[] = []
	const real = txs.filter(tx => tx.kind === 'expense' && !tx.pending)
	// By id within a day: the order must not depend on how the rows arrived, or a pair is told once from each side.
	const byMerchant = Map.groupBy(
		[...real].sort((a, b) => (a.bookedOn === b.bookedOn ? (a.id < b.id ? -1 : 1) : a.bookedOn < b.bookedOn ? -1 : 1)),
		tx => tx.merchantKey,
	)
	const series = Map.groupBy(
		recurring.filter(r => r.amount < 0 && r.cadence !== 'installments' && r.status !== 'dismissed'),
		r => r.merchantKey,
	)

	for (const [merchant, list] of byMerchant) {
		// What came before each charge, kept as the list goes on: looking back over all of it each time is quadratic.
		const past: number[] = []
		const latest = new Map<string, Tx>()
		const twice = new Map<Day, number>()
		list.forEach((tx, i) => {
			const same = `${tx.accountId}:${tx.amount}`
			const twin = latest.get(same)
			const usual = middle(past)
			latest.set(same, tx)
			past.splice(placeOf(past, -tx.amount), 0, -tx.amount)
			const old = list[i - USUAL_OF]
			if (old) past.splice(placeOf(past, -old.amount), 1)
			if (tx.bookedOn < since) return
			const url = `/transactions/${tx.id}`
			const plan = (tx.installmentTotal ?? 0) > 1
			if (
				twin &&
				(twice.get(tx.bookedOn) ?? 0) < TWICE_MAX &&
				daysBetween(twin.bookedOn, tx.bookedOn) <= 2 &&
				!plan &&
				Math.abs(tx.amount) >= 2_000 &&
				!(REPEATS_BY_NATURE.has(tx.category) && Math.abs(tx.amount) < 10_000)
			) {
				twice.set(tx.bookedOn, (twice.get(tx.bookedOn) ?? 0) + 1)
				out.push({
					kind: 'duplicate',
					key: `dup:${tx.id}`,
					level: 'high',
					transactionId: tx.id,
					url,
					title: 'אולי חויבת פעמיים',
					body: `${tx.description}: ${formatIls(-tx.amount, true)} ב-${shortDay(twin.bookedOn)} ושוב ב-${shortDay(tx.bookedOn)}`,
				})
			}
			if (i === 0 && !plan && daysBetween(input.historyFrom, tx.bookedOn) >= 60 && -tx.amount >= 30_000)
				out.push({
					kind: 'unknown_merchant',
					key: `new:${tx.id}`,
					level: 'high',
					transactionId: tx.id,
					url,
					title: 'חיוב מבית עסק חדש',
					body: `${tx.description}: ${formatIls(-tx.amount, true)}. זה שלך?`,
				})
			if (i >= 4 && !plan && -tx.amount > usual * 2.5 && -tx.amount - usual >= 15_000)
				out.push({
					kind: 'unusual_amount',
					key: `odd:${tx.id}`,
					level: 'high',
					transactionId: tx.id,
					url,
					title: 'סכום גבוה מהרגיל',
					body: `${tx.description}: ${formatIls(-tx.amount, true)}, לעומת ${formatIls(usual)} בדרך כלל`,
				})
		})
		// Price changes and returns are about series, so they look at the merchant's regular item.
		const item = series.get(merchant)?.[0]
		const last = list[list.length - 1]
		if (!item || !last || last.bookedOn < since || (last.installmentTotal ?? 0) > 1) continue
		const url = `/transactions/${last.id}`
		const older = list.slice(0, -1)
		const steady = older.slice(-3)
		const previous = steady[steady.length - 1]
		if (previous && steady.length >= 2 && steady.every(t => Math.abs(t.amount - previous.amount) <= 50)) {
			const rise = previous.amount - last.amount
			if (rise >= 100 && rise / -previous.amount >= 0.03 && rise / -previous.amount < 1.5)
				out.push({
					kind: 'price_up',
					key: `up:${last.id}`,
					level: 'high',
					transactionId: last.id,
					url,
					title: 'תשלום קבוע התייקר',
					body: `${last.description}: ${formatIls(-previous.amount, true)} ← ${formatIls(-last.amount, true)}`,
				})
		}
		const cadenceDays = { weekly: 7, monthly: 30, bimonthly: 61, quarterly: 91, yearly: 365, installments: 30 }[
			item.cadence
		]
		const beforeLast = older[older.length - 1]
		if (
			beforeLast &&
			older.length >= 2 &&
			item.cadence !== 'yearly' &&
			daysBetween(beforeLast.bookedOn, last.bookedOn) > cadenceDays * 2.6
		)
			out.push({
				kind: 'revived',
				key: `back:${last.id}`,
				level: 'high',
				transactionId: last.id,
				url,
				title: 'מנוי חזר לחייב',
				body: `${last.description} חייב ${formatIls(-last.amount, true)} אחרי הפסקה מ-${shortDay(beforeLast.bookedOn)}`,
			})
	}

	for (const item of recurring) {
		if (item.status === 'dismissed' || item.cadence === 'installments') continue
		if (
			item.amount < 0 &&
			item.status !== 'ended' &&
			item.seen > 0 &&
			item.seen <= 3 &&
			item.cadence !== 'yearly' &&
			item.firstOn >= addDays(since, -100) &&
			daysBetween(input.historyFrom, item.firstOn) >= 45
		)
			out.push({
				kind: 'new_recurring',
				key: `rec:${item.key}`,
				level: 'low',
				url: '/recurring',
				title: 'תשלום קבוע חדש',
				body: `${item.name}: ${formatIls(-item.amount, true)}. נראה שזה יורד מעכשיו באופן קבוע`,
			})
		const late = daysBetween(item.nextOn, today)
		if (item.status !== 'ended' && late > 5 && late <= 30 && item.confidence >= 0.75 && item.cadence !== 'weekly')
			out.push(
				item.amount > 0
					? {
							kind: 'income_missing',
							key: `inc:${item.key}:${item.nextOn}`,
							level: 'high',
							url: '/recurring',
							title: 'הכנסה קבועה עוד לא נכנסה',
							body: `${item.name} היה צפוי ב-${shortDay(item.nextOn)}`,
						}
					: {
							kind: 'missing_recurring',
							key: `miss:${item.key}:${item.nextOn}`,
							level: 'low',
							url: '/recurring',
							title: 'תשלום קבוע לא ירד',
							body: `${item.name} היה צפוי ב-${shortDay(item.nextOn)}, ${formatIls(-item.amount)}`,
						},
			)
		const ahead = daysBetween(today, item.nextOn)
		if (item.status !== 'ended' && item.cadence === 'yearly' && item.amount < 0 && ahead >= 0 && ahead <= 30)
			out.push({
				kind: 'yearly_soon',
				key: `year:${item.key}:${item.nextOn}`,
				level: 'high',
				url: '/recurring',
				title: 'תשלום שנתי מתקרב',
				body: `${item.name}: ${formatIls(-item.amount)} ב-${shortDay(item.nextOn)}`,
			})
	}

	const lowest = forecast?.lowest
	if (lowest && lowest.balance < input.floor)
		out.push({
			kind: 'overdraft',
			key: `low:${cycle.start}:${lowest.on.slice(0, 7)}`,
			level: 'high',
			url: '/',
			title: lowest.balance < 0 ? 'צפוי מינוס בעו״ש' : 'היתרה צפויה לרדת',
			body: `לפי התחזית, ב-${shortDay(lowest.on)} היתרה תהיה בערך ${formatIls(lowest.balance)}`,
		})

	for (const line of input.budgets) {
		const name = CATEGORIES[line.category as Category] ?? line.category
		if (line.state === 'over')
			out.push({
				kind: 'budget_pace',
				key: `over:${line.category}:${cycle.start}`,
				level: 'high',
				url: '/budgets',
				title: `התקציב של ${name} נגמר`,
				body: `הוצאת ${formatIls(line.spent)} מתוך ${formatIls(line.limit)}`,
			})
		else if (line.state === 'fast')
			out.push({
				kind: 'budget_pace',
				key: `fast:${line.category}:${cycle.start}`,
				level: 'low',
				url: '/budgets',
				title: `${name}: הקצב מהיר מהתקציב`,
				body: `בקצב הזה ההוצאה תגיע ל-${formatIls(line.projected)} מתוך ${formatIls(line.limit)}`,
			})
	}

	const fees = real.filter(tx => tx.category === 'fees' && tx.accountKind === 'bank' && inCycle(tx.bookedOn, cycle))
	const feeTotal = -sumOf(fees.map(tx => tx.amount))
	if (feeTotal >= 2_000)
		out.push({
			kind: 'bank_fees',
			key: `fees:${cycle.start}`,
			level: 'low',
			url: '/transactions?category=fees',
			title: 'עמלות בנק החודש',
			body: `${fees.length === 1 ? 'עמלה אחת' : `${fees.length} עמלות`}, ${formatIls(feeTotal, true)} בסך הכל. אפשר לבקש מהבנק פטור`,
		})

	for (const refund of input.refundsExpected) {
		const waited = daysBetween(refund.since, today)
		if (waited < 14) continue
		out.push({
			kind: 'refund_missing',
			key: `refund:${refund.txId}`,
			level: 'high',
			transactionId: refund.txId,
			url: `/transactions/${refund.txId}`,
			title: 'הזיכוי עוד לא הגיע',
			body: `${refund.name}: ${formatIls(refund.amount, true)}, כבר ${waited} ימים`,
		})
	}
	return out
}
