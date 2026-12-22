import type { Api } from 'backend-api'
import { type Cycle, dayOfMonth } from 'core'
import { dayMonth, monthYear } from '@/lib/format'

type Data<T extends (...args: never[]) => Promise<{ data: unknown }>> = NonNullable<Awaited<ReturnType<T>>['data']>
export type HousePage = Data<Api['household']['get']>
export type House = NonNullable<HousePage['household']>
export type Member = House['members'][number]
export type Bill = Data<Api['recurring']['get']>['items'][number]
export type Account = Data<Api['accounts']['get']>[number]

/** Someone in a household or a group, as far as paying back is concerned. `index` picks a drawn face. */
export interface Person {
	id: string
	name: string
	me: boolean
	index?: number
}

/** The two faces' own colours (art.tsx), then more for bigger homes. */
export const MEMBER_COLORS = ['#2F6FDE', '#F0834F', '#2FB673', '#8B3FA8', '#F5A524', '#1D8FA3']
export const MEMBER_TINTS = ['#E8F4FF', '#FFF0E9', '#E4F7EC', '#F6EBFA', '#FFF6E2', '#E3F6F9']
export const colorOf = (index: number) => MEMBER_COLORS[index % MEMBER_COLORS.length] as string
export const tintOf = (index: number) => MEMBER_TINTS[index % MEMBER_TINTS.length] as string

/** "דצמבר 2026", or its two ends when the budget month does not start on the 1st. */
export const cycleName = (cycle: Cycle) =>
	dayOfMonth(cycle.start) === 1 ? monthYear(cycle.start) : `${dayMonth(cycle.start)} - ${dayMonth(cycle.end)}`

export const nameOf = (people: readonly { id: string; name: string; me: boolean }[], id: string) => {
	const person = people.find(p => p.id === id)
	return person ? (person.me ? 'אני' : person.name) : 'מי שכבר לא כאן'
}
