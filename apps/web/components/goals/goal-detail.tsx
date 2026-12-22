'use client'

import { addMonths, type Day, daysBetween, sumOf } from 'core'
import { ArrowDownToLine, ArrowRight, ArrowUpFromLine, Pencil, Trash2 } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useAct } from '@/lib/client'
import { fullDay, monthYear, relativeDay } from '@/lib/format'
import { Avatar, Disc } from '../art'
import { useMe } from '../me'
import { Button, Card, CardHead, Chip, Confirm, Empty, IconButton, Money, Notice, Ring, Rows, StackBar } from '../ui'
import { type DepositTarget, DepositSheet } from './deposit-sheet'
import { GoalSheet } from './goal-sheet'
import { type Deposit, type Emergency, type Goal, goalArt, isDone, percentOf, statusOf } from './model'
import { StatusLine } from './status-line'

const PEOPLE_COLORS = ['var(--color-act)', 'var(--color-warn-fill)', 'var(--color-good-fill)', '#9B6BFF', '#5B8DEF']

/** Money in the goal over time, and dashed ahead at the monthly pace. The first day is on the right. */
const SavedChart = ({ goal, deposits, today }: { goal: Goal; deposits: Deposit[]; today: Day }) => {
	const oldest = [...deposits].reverse()
	let running = goal.saved - sumOf(oldest.map(d => d.amount))
	const past = oldest.map(d => {
		running += d.amount
		return { on: d.on, value: running }
	})
	const first = past[0]
	if (!first) return null
	// At least a month back, so a goal that began today still has a line.
	const from = daysBetween(first.on, today) < 14 ? addMonths(today, -1) : first.on
	const ready = goal.plan.rest > 0 ? goal.plan.readyOn : null
	const last = [today, ready ?? today, (goal.plan.rest > 0 && goal.dueOn) || today].sort().at(-1) as Day
	const end = last > today ? last : addMonths(today, 1)
	const span = Math.max(1, daysBetween(from, end))
	const top = Math.max(goal.target, ...past.map(p => p.value)) * 1.06
	const x = (day: Day) => 100 - (daysBetween(from, day) / span) * 100
	const y = (value: number) => 100 - (value / top) * 100
	// Zero, unless there is history older than the 50 rows we were given.
	const started = first.value - (oldest[0]?.amount ?? 0)
	// Steps, not slopes: the money arrives on a day.
	const steps = [`${x(from)},${y(started)}`]
	let level = started
	for (const p of past) {
		steps.push(`${x(p.on)},${y(level)}`, `${x(p.on)},${y(p.value)}`)
		level = p.value
	}
	steps.push(`${x(today)},${y(level)}`)
	return (
		<div>
			<div
				role="img"
				aria-label={`גרף הכסף שנחסך ליעד לאורך זמן, ${percentOf(goal)} אחוז מהסכום${ready ? `, ובקצב הזה הוא מתמלא ב${monthYear(ready)}` : ''}`}
				className="relative h-44"
			>
				<svg
					aria-hidden="true"
					viewBox="0 0 100 100"
					preserveAspectRatio="none"
					className="absolute inset-0 size-full overflow-visible"
				>
					<line x1="0" x2="100" y1="100" y2="100" stroke="var(--color-line)" vectorEffect="non-scaling-stroke" />
					<line
						x1="0"
						x2="100"
						y1={y(goal.target)}
						y2={y(goal.target)}
						stroke="var(--color-good-fill)"
						strokeWidth="2"
						strokeDasharray="5 5"
						vectorEffect="non-scaling-stroke"
					/>
					<polygon points={`${steps.join(' ')} ${x(today)},100 ${x(from)},100`} fill="var(--color-act-soft)" />
					<polyline
						points={steps.join(' ')}
						fill="none"
						stroke="var(--color-act)"
						strokeWidth="3"
						strokeLinejoin="round"
						vectorEffect="non-scaling-stroke"
					/>
					{ready ? (
						<line
							x1={x(today)}
							y1={y(goal.saved)}
							x2={x(ready)}
							y2={y(goal.target)}
							stroke="var(--color-act-mid)"
							strokeWidth="3"
							strokeDasharray="3 7"
							strokeLinecap="round"
							vectorEffect="non-scaling-stroke"
						/>
					) : null}
				</svg>
				<span
					aria-hidden="true"
					className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-act shadow-[0_0_0_3px_#fff]"
					style={{ left: `${x(today)}%`, top: `${y(goal.saved)}%` }}
				/>
			</div>
			<div aria-hidden="true" className="mt-2 flex justify-between text-[13px] text-mute">
				<span>{monthYear(from)}</span>
				<span>{monthYear(end)}</span>
			</div>
			<ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-mute">
				<li className="flex items-center gap-1.5">
					<span aria-hidden="true" className="h-[3px] w-4 rounded bg-act" /> נחסך
				</li>
				{ready ? (
					<li className="flex items-center gap-1.5">
						<span aria-hidden="true" className="w-4 border-t-[3px] border-dotted border-act-mid" /> בקצב החודשי
					</li>
				) : null}
				<li className="flex items-center gap-1.5">
					<span aria-hidden="true" className="w-4 border-t-2 border-dashed border-good-fill" /> היעד
				</li>
			</ul>
		</div>
	)
}

export const GoalDetail = ({
	goal,
	deposits,
	emergency,
	today,
}: {
	goal: Goal
	/** Newest first, up to 50. */
	deposits: Deposit[]
	emergency: Emergency
	today: Day
}) => {
	const router = useRouter()
	const { me } = useMe()
	const { act, busy } = useAct()
	const [target, setTarget] = useState<DepositTarget | null>(null)
	const [editing, setEditing] = useState(false)
	const [removing, setRemoving] = useState(false)
	const percent = percentOf(goal)
	const status = statusOf(goal, today)
	const done = isDone(goal)
	const facts = [
		...(done ? [] : [{ label: 'חסרים עוד', value: <Money value={goal.plan.rest} /> }]),
		{ label: 'בצד כל חודש', value: goal.monthly > 0 ? <Money value={goal.monthly} /> : 'לא נקבע' },
		...(goal.dueOn ? [{ label: 'תאריך היעד', value: fullDay(goal.dueOn) }] : []),
		...(!done && goal.plan.readyOn ? [{ label: 'סיום בקצב הזה', value: monthYear(goal.plan.readyOn) }] : []),
	]
	const givers = goal.people.filter(person => person.amount > 0)
	return (
		<div className="flex flex-col gap-4 lg:gap-5">
			<header className="flex items-center gap-2">
				<Link
					href="/goals"
					aria-label="חזרה ליעדים"
					className="flex size-[46px] shrink-0 items-center justify-center rounded-full bg-white text-act hover:bg-act-soft"
				>
					<ArrowRight size={22} />
				</Link>
				<h1 className="min-w-0 flex-1 truncate px-1 text-[23px] font-bold">{goal.name}</h1>
				{goal.mine ? (
					<>
						<IconButton label="עריכת היעד" onClick={() => setEditing(true)}>
							<Pencil size={20} />
						</IconButton>
						<IconButton label="מחיקת היעד" onClick={() => setRemoving(true)} className="!text-bad">
							<Trash2 size={20} />
						</IconButton>
					</>
				) : null}
			</header>
			<div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] lg:gap-5">
				<div className="flex min-w-0 flex-col gap-4 lg:gap-5">
					<Card className="flex flex-col items-center gap-4 text-center sm:!p-7">
						<Ring
							percent={percent}
							size={168}
							stroke={14}
							color={done ? 'var(--color-good-fill)' : 'var(--color-act)'}
							label={`${percent} אחוז מהיעד`}
						>
							<Disc name={goalArt(goal)} size={104} />
						</Ring>
						<div>
							<Money value={goal.saved} className="text-[42px] leading-tight font-extrabold text-act" />
							<p className="text-mute">
								מתוך <Money value={goal.target} />, <span className="num">{percent}%</span>
							</p>
						</div>
						{goal.householdId && me.household ? <Chip>משותף עם {me.household.name}</Chip> : null}
						<div className="flex w-full gap-3">
							<Button variant="primary" className="flex-1" onClick={() => setTarget({ goal, way: 'in' })}>
								להוסיף
							</Button>
							{goal.saved > 0 ? (
								<Button className="flex-1" onClick={() => setTarget({ goal, way: 'out' })}>
									להוציא
								</Button>
							) : null}
						</div>
					</Card>
					{done ? (
						<Notice tone="good" art="gift" title="היעד הושג">
							כל הסכום נחסך. מה שנקבע לחודש כבר לא יורד מהכסף הפנוי.
						</Notice>
					) : status.kind === 'behind' && goal.mine ? (
						<Notice
							tone="warn"
							art="warn"
							action={
								<Button
									size="sm"
									className="min-h-11 bg-white"
									busy={busy}
									onClick={() =>
										act(api => api.goals({ id: goal.id }).patch({ monthly: status.needed }), {
											done: 'הסכום החודשי עודכן',
										})
									}
								>
									לעדכן
								</Button>
							}
						>
							<StatusLine goal={goal} today={today} />
						</Notice>
					) : (
						<Notice
							tone={status.kind === 'late' || status.kind === 'behind' ? 'warn' : 'info'}
							art={goalArt(goal)}
							action={
								goal.mine && (status.kind === 'late' || status.kind === 'idle' || status.kind === 'far') ? (
									<Button size="sm" className="min-h-11 bg-white" onClick={() => setEditing(true)}>
										{status.kind === 'late' ? 'לשנות תאריך' : 'לקבוע סכום'}
									</Button>
								) : null
							}
						>
							<StatusLine goal={goal} today={today} />
						</Notice>
					)}
					<Card>
						<dl className="flex flex-col divide-y divide-line">
							{facts.map(fact => (
								<div key={fact.label} className="flex min-h-12 items-center justify-between gap-3">
									<dt className="text-mute">{fact.label}</dt>
									<dd className="font-bold">{fact.value}</dd>
								</div>
							))}
						</dl>
					</Card>
				</div>
				<div className="flex min-w-0 flex-col gap-4 lg:gap-5">
					{deposits.length ? (
						<Card className="sm:!p-6">
							<CardHead title="הדרך ליעד" />
							<SavedChart goal={goal} deposits={deposits} today={today} />
						</Card>
					) : null}
					{goal.householdId && goal.people.length ? (
						<Card className="sm:!p-6">
							<CardHead title="מי שם כמה" />
							<StackBar
								height={24}
								label="החלק של כל אחד במה שנחסך"
								parts={givers.map((person, i) => ({
									value: person.amount,
									color: PEOPLE_COLORS[i % PEOPLE_COLORS.length] as string,
								}))}
							/>
							<Rows className="mt-2">
								{goal.people.map(person => {
									const place = givers.indexOf(person)
									return (
										<div key={person.id} className="flex min-h-14 items-center gap-3 py-2">
											<Avatar name={person.name} size={38} />
											<span className="flex-1 truncate font-semibold">
												{person.name}
												{person.me ? ' (אני)' : ''}
											</span>
											{place >= 0 ? (
												<span
													aria-hidden="true"
													className="size-[11px] rounded-[4px]"
													style={{ background: PEOPLE_COLORS[place % PEOPLE_COLORS.length] }}
												/>
											) : null}
											<Money value={person.amount} className="font-bold" />
										</div>
									)
								})}
							</Rows>
						</Card>
					) : null}
					<Card className="sm:!p-6">
						<CardHead title="מה נכנס ומה יצא" />
						{deposits.length ? (
							<Rows>
								{deposits.map(deposit => {
									const into = deposit.amount > 0
									return (
										<div key={deposit.id} className="flex min-h-16 items-center gap-3 py-2">
											<span
												aria-hidden="true"
												className={`flex size-11 shrink-0 items-center justify-center rounded-full ${into ? 'bg-good-soft text-good' : 'bg-warn-soft text-warn'}`}
											>
												{into ? <ArrowDownToLine size={20} /> : <ArrowUpFromLine size={20} />}
											</span>
											<span className="min-w-0 flex-1">
												<span className="block font-semibold">{into ? 'נוסף ליעד' : 'יצא מהיעד'}</span>
												<span className="block truncate text-[13.5px] text-mute">
													{relativeDay(deposit.on, today)}
													{goal.householdId ? `, ${deposit.name}` : ''}
												</span>
											</span>
											<Money
												value={deposit.amount}
												sign
												exact
												className={into ? 'text-[17px] font-bold text-good' : 'text-[17px] font-bold'}
											/>
										</div>
									)
								})}
							</Rows>
						) : (
							<Empty art="coins" title="עוד לא נוסף כסף">
								כל סכום שמוסיפים או מוציאים נרשם כאן.
							</Empty>
						)}
						{deposits.length === 50 ? <p className="pt-3 text-sm text-mute">מוצגות 50 הפעולות האחרונות.</p> : null}
					</Card>
				</div>
			</div>
			<DepositSheet target={target} onClose={() => setTarget(null)} />
			<GoalSheet open={editing} goal={goal} emergency={emergency} today={today} onClose={() => setEditing(false)} />
			<Confirm
				open={removing}
				onClose={() => setRemoving(false)}
				title={`למחוק את ${goal.name}?`}
				yes="למחוק"
				danger
				busy={busy}
				onYes={async () => {
					// No refresh here: this page would answer "not found" before the move to the list.
					const gone = await act(api => api.goals({ id: goal.id }).delete(), { done: 'היעד נמחק', refresh: false })
					if (!gone) return
					router.push('/goals')
					router.refresh()
				}}
			>
				היעד וכל ההיסטוריה שלו יימחקו ואי אפשר לשחזר אותם. הכסף בבנק לא זז.
			</Confirm>
		</div>
	)
}
