'use client'

import { type Day, dayOfMonth, weekday } from 'core'
import { useState } from 'react'
import { Art, type ArtName, Disc, TINTS } from '@/components/art'
import { cx, Money, Row, Rows } from '@/components/ui'
import { longDay } from '@/lib/format'
import { type EntryState, STATE } from './model'
import { EndAmount, Name } from './parts'

export interface Entry {
	key: string
	itemId: string
	name: string
	amount: number
	art: ArtName
	state: EntryState
	variable: boolean
}
export interface GridDay {
	on: Day
	entries: Entry[]
	/** The bank balance expected at the end of the day. */
	balance: number | null
	/** A card bill leaving the bank that day. */
	bill: number | null
}

const WEEKDAYS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש']

/** A month with a drawing on every day something moves. Tapping a day tells what. `large` writes the sums in on a computer. */
export const MonthGrid = ({
	days,
	today,
	label,
	large,
	start,
}: {
	days: GridDay[]
	today: Day
	label: string
	large?: boolean
	start?: Day
}) => {
	const [picked, setPicked] = useState<Day | null>(start ?? null)
	const day = days.find(d => d.on === picked)
	const offset = days[0] ? weekday(days[0].on) : 0
	return (
		<div>
			<div role="group" aria-label={label} className="grid grid-cols-7 gap-1 text-center">
				{WEEKDAYS.map(name => (
					<span key={name} aria-hidden="true" className="pb-0.5 text-[13px] text-mute">
						{name}
					</span>
				))}
				{days.map((d, i) => {
					const shown = [...new Set(d.entries.map(e => e.art))].slice(0, 2)
					const isToday = d.on === today
					const past = d.on < today
					const busy = d.entries.length > 0 || d.bill !== null
					const sum = d.entries.reduce((a, e) => a + e.amount, 0)
					const look = cx(
						'flex min-h-[46px] flex-col items-center justify-center gap-px rounded-[14px]',
						large && 'lg:min-h-[78px] lg:gap-1',
						isToday ? 'bg-act font-bold text-white' : busy ? 'font-bold text-ink' : past ? 'text-mute' : 'text-ink',
						picked === d.on && 'outline-3 outline-offset-1 outline-act-mid',
					)
					const style = {
						...(i === 0 ? { gridColumnStart: offset + 1 } : {}),
						...(busy && !isToday ? { background: TINTS[shown[0] ?? 'card'] } : {}),
					}
					const inside = (
						<>
							{busy ? (
								<span className={cx('flex gap-px', past && 'opacity-60')}>
									{(shown.length ? shown : (['card'] as const)).map(name => (
										<Art key={name} name={name} size={shown.length > 1 ? 17 : 21} />
									))}
								</span>
							) : null}
							<span className={cx('leading-tight', busy ? 'text-[12.5px]' : 'text-sm')}>{dayOfMonth(d.on)}</span>
							{large && d.entries.length ? (
								<Money
									value={sum}
									sign
									className={cx(
										'hidden text-[12.5px] font-semibold lg:block',
										!isToday && (sum > 0 ? 'text-good' : 'text-mute'),
									)}
								/>
							) : null}
						</>
					)
					if (!busy && !large)
						return (
							<span key={d.on} aria-current={isToday ? 'date' : undefined} className={look} style={style}>
								{inside}
							</span>
						)
					return (
						<button
							key={d.on}
							type="button"
							aria-pressed={picked === d.on}
							aria-current={isToday ? 'date' : undefined}
							aria-label={`${longDay(d.on)}: ${
								[
									...d.entries.map(e => `${e.name}, ${STATE[e.state](e.amount)}`),
									...(d.bill === null ? [] : ['חיוב כרטיס אשראי']),
								].join('. ') || 'אין תשלומים קבועים'
							}`}
							onClick={() => setPicked(now => (now === d.on ? null : d.on))}
							className={look}
							style={style}
						>
							{inside}
						</button>
					)
				})}
			</div>
			<div aria-live="polite">
				{day ? (
					<div className="mt-4 rounded-[20px] bg-bg px-4 py-2">
						<p className="flex items-baseline justify-between gap-3 pt-1 font-semibold">
							{longDay(day.on)}
							{day.balance === null ? null : (
								<span className="text-sm font-normal text-mute">
									בבנק בסוף היום, בערך <Money value={day.balance} className="font-semibold text-ink" />
								</span>
							)}
						</p>
						{day.entries.length || day.bill !== null ? (
							<Rows>
								{day.entries.map(e => (
									<Row
										key={e.key}
										href={`/recurring/${e.itemId}`}
										start={<Disc name={e.art} size={38} />}
										title={<Name>{e.name}</Name>}
										sub={STATE[e.state](e.amount)}
										tone={e.state === 'late' ? 'bad' : undefined}
										end={<EndAmount value={e.amount} about={e.variable && e.state !== 'done'} exact />}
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
							</Rows>
						) : (
							<p className="py-3 text-mute">אין תשלומים קבועים ביום הזה</p>
						)}
					</div>
				) : null}
			</div>
		</div>
	)
}
