/** What the automatic payments screens share: the item as the API gives it, and how it is said in Hebrew. */
import type { Api } from 'backend-api'
import { addMonths, type Cadence, type Day, daysBetween, dueDays, monthlyShare, sumOf } from 'core'
import { CATEGORY_ART, INCOME_ART, type ArtName } from '@/components/art'
import { dayMonth, fullDay, plural } from '@/lib/format'

export type RecurringData = NonNullable<Awaited<ReturnType<Api['recurring']['get']>>['data']>
export type Item = RecurringData['items'][number]
export type Payer = RecurringData['payers'][number]
export type CalendarData = NonNullable<Awaited<ReturnType<Api['calendar']['get']>>['data']>

export type Tab = 'month' | 'year' | 'calendar' | 'subscriptions'
export const TABS: { value: Tab; label: string }[] = [
	{ value: 'month', label: 'כל חודש' },
	{ value: 'year', label: 'כל שנה' },
	{ value: 'calendar', label: 'לוח שנה' },
	{ value: 'subscriptions', label: 'מנויים' },
]

export const artOf = (item: Pick<Item, 'amount' | 'category' | 'incomeKind'>): ArtName =>
	item.amount > 0 ? INCOME_ART[item.incomeKind ?? 'other'] : CATEGORY_ART[item.category]

export const isActive = (item: Item) => item.status === 'confirmed' || item.status === 'suggested'
/** The app is not sure, and nobody answered yet. */
export const isQuestion = (item: Item) => item.status === 'suggested' && !item.decided && item.confidence < 0.75
/** Active, dated before today, and no charge arrived. */
export const isLate = (item: Item, today: Day) => isActive(item) && !item.typed && item.nextOn < today

const SUBSCRIPTION_LIKE = new Set(['subscriptions', 'leisure', 'communication'])
export const isSubscription = (item: Item) =>
	item.amount < 0 && item.cadence !== 'installments' && SUBSCRIPTION_LIKE.has(item.category)

export const perMonthOf = (items: readonly Pick<Item, 'amount' | 'cadence'>[]) => -sumOf(items.map(monthlyShare))
export const PER_YEAR: Record<Cadence, number> = {
	weekly: 52,
	monthly: 12,
	installments: 12,
	bimonthly: 6,
	quarterly: 4,
	yearly: 1,
}
export const perYearOf = (items: readonly Pick<Item, 'amount' | 'cadence'>[]) =>
	-sumOf(items.map(item => item.amount * PER_YEAR[item.cadence]))

/** "בעוד 5 ימים", "בעוד 4 חודשים", "באיחור של יומיים". */
export const countdown = (day: Day, today: Day): string => {
	const days = daysBetween(today, day)
	if (days === 0) return 'היום'
	if (days === 1) return 'מחר'
	if (days === 2) return 'מחרתיים'
	if (days < 0) return `באיחור של ${days === -2 ? 'יומיים' : plural(-days, 'יום', 'ימים')}`
	if (days < 50) return `בעוד ${days} ימים`
	const months = Math.round(days / 30.4)
	return months === 2 ? 'בעוד חודשיים' : months === 12 ? 'בעוד שנה' : `בעוד ${months} חודשים`
}

/** The year is said only when leaving it out could mislead. */
export const dateOf = (day: Day, today: Day) =>
	day.slice(0, 4) === today.slice(0, 4) || (day > today && daysBetween(today, day) < 180) ? dayMonth(day) : fullDay(day)

/** How many payments are left, and how much, for a purchase paid in parts. */
export const planOf = (item: Item, today: Day) => {
	const left = item.endsOn && item.status !== 'ended' ? dueDays(item, item.nextOn, item.endsOn).length : 0
	const paid = item.seen
	return { paid, left, total: paid + left, rest: -item.amount * left, endsOn: item.endsOn ?? item.nextOn, today }
}

/**
 * One steady monthly sum that has every payment ready on its day, starting now: the hardest stretch sets it.
 */
export const paceFor = (items: readonly { amount: number; nextOn: Day }[], today: Day): number => {
	let sum = 0
	let pace = 0
	for (const item of [...items].sort((a, b) => (a.nextOn < b.nextOn ? -1 : 1))) {
		sum -= item.amount
		const months = Math.max(1, Math.round(daysBetween(today, item.nextOn) / 30.4))
		pace = Math.max(pace, sum / months)
	}
	return Math.ceil(pace / 100) * 100
}

export const monthsFrom = (today: Day, count: number): string[] =>
	Array.from({ length: count }, (_, i) => addMonths(today, i, 1).slice(0, 7))

const RHYTHM: Record<Cadence, string> = {
	weekly: 'בערך כל שבוע',
	monthly: 'בערך כל חודש',
	bimonthly: 'בערך כל חודשיים',
	quarterly: 'בערך כל שלושה חודשים',
	yearly: 'בערך פעם בשנה',
	installments: 'כל חודש',
}

/** Why the app thinks this is automatic, in plain words. */
export const reasonFor = (item: Item): string => {
	if (item.typed) return 'נרשם ידנית. אין חיובים בבנק שמאשרים אותו, אז התאריכים מתקדמים לפי התדירות שנבחרה.'
	const word = item.amount > 0 ? (['כניסה אחת', 'כניסות'] as const) : (['חיוב אחד', 'חיובים'] as const)
	if (item.cadence === 'installments')
		return `חברת האשראי מדווחת שזו קנייה בתשלומים. עד עכשיו ירדו ${plural(item.seen, 'תשלום אחד', 'תשלומים')}, ולכן ידוע גם מתי זה נגמר.`
	if (item.charges.length <= 1 || item.seen <= 1)
		return `ראינו ${word[0]}, ב-${fullDay(item.lastOn)}, והשם שלו נראה כמו משהו שמגיע פעם בשנה. זה ניחוש, ולכן כדאי לאשר או לתקן.`
	const amount = item.variable ? 'בסכום שמשתנה מפעם לפעם' : item.rise ? 'בסכום קבוע שעלה פעם אחת' : 'באותו סכום'
	const day = item.cadence === 'weekly' ? '' : `, סביב ה-${item.dayOfMonth} בחודש`
	const sure = isQuestion(item) ? ' זה עוד לא מספיק כדי להיות בטוחים.' : ''
	return `ראינו ${plural(item.seen, word[0], word[1])} מאותו מקום מאז ${fullDay(item.firstOn)}: ${RHYTHM[item.cadence]}${day}, ${amount}.${sure}`
}

export type EntryState = 'done' | 'due' | 'late' | 'assumed'
/** Where one payment stands on its day. */
export const STATE: Record<EntryState, (amount: number) => string> = {
	done: amount => (amount > 0 ? 'נכנס' : 'ירד'),
	due: amount => (amount > 0 ? 'צפוי להיכנס' : 'צפוי לרדת'),
	late: amount => (amount > 0 ? 'מאחר להיכנס' : 'היה אמור לרדת'),
	assumed: amount => (amount > 0 ? 'נכנס, לפי הרישום' : 'ירד, לפי הרישום'),
}
