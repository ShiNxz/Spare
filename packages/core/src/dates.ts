/** Calendar days as `YYYY-MM-DD` strings, compared as strings. The app's "today" is Israel's. */
export type Day = string

const DAY_MS = 86_400_000
const at = (day: Day) => Date.parse(`${day}T00:00:00Z`)
const of = (ms: number): Day => new Date(ms).toISOString().slice(0, 10)

export const isDay = (value: string): boolean =>
	/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(at(value)) && of(at(value)) === value

export const israelDay = (date: Date): Day =>
	new Intl.DateTimeFormat('en-CA', {
		timeZone: 'Asia/Jerusalem',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
	}).format(date)

export const today = (now = new Date()): Day => israelDay(now)

export const addDays = (day: Day, n: number): Day => of(at(day) + n * DAY_MS)
export const daysBetween = (from: Day, to: Day): number => Math.round((at(to) - at(from)) / DAY_MS)
export const dayOfMonth = (day: Day): number => Number(day.slice(8, 10))
export const weekday = (day: Day): number => new Date(at(day)).getUTCDay()

const lastDay = (year: number, month0: number) => new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate()

/** A day of a given month, held inside the month: the 31st of February is its last day, and nothing is before the 1st. */
export const dayIn = (year: number, month0: number, dom: number): Day => {
	const y = year + Math.floor(month0 / 12)
	const m = ((month0 % 12) + 12) % 12
	return of(Date.UTC(y, m, Math.max(1, Math.min(dom, lastDay(y, m)))))
}

export const addMonths = (day: Day, n: number, dom = dayOfMonth(day)): Day =>
	dayIn(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 + n, dom)

export interface Cycle {
	start: Day
	/** The last day, included. */
	end: Day
}

/** The budget month `day` falls in, for a month that starts on `startDay` (1 is the calendar month). */
export const cycleOf = (day: Day, startDay: number): Cycle => {
	const year = Number(day.slice(0, 4))
	const month = Number(day.slice(5, 7)) - 1
	const here = dayIn(year, month, startDay)
	const start = day >= here ? here : dayIn(year, month - 1, startDay)
	const next = day >= here ? dayIn(year, month + 1, startDay) : here
	return { start, end: addDays(next, -1) }
}

export const previousCycle = (cycle: Cycle, startDay: number): Cycle => cycleOf(addDays(cycle.start, -1), startDay)
export const inCycle = (day: Day, cycle: Cycle): boolean => day >= cycle.start && day <= cycle.end
