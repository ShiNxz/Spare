import { addMonths, type Day, sumOf } from 'core'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { Disc } from '@/components/art'
import { Card, CardHead, Money, Row, TextLink } from '@/components/ui'
import { longDay, monthName, monthYear } from '@/lib/format'
import { BalanceLine } from './balance-line'
import { daysOf } from './days'
import { type CalendarData, STATE } from './model'
import { MonthGrid } from './month-grid'
import { EndAmount, Name } from './parts'

export const MONTHS_BACK = 13
export const MONTHS_AHEAD = 18

const hrefOf = (month: string) => `/recurring?tab=calendar&month=${month}`

const Step = ({ to, label, children }: { to: string | null; label: string; children: ReactNode }) =>
	to ? (
		<Link
			href={hrefOf(to)}
			scroll={false}
			aria-label={label}
			className="flex size-11 items-center justify-center rounded-full bg-act-soft text-act hover:bg-track"
		>
			{children}
		</Link>
	) : (
		<span className="size-11" />
	)

export const CalendarTab = ({ month }: { month: CalendarData }) => {
	const { today, from } = month
	const here = from.slice(0, 7) === today.slice(0, 7)
	const step = (n: number, limit: Day): string | null => {
		const to = addMonths(from, n).slice(0, 7)
		return (n < 0 ? to >= limit.slice(0, 7) : to <= limit.slice(0, 7)) ? to : null
	}
	const before = step(-1, addMonths(today, -MONTHS_BACK))
	const after = step(1, addMonths(today, MONTHS_AHEAD))
	const moves = [...month.done, ...month.due]
	const out = -sumOf(moves.filter(m => m.amount < 0).map(m => m.amount))
	const income = sumOf(moves.filter(m => m.amount > 0).map(m => m.amount))
	const days = daysOf(month)
	const busy = days.filter(day => day.entries.length || day.bill !== null)
	const ahead = busy.filter(day => day.on >= today)
	const agenda = here && ahead.length ? ahead : busy
	const name = monthName(from)
	return (
		<div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:items-start">
			<Card label={`לוח ${monthYear(from)}`}>
				<div className="mb-3 flex items-center justify-between gap-2">
					<Step to={before} label="החודש הקודם">
						<ChevronRight size={22} />
					</Step>
					<h2 className="text-center text-lg font-bold">
						{monthYear(from)}
						{here ? null : (
							<TextLink href="/recurring?tab=calendar" className="ms-3">
								להיום
							</TextLink>
						)}
					</h2>
					<Step to={after} label="החודש הבא">
						<ChevronLeft size={22} />
					</Step>
				</div>
				<dl className="mb-4 grid grid-cols-3 gap-2 text-center">
					<div className="rounded-2xl bg-good-soft px-1 py-2.5">
						<dt className="text-[13.5px] text-good">נכנס</dt>
						<dd className="text-[17px] font-bold text-good">
							<Money value={income} />
						</dd>
					</div>
					<div className="rounded-2xl bg-act-soft px-1 py-2.5">
						<dt className="text-[13.5px] text-mute">יוצא</dt>
						<dd className="text-[17px] font-bold">
							<Money value={out} />
						</dd>
					</div>
					<div className="rounded-2xl bg-bg px-1 py-2.5">
						<dt className="text-[13.5px] text-mute">הפרש</dt>
						<dd className="text-[17px] font-bold">
							<Money value={income - out} />
						</dd>
					</div>
				</dl>
				<MonthGrid key={from} days={days} today={today} label={`לוח ${monthYear(from)}`} large />
				<p className="mt-3 text-sm text-mute">
					כאן מופיעים רק תשלומים והכנסות קבועים. לוחצים על יום כדי לראות מה קורה בו.
				</p>
			</Card>
			<div className="flex flex-col gap-4">
				{month.line.length > 1 ? (
					<Card>
						<CardHead title="היתרה בבנק, יום אחרי יום" />
						<BalanceLine line={month.line} />
					</Card>
				) : null}
				<Card className="!pb-2">
					<CardHead title={agenda === ahead && here ? 'מהיום והלאה' : `כל מה שקורה ב${name}`} />
					{agenda.length ? (
						<ul className="flex flex-col gap-3">
							{agenda.map(day => (
								<li key={day.on}>
									<h3 className="flex items-baseline justify-between gap-3 border-b border-line pb-1 text-sm font-semibold text-mute">
										{day.on === today ? 'היום' : longDay(day.on)}
										{day.balance === null ? null : (
											<span className="font-normal">
												בבנק <Money value={day.balance} />
											</span>
										)}
									</h3>
									{day.entries.map(e => (
										<Row
											key={e.key}
											href={`/recurring/${e.itemId}`}
											start={<Disc name={e.art} size={38} />}
											title={<Name>{e.name}</Name>}
											sub={STATE[e.state](e.amount)}
											tone={e.state === 'late' ? 'bad' : undefined}
											end={<EndAmount value={e.amount} about={e.variable} />}
										/>
									))}
									{day.bill === null ? null : (
										<Row
											start={<Disc name="card" size={38} />}
											title="חיוב כרטיס אשראי"
											sub="כל הקניות שנצברו עד היום הזה"
											end={<EndAmount value={day.bill} />}
										/>
									)}
								</li>
							))}
						</ul>
					) : (
						<p className="pb-3 text-mute">אין תשלומים או הכנסות קבועים ב{name}.</p>
					)}
				</Card>
			</div>
		</div>
	)
}
