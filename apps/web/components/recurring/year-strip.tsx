'use client'

import type { Day } from 'core'
import { useState } from 'react'
import { Art, type ArtName, Disc } from '@/components/art'
import { cx, Money, Row, Rows } from '@/components/ui'
import { dayMonth, monthYear } from '@/lib/format'
import { EndAmount, Name } from './parts'

export interface StripMonth {
	month: string
	entries: { itemId: string; name: string; on: Day; amount: number; art: ArtName; yearly: boolean }[]
}

const short = (month: string) =>
	new Intl.DateTimeFormat('he-IL', { month: 'short', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`))

/** Twelve months as bars: yearly payments, and under them the ones that come every two or three months. Tap for names. */
export const YearStrip = ({ months }: { months: StripMonth[] }) => {
	const sum = (m: StripMonth, yearly?: boolean) =>
		-m.entries.filter(e => yearly === undefined || e.yearly === yearly).reduce((a, e) => a + e.amount, 0)
	const top = months.reduce((a, m) => Math.max(a, sum(m)), 1)
	const heaviest = months.reduce((a, m) => (sum(m) > sum(a) ? m : a), months[0] as StripMonth)
	const [picked, setPicked] = useState(heaviest.month)
	const month = months.find(m => m.month === picked)
	return (
		<div>
			<div role="group" aria-label="12 החודשים הבאים" className="flex items-end gap-1 sm:gap-2">
				{months.map(m => {
					const yearly = m.entries.filter(e => e.yearly)
					return (
						<button
							key={m.month}
							type="button"
							aria-pressed={m.month === picked}
							aria-label={`${monthYear(`${m.month}-01`)}: ${m.entries.map(e => e.name).join(', ') || 'אין תשלומים'}`}
							onClick={() => setPicked(m.month)}
							className={cx(
								'flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl pt-1 pb-1.5 transition-colors',
								m.month === picked ? 'bg-act-soft' : 'hover:bg-bg',
							)}
						>
							<span className="flex h-[132px] w-full flex-col items-center justify-end gap-[2px]">
								{yearly[0] ? <Art name={yearly[0].art} size={20} /> : null}
								{sum(m, true) > 0 ? (
									<span
										className="w-3.5 rounded-[5px] bg-act sm:w-6"
										style={{ height: Math.max(5, (sum(m, true) / top) * 104) }}
									/>
								) : null}
								{sum(m, false) > 0 ? (
									<span
										className="w-3.5 rounded-[5px] bg-act-pale sm:w-6"
										style={{ height: Math.max(5, (sum(m, false) / top) * 104) }}
									/>
								) : null}
								{m.entries.length ? null : <span className="h-[5px] w-3.5 rounded-full bg-track sm:w-6" />}
							</span>
							<span className={cx('text-[13px]', m.month === picked ? 'font-bold text-act' : 'text-mute')}>
								<span className="sm:hidden">{Number(m.month.slice(5))}</span>
								<span className="hidden sm:inline">{short(m.month)}</span>
							</span>
						</button>
					)
				})}
			</div>
			<p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-mute">
				<span className="flex items-center gap-1.5">
					<span aria-hidden="true" className="size-3 rounded bg-act" />
					פעם בשנה
				</span>
				<span className="flex items-center gap-1.5">
					<span aria-hidden="true" className="size-3 rounded bg-act-pale" />
					כל חודשיים או רבעון
				</span>
			</p>
			<div aria-live="polite">
				{month ? (
					<div className="mt-3 rounded-[20px] bg-bg px-4 py-2">
						<p className="flex items-baseline justify-between gap-3 pt-1 font-semibold">
							{monthYear(`${month.month}-01`)}
							{month.entries.length > 1 ? <Money value={sum(month)} /> : null}
						</p>
						{month.entries.length ? (
							<Rows>
								{month.entries.map(e => (
									<Row
										key={`${e.itemId}:${e.on}`}
										href={`/recurring/${e.itemId}`}
										start={<Disc name={e.art} size={38} />}
										title={<Name>{e.name}</Name>}
										sub={dayMonth(e.on)}
										end={<EndAmount value={e.amount} />}
									/>
								))}
							</Rows>
						) : (
							<p className="py-3 text-mute">רק התשלומים הרגילים של כל חודש</p>
						)}
					</div>
				) : null}
			</div>
		</div>
	)
}
