import type { Day } from 'core'
import { fullDay, monthYear } from '@/lib/format'
import { Money } from '../ui'
import { type Goal, statusOf } from './model'

/** How the goal is doing, in one sentence. */
export const StatusLine = ({ goal, today }: { goal: Goal; today: Day }) => {
	const status = statusOf(goal, today)
	if (status.kind === 'done') return <>היעד הושג</>
	if (status.kind === 'late')
		return (
			<>
				התאריך עבר, וחסרים עוד <Money value={goal.plan.rest} />
			</>
		)
	if (status.kind === 'behind')
		return (
			<>
				כדי להגיע עד {fullDay(status.dueOn)} צריך <Money value={status.needed} className="font-bold" /> בחודש
			</>
		)
	if (status.kind === 'idle') return <>בלי סכום חודשי אין תאריך משוער</>
	if (status.kind === 'far') return <>בקצב הזה יידרשו יותר ממאה שנים</>
	return <>בקצב הזה מגיעים ב{monthYear(status.readyOn)}</>
}
