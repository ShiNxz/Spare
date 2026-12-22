import { CADENCES, type Day, weekday } from 'core'
import { relativeDay } from '@/lib/format'
import type { Item } from './types'

const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת']

/** When it moves: "כל 5 בחודש", "כל יום שלישי", "18 באפריל 2027". */
export const whenOf = (item: Pick<Item, 'cadence' | 'dayOfMonth' | 'nextOn'>, now?: Day): string => {
	if (item.cadence === 'weekly') return `כל יום ${DAYS[weekday(item.nextOn)]}`
	if (item.cadence === 'monthly' || item.cadence === 'installments') return `כל ${item.dayOfMonth} בחודש`
	return relativeDay(item.nextOn, now)
}
/** The rhythm in one line, for lists that do not show the amount. */
export const rhythmOf = (item: Pick<Item, 'cadence' | 'dayOfMonth' | 'nextOn'>): string =>
	item.cadence === 'weekly' || item.cadence === 'monthly' ? whenOf(item) : CADENCES[item.cadence]

/** What a fixed payment cost before it went up, in agorot; null when it did not. */
export const priceBefore = (item: Item): number | null =>
	!item.variable && item.amount < 0 && item.minAmount < -item.amount ? item.minAmount : null
