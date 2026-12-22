import { type Day, daysBetween, israelDay, today } from 'core'

const utc = (day: Day) => new Date(`${day}T00:00:00Z`)
const format = (options: Intl.DateTimeFormatOptions) => {
	const f = new Intl.DateTimeFormat('he-IL', { timeZone: 'UTC', ...options })
	return (day: Day) => f.format(utc(day))
}
/** "22 בדצמבר" */
export const dayMonth = format({ day: 'numeric', month: 'long' })
/** "22 בדצמבר 2026" */
export const fullDay = format({ day: 'numeric', month: 'long', year: 'numeric' })
/** "יום שלישי, 22 בדצמבר" */
export const longDay = format({ weekday: 'long', day: 'numeric', month: 'long' })
/** "דצמבר" */
export const monthName = format({ month: 'long' })
/** "דצמבר 2026" */
export const monthYear = format({ month: 'long', year: 'numeric' })

/** "היום", "אתמול", "מחר", else the day with its month, and the year when it is another one. */
export const relativeDay = (day: Day, now = today()): string => {
	const gap = daysBetween(now, day)
	if (gap === 0) return 'היום'
	if (gap === -1) return 'אתמול'
	if (gap === 1) return 'מחר'
	return day.slice(0, 4) === now.slice(0, 4) ? dayMonth(day) : fullDay(day)
}

const clock = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' })
export const timeOf = (moment: string) => clock.format(new Date(moment))
/** "היום ב-14:05", "מחר ב-02:00", "19 בדצמבר ב-08:30" */
export const momentText = (moment: string) => `${relativeDay(israelDay(new Date(moment)))} ב-${timeOf(moment)}`

/** "לפני 5 דקות", for moments (ISO strings or dates). */
export const ago = (moment: string | Date, now = Date.now()): string => {
	const minutes = Math.round((now - new Date(moment).getTime()) / 60_000)
	const words = new Intl.RelativeTimeFormat('he', { numeric: 'auto' })
	// Some browsers and Node say "לפני דקה (1)" and "לפני שעתיים (2)".
	const relative = {
		format: (n: number, unit: Intl.RelativeTimeFormatUnit) =>
			words.format(n, unit).replace(/\s*\([\u200e\u200f]?[12][\u200e\u200f]?\)/, ''),
	}
	if (minutes < 1) return 'ממש עכשיו'
	if (minutes < 60) return relative.format(-minutes, 'minute')
	if (minutes < 24 * 60) return relative.format(-Math.round(minutes / 60), 'hour')
	return relative.format(-Math.round(minutes / (24 * 60)), 'day')
}

/** Hebrew counting: plural(1, 'תשלום אחד', 'תשלומים') -> "תשלום אחד", 3 -> "3 תשלומים". */
export const plural = (n: number, one: string, many: string) => (n === 1 ? one : `${n.toLocaleString('en-US')} ${many}`)

/** An Apple Pay note in another currency: its shekels are known only when the card reports the charge. */
export const isUnpriced = (tx: { amount: number; original: { amount: number; currency: string } | null }): boolean =>
	tx.original !== null && tx.amount === 0
