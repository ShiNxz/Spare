/** What the goal screens share: their data's types, drawings, templates, and how a goal is doing in words. */
import type { Api } from 'backend-api'
import { type Day, daysBetween } from 'core'
import type { ArtName } from '../art'

export type GoalsData = NonNullable<Awaited<ReturnType<Api['goals']['get']>>['data']>
export type Goal = GoalsData['goals'][number]
export type Emergency = GoalsData['emergency']
type ById = ReturnType<Api['goals']>
export type Deposit = NonNullable<Awaited<ReturnType<ById['deposits']['get']>>['data']>[number]

/** Drawings a goal can carry. The name is what a screen reader says when choosing. */
export const GOAL_ART: { art: ArtName; name: string }[] = [
	{ art: 'pig', name: 'קופת חיסכון' },
	{ art: 'plane', name: 'מטוס' },
	{ art: 'car', name: 'רכב' },
	{ art: 'home', name: 'בית' },
	{ art: 'laptop', name: 'מחשב' },
	{ art: 'heart', name: 'לב' },
	{ art: 'gift', name: 'מתנה' },
	{ art: 'bear', name: 'דובי' },
	{ art: 'umb', name: 'מטרייה' },
	{ art: 'tv', name: 'טלוויזיה' },
	{ art: 'gym', name: 'ספורט' },
	{ art: 'shirt', name: 'בגדים' },
]
/** Goals made elsewhere (the money manager, AI apps) may carry any word. */
export const goalArt = (goal: Pick<Goal, 'icon' | 'kind'>): ArtName =>
	GOAL_ART.find(item => item.art === goal.icon)?.art ?? (goal.kind === 'emergency' ? 'umb' : 'pig')

export interface Template {
	key: string
	label: string
	name: string
	art: ArtName
	kind: 'goal' | 'emergency'
}
export const TEMPLATES: Template[] = [
	{ key: 'trip', label: 'חופשה', name: 'חופשה', art: 'plane', kind: 'goal' },
	{ key: 'car', label: 'רכב', name: 'רכב', art: 'car', kind: 'goal' },
	{ key: 'emergency', label: 'קרן חירום', name: 'קרן חירום', art: 'umb', kind: 'emergency' },
	{ key: 'computer', label: 'מחשב', name: 'מחשב חדש', art: 'laptop', kind: 'goal' },
	{ key: 'wedding', label: 'חתונה', name: 'חתונה', art: 'heart', kind: 'goal' },
	{ key: 'other', label: 'משהו אחר', name: '', art: 'pig', kind: 'goal' },
]

export const percentOf = (goal: Pick<Goal, 'saved' | 'target'>) =>
	Math.min(100, Math.max(0, Math.floor((goal.saved / goal.target) * 100)))
export const isDone = (goal: Goal) => goal.plan.rest === 0

/** The monthly amount that reaches a target by a day, rounded up to a shekel (the API's own rule). */
export const monthlyFor = (rest: number, dueOn: Day, today: Day) =>
	Math.ceil(Math.max(0, rest) / Math.max(1, Math.round(daysBetween(today, dueOn) / 30.4)) / 100) * 100

export type Status =
	| { kind: 'done' }
	| { kind: 'late' }
	| { kind: 'behind'; needed: number; dueOn: Day }
	| { kind: 'idle' }
	| { kind: 'far' }
	| { kind: 'going'; readyOn: Day }
export const statusOf = (goal: Goal, today: Day): Status => {
	const { plan, dueOn } = goal
	if (plan.rest === 0) return { kind: 'done' }
	if (dueOn && dueOn <= today) return { kind: 'late' }
	if (dueOn && !plan.onTrack && plan.neededMonthly !== null)
		return { kind: 'behind', needed: plan.neededMonthly, dueOn }
	return plan.readyOn ? { kind: 'going', readyOn: plan.readyOn } : { kind: goal.monthly > 0 ? 'far' : 'idle' }
}

/** A fund's target in whole hundreds of shekels, so nobody saves up to a stray 14 shekels. */
export const fundTarget = (monthlySpend: number, months: number) => Math.ceil((monthlySpend * months) / 10_000) * 10_000

/** The one fund shown on its own card: mine before one that somebody at home shares. */
export const emergencyOf = (goals: readonly Goal[]) => {
	const all = goals.filter(goal => goal.kind === 'emergency')
	return all.find(goal => goal.mine) ?? all[0] ?? null
}
