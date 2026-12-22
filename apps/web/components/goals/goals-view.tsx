'use client'

import { type Day, sumOf } from 'core'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { plural } from '@/lib/format'
import { Button, Card, CardHead, Empty, IconButton, Money, Notice, PageHead } from '../ui'
import { type DepositTarget, DepositSheet } from './deposit-sheet'
import { EmergencyCard } from './emergency-card'
import { DoneGoal, GoalCard, HeroGoal } from './goal-card'
import { GoalSheet } from './goal-sheet'
import { emergencyOf, type Goal, type GoalsData, isDone, statusOf, type Template, TEMPLATES } from './model'

/** All goals together against what the month leaves: is there room for them, and for what is still missing. */
const Fit = ({
	goals,
	left,
	usualLeft,
	today,
}: {
	goals: Goal[]
	left: number
	usualLeft: number | null
	today: Day
}) => {
	const mine = goals.filter(goal => goal.mine && !isDone(goal))
	const now = sumOf(mine.map(goal => goal.monthly))
	const behind = mine.filter(goal => statusOf(goal, today).kind === 'behind')
	const extra = sumOf(behind.map(goal => (goal.plan.neededMonthly ?? 0) - goal.monthly))
	const needed = now + extra
	const rows = [
		{ label: 'שמים בצד כל חודש', value: now },
		...(extra > 0 ? [{ label: 'צריך כדי להגיע בזמן', value: needed }] : []),
		{ label: 'יישאר החודש אחרי החיסכון', value: left },
		...(usualLeft === null ? [] : [{ label: 'נשאר בחודש רגיל לפני החיסכון', value: usualLeft }]),
	]
	return (
		<Card className="flex flex-col gap-4 sm:!p-6">
			<CardHead title="זה נכנס בתקציב?" />
			<dl className="-mt-3 flex flex-col divide-y divide-line">
				{rows.map(row => (
					<div key={row.label} className="flex min-h-11 items-center justify-between gap-3">
						<dt className="text-[15px] text-mute">{row.label}</dt>
						<dd className={row.value < 0 ? 'text-[17px] font-bold text-bad' : 'text-[17px] font-bold'}>
							<Money value={row.value} />
						</dd>
					</div>
				))}
			</dl>
			{left < 0 ? (
				<Notice tone="bad" art="warn">
					החודש נגמר במינוס אחרי מה ששמים ביעדים. אפשר להוציא מיעד סכום חזרה, או להקטין את הסכום החודשי.
				</Notice>
			) : extra === 0 ? (
				<Notice tone="good" art="pig">
					{now > 0 ? 'כן. החיסכון החודשי נכנס, וגם נשאר.' : 'יש מקום לחיסכון. אפשר לקבוע לאחד היעדים סכום חודשי.'}
				</Notice>
			) : usualLeft !== null && needed > usualLeft ? (
				<Notice tone="warn" art="warn">
					{plural(behind.length, 'יעד אחד לא יגיע בזמן', 'יעדים לא יגיעו בזמן')}, ובחודש רגיל אין מספיק כדי לסגור את
					הפער. אפשר לדחות תאריך או להקטין יעד.
				</Notice>
			) : extra > left ? (
				<Notice tone="warn" art="warn">
					כדי להגיע בזמן חסרים <Money value={extra} className="font-bold" /> בחודש. החודש זה לא נכנס, בחודש רגיל כן.
				</Notice>
			) : (
				<Notice art="coins">
					כדי להגיע בזמן צריך להוסיף <Money value={extra} className="font-bold" /> בחודש, וזה נכנס במה שנשאר.
				</Notice>
			)}
		</Card>
	)
}

export const GoalsView = ({
	data,
	left,
	today,
}: {
	data: GoalsData
	/** What this month is expected to end with, after what is already put aside. */
	left: number
	today: Day
}) => {
	const { goals, emergency, income } = data
	const [creating, setCreating] = useState<{ start?: Template } | null>(null)
	const [target, setTarget] = useState<DepositTarget | null>(null)
	const fund = emergencyOf(goals)
	const others = goals.filter(goal => goal !== fund)
	const active = others.filter(goal => !isDone(goal))
	const done = others.filter(isDone)
	const [first, ...rest] = active
	const usualLeft = income.typical > 0 && emergency.monthlySpend > 0 ? income.typical - emergency.monthlySpend : null
	return (
		<div className="flex flex-col gap-4 lg:gap-5">
			<PageHead
				title="יעדים"
				sub={
					goals.length ? (
						<>
							<Money value={sumOf(goals.map(goal => goal.saved))} /> נחסכו עד היום
						</>
					) : (
						'חוסכים בקצב שנכנס בתקציב'
					)
				}
			>
				<IconButton label="יעד חדש" onClick={() => setCreating({})} className="lg:hidden">
					<Plus size={24} />
				</IconButton>
				<Button variant="primary" onClick={() => setCreating({})} className="max-lg:hidden">
					<Plus size={20} aria-hidden="true" />
					יעד חדש
				</Button>
			</PageHead>
			<div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:gap-5">
				<div className="flex min-w-0 flex-col gap-4 lg:gap-5">
					{first ? (
						<HeroGoal goal={first} today={today} onDeposit={() => setTarget({ goal: first })} />
					) : (
						<Card>
							<Empty
								art="plane"
								title={done.length ? 'אפשר להתחיל יעד חדש' : 'עוד אין יעדים'}
								action={
									<Button variant="primary" onClick={() => setCreating({})}>
										יעד חדש
									</Button>
								}
							>
								חופשה, רכב, מחשב. כותבים כמה צריך ועד מתי, ורואים כמה לשים בצד כל חודש.
							</Empty>
						</Card>
					)}
					{rest.length ? (
						<div className="grid gap-4 xl:grid-cols-2">
							{rest.map(goal => (
								<GoalCard key={goal.id} goal={goal} today={today} onDeposit={() => setTarget({ goal })} />
							))}
						</div>
					) : null}
					{done.length ? (
						<section aria-label="יעדים שהושגו">
							<h2 className="mb-3 px-1 text-lg font-bold">הושגו</h2>
							<div className="grid gap-3 sm:grid-cols-2">
								{done.map(goal => (
									<DoneGoal key={goal.id} goal={goal} />
								))}
							</div>
						</section>
					) : null}
				</div>
				<div className="flex min-w-0 flex-col gap-4 lg:gap-5">
					<EmergencyCard
						goal={fund}
						emergency={emergency}
						left={left}
						today={today}
						onStart={() => setCreating({ start: TEMPLATES.find(item => item.kind === 'emergency') })}
						onDeposit={(goal, amount) => setTarget({ goal, amount })}
					/>
					{goals.some(goal => goal.mine && !isDone(goal)) ? (
						<Fit goals={goals} left={left} usualLeft={usualLeft} today={today} />
					) : null}
				</div>
			</div>
			<GoalSheet
				open={creating !== null}
				start={creating?.start}
				hasFund={fund !== null}
				emergency={emergency}
				today={today}
				onClose={() => setCreating(null)}
			/>
			<DepositSheet target={target} onClose={() => setTarget(null)} />
		</div>
	)
}
