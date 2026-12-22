import { addDays, addMonths, CADENCES, type Day, today } from 'core'

export const REPEATS = ['weekly', 'monthly', 'bimonthly', 'quarterly', 'yearly'] as const
export type Repeat = (typeof REPEATS)[number]
export const repeatName = (repeat: Repeat) => CADENCES[repeat]

const MONTHS: Record<Exclude<Repeat, 'weekly'>, number> = { monthly: 1, bimonthly: 2, quarterly: 3, yearly: 12 }

/** The next time something that happened on `on` comes again, always after today. */
export const nextTime = (on: Day, repeat: Repeat, now = today()): Day => {
	for (let i = 1; ; i++) {
		const next = repeat === 'weekly' ? addDays(on, 7 * i) : addMonths(on, MONTHS[repeat] * i)
		if (next > now) return next
	}
}
