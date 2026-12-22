import { addDays, type Day } from 'core'
import type { Entry, GridDay } from './month-grid'
import { artOf, type CalendarData } from './model'

/** The calendar's answer as days, each with what moved or will. `only` keeps one direction. */
export const daysOf = (data: CalendarData, only?: 'out'): GridDay[] => {
	const byDay = new Map<Day, Entry[]>()
	const add = (on: Day, entry: Entry) => {
		if (only === 'out' && entry.amount > 0) return
		byDay.set(on, [...(byDay.get(on) ?? []), entry])
	}
	for (const tx of data.done)
		add(tx.on, {
			key: tx.id,
			itemId: tx.itemId,
			name: tx.name,
			amount: tx.amount,
			art: artOf(tx),
			state: tx.assumed ? 'assumed' : 'done',
			variable: false,
		})
	for (const due of data.due)
		add(due.on, {
			key: `${due.itemId}:${due.on}`,
			itemId: due.itemId,
			name: due.name,
			amount: due.amount,
			art: artOf(due),
			state: due.late ? 'late' : 'due',
			variable: due.variable,
		})
	const out: GridDay[] = []
	for (let on = data.from; on <= data.to; on = addDays(on, 1))
		out.push({
			on,
			entries: (byDay.get(on) ?? []).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)),
			balance: only ? null : (data.line.find(point => point.on === on)?.balance ?? null),
			bill: only ? null : (data.cardBills.find(bill => bill.on === on)?.amount ?? null),
		})
	return out
}
