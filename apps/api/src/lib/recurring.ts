/** The automatic payments screens: every item with the charges behind it, and a month as a calendar. */
import { addDays, addMonths, chargesOf, countsOn, type Day, dayIn, daysBetween, dueDays, setAsidePerMonth } from 'core'
import { alerts, and, eq, type Executor, ilike, isNotNull, recurrings } from 'db'
import { type Book, forecastOf, loadBook, unclearPayers } from './finance'
import { sameRecurring } from './same'

type Item = Book['recurring'][number]
type Charge = { id: string; on: Day; amount: number }

const CADENCE_DAYS = { weekly: 7, monthly: 30, bimonthly: 61, quarterly: 91, yearly: 365, installments: 30 }
const isTyped = (item: Item) => item.key.startsWith('manual:')

/** The last time the price went up and stayed: from what it was for at least two charges, to what it is now. */
const riseOf = (item: Item, charges: readonly Charge[]) => {
	if (item.variable || item.amount > 0 || item.cadence === 'installments') return null
	const now = charges.at(-1)
	if (!now) return null
	const same = (a: Charge, b: Charge) => Math.abs(a.amount - b.amount) <= 50
	const first = charges.findLastIndex(c => !same(c, now)) + 1
	const before = charges[first - 1]
	const older = charges[first - 2]
	const start = charges[first]
	if (!before || !older || !start || !same(before, older)) return null
	const by = before.amount - now.amount
	return by >= 100 && by / -before.amount >= 0.02 ? { from: before.amount, to: now.amount, on: start.on } : null
}

/** A charge after a long silence, in the last three months. */
const returnOf = (item: Item, charges: readonly Charge[], today: Day) => {
	if (item.cadence === 'installments' || item.cadence === 'yearly' || item.amount > 0) return null
	for (let i = charges.length - 1; i > 1; i--) {
		const charge = charges[i] as Charge
		const last = charges[i - 1] as Charge
		if (daysBetween(charge.on, today) > 92) return null
		if (daysBetween(last.on, charge.on) > CADENCE_DAYS[item.cadence] * 2.6) return { on: charge.on, since: last.on }
	}
	return null
}

export const recurringOf = async (db: Executor, userId: string) => {
	const book = await loadBook(db, userId)
	const { today } = book
	// "Cancelled, and then charged again" is told once, as an alert: the alert is also its record.
	const told = await db
		.select({ key: alerts.key })
		.from(alerts)
		.where(and(eq(alerts.userId, userId), eq(alerts.kind, 'revived'), ilike(alerts.key, 'cancel:%')))
	const hidden = await db
		.select({ id: recurrings.id, name: recurrings.name, amount: recurrings.amount, matchedId: recurrings.matchedId })
		.from(recurrings)
		.where(and(eq(recurrings.userId, userId), isNotNull(recurrings.matchedId)))
	const same = sameRecurring(book.recurring, new Set(hidden.map(h => h.matchedId)))
	const sideOf = (item: Item) => ({ id: item.id, name: item.name, amount: item.amount, nextOn: item.nextOn })
	const asked = new Map<string, { typed: ReturnType<typeof sideOf>; bank: ReturnType<typeof sideOf> }>()
	for (const item of book.recurring) {
		const line = same.get(item.id)
		if (!line) continue
		const pair = { typed: sideOf(item), bank: sideOf(line) }
		asked.set(item.id, pair).set(line.id, pair)
	}
	const byMerchant = Map.groupBy(book.txs, tx => tx.merchantKey)
	const after = new Map(told.map(({ key }) => [key.split(':')[1] ?? '', key.split(':')[2] ?? '']))
	return {
		today,
		items: book.recurring.map(item => {
			const { key: _key, accountKind: _kind, chosen: _chosen, refused: _refused, ...rest } = item
			const replaced = hidden.find(h => h.matchedId === item.id)
			const account = book.accounts.find(a => a.id === item.accountId)
			const here = byMerchant.get(item.merchantKey) ?? []
			const charges = chargesOf(item, here).map(tx => ({ id: tx.id, on: countsOn(tx), amount: tx.amount }))
			const back = after.get(item.id)
			return {
				...rest,
				/** Written by the person, with no charges behind it. */
				typed: isTyped(item),
				/** Looks like another item here: until the person says, both count. */
				same: asked.get(item.id) ?? null,
				/** The one typed in by hand that the person said is this one. */
				replaced: replaced ? { id: replaced.id, name: replaced.name, amount: replaced.amount } : null,
				perMonth:
					item.cadence === 'yearly' && item.amount < 0 ? setAsidePerMonth(item.amount, item.nextOn, today) : null,
				account: account?.name ?? null,
				accountKind: account?.kind ?? null,
				accountNumber: account?.number ?? null,
				/** The bank's own words for it, which a new name does not change. */
				payee: here[0]?.description ?? null,
				charges,
				rise: riseOf(item, charges),
				cameBack: back && daysBetween(back, today) <= 92 ? { on: back, since: null } : returnOf(item, charges, today),
			}
		}),
		payers: unclearPayers(book),
	}
}

/** The days before today a typed item was due: nothing reports them, so they are taken as paid. */
const pastDays = (item: Item, from: Day, before: Day): Day[] => {
	const months = { weekly: 0, monthly: 1, installments: 1, bimonthly: 2, quarterly: 3, yearly: 12 }[item.cadence]
	const out: Day[] = []
	for (let i = 0; i < 200; i++) {
		const on = months ? addMonths(item.nextOn, -i * months, item.dayOfMonth) : addDays(item.nextOn, -7 * i)
		if (on < from || on < item.firstOn) break
		if (on < before && (!item.endsOn || on <= item.endsOn)) out.push(on)
	}
	return out
}

export const calendarOf = async (db: Executor, userId: string, month: string) => {
	const book = await loadBook(db, userId)
	const { today } = book
	const from = `${month}-01`
	const to = dayIn(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, 31)
	const items = book.recurring.filter(r => r.status !== 'dismissed')
	const base = (item: Item) => ({
		itemId: item.id,
		name: item.name,
		category: item.category,
		incomeKind: item.incomeKind,
		cadence: item.cadence,
	})
	const taken = new Set<string>()
	const byMerchant = Map.groupBy(book.txs, tx => tx.merchantKey)
	const done = items.flatMap(item => {
		const real = chargesOf(item, byMerchant.get(item.merchantKey) ?? [])
			.filter(tx => countsOn(tx) >= from && countsOn(tx) <= to && !taken.has(tx.id))
			.map(tx => {
				taken.add(tx.id)
				return { ...base(item), id: tx.id, on: countsOn(tx), amount: tx.amount, assumed: false }
			})
		const typed = isTyped(item)
			? pastDays(item, from, today)
					.filter(on => on <= to && !real.some(tx => Math.abs(daysBetween(tx.on, on)) <= 6))
					.map(on => ({ ...base(item), id: `${item.id}:${on}`, on, amount: item.amount, assumed: true }))
			: []
		return [...real, ...typed]
	})
	const inRange = (on: Day) => on >= from && on <= to
	const f = forecastOf(book)
	return {
		from,
		to,
		today,
		due: [
			...items.flatMap(item =>
				// Late ones stay on the day they were expected, this month only.
				dueDays(item, today > from && today <= to && !isTyped(item) ? from : today > from ? today : from, to).map(
					on => ({
						...base(item),
						id: item.id,
						on,
						amount: item.amount,
						variable: item.variable,
						late: on < today,
					}),
				),
			),
			// Cards publish the next installments ahead: known, not charged yet.
			...done
				.filter(tx => tx.on > today)
				.map(({ assumed: _assumed, ...tx }) => ({ ...tx, id: tx.itemId, variable: false, late: false })),
		],
		done: done.filter(tx => tx.on <= today),
		/** The bank balance day by day, and the card bills that move it: from today to the end of the budget month. */
		line: f.line.filter(point => inRange(point.on)),
		cardBills: f.cardBills.filter(bill => inRange(bill.on)),
	}
}
