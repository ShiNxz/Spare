'use client'

import type { Day } from 'core'
import { Check } from 'lucide-react'
import Link from 'next/link'
import { Avatar, Disc } from '../art'
import { Button, Card, cx, Money, Progress } from '../ui'
import { type Goal, goalArt, percentOf, statusOf } from './model'
import { StatusLine } from './status-line'

export const People = ({ goal, ring }: { goal: Goal; ring?: string }) =>
	goal.people.length ? (
		<span className="flex -space-x-2.5 space-x-reverse">
			{goal.people.slice(0, 4).map(person => (
				<Avatar key={person.id} name={person.name} size={30} ring={ring} />
			))}
		</span>
	) : null

/** The first goal: the big indigo card of the design. */
export const HeroGoal = ({ goal, today, onDeposit }: { goal: Goal; today: Day; onDeposit: () => void }) => {
	const percent = percentOf(goal)
	return (
		<article
			aria-label={goal.name}
			className="flex flex-col rounded-[30px] bg-act p-[18px] text-white shadow-card sm:p-6"
		>
			<Link href={`/goals/${goal.id}`} className="flex items-center gap-3.5 rounded-2xl focus-visible:outline-white">
				<span className="rounded-full bg-white">
					<Disc name={goalArt(goal)} size={66} />
				</span>
				<span className="min-w-0 flex-1">
					<span className="block truncate text-[21px] font-bold">{goal.name}</span>
					<span className="block text-[15px]">
						{goal.monthly > 0 ? (
							<>
								<Money value={goal.monthly} /> בצד כל חודש
							</>
						) : (
							'עוד לא נקבע סכום חודשי'
						)}
					</span>
				</span>
				{goal.householdId ? <People goal={goal} ring="#4B3BD3" /> : null}
			</Link>
			<p className="mt-4 mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
				<Money value={goal.saved} className="text-[36px] leading-tight font-extrabold" />
				<span>
					מתוך <Money value={goal.target} />
				</span>
			</p>
			<div
				role="progressbar"
				aria-label={`ההתקדמות של ${goal.name}`}
				aria-valuenow={percent}
				aria-valuemin={0}
				aria-valuemax={100}
				className="h-[18px] overflow-hidden rounded-[9px] bg-[#3426A6]"
			>
				<div className="h-full rounded-[9px] bg-[#FFC24B]" style={{ width: `${percent}%` }} />
			</div>
			<div className="mt-3 flex flex-wrap items-center justify-between gap-3">
				<p className="min-w-40 flex-1 text-[15px]">
					<StatusLine goal={goal} today={today} />
				</p>
				<Button size="sm" className="min-h-11 !bg-white" onClick={onDeposit}>
					להוסיף כסף
				</Button>
			</div>
		</article>
	)
}

export const GoalCard = ({ goal, today, onDeposit }: { goal: Goal; today: Day; onDeposit: () => void }) => {
	const percent = percentOf(goal)
	const status = statusOf(goal, today)
	return (
		<Card as="article" label={goal.name} className="flex flex-col gap-3.5">
			<Link href={`/goals/${goal.id}`} className="flex items-center gap-3.5 rounded-2xl">
				<Disc name={goalArt(goal)} size={54} />
				<span className="min-w-0 flex-1">
					<span className="block truncate text-lg font-bold">{goal.name}</span>
					<span className="block text-[14.5px] text-mute">
						<Money value={goal.saved} /> מתוך <Money value={goal.target} />
					</span>
				</span>
				{goal.householdId ? <People goal={goal} /> : null}
				<span className="num text-[22px] font-extrabold">{percent}%</span>
			</Link>
			<Progress percent={percent} label={`ההתקדמות של ${goal.name}`} color="var(--color-good-fill)" />
			<div className="mt-auto flex items-center justify-between gap-3">
				<p
					className={cx(
						'min-w-0 flex-1 text-[15px]',
						(status.kind === 'behind' || status.kind === 'late') && 'text-warn',
					)}
				>
					<StatusLine goal={goal} today={today} />
				</p>
				<Button size="sm" className="min-h-11" onClick={onDeposit} aria-label={`להוסיף כסף ל${goal.name}`}>
					להוסיף
				</Button>
			</div>
		</Card>
	)
}

export const DoneGoal = ({ goal }: { goal: Goal }) => (
	<Link
		href={`/goals/${goal.id}`}
		className="flex items-center gap-3.5 rounded-[22px] bg-good-soft p-3.5 transition-[filter] hover:brightness-[.98]"
	>
		<span className="relative">
			<Disc name={goalArt(goal)} size={50} />
			<span className="absolute -bottom-0.5 -left-0.5 flex size-5 items-center justify-center rounded-full bg-good text-white">
				<Check size={13} strokeWidth={3.5} aria-hidden="true" />
			</span>
		</span>
		<span className="min-w-0 flex-1">
			<span className="block truncate font-bold">{goal.name}</span>
			<span className="block text-[14.5px] text-good">
				נחסכו <Money value={goal.saved} />
			</span>
		</span>
	</Link>
)
