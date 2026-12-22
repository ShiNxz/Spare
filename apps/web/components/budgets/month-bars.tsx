'use client'

import { monthName, monthYear } from '@/lib/format'
import { cx, Money } from '../ui'
import type { Month } from './model'

export interface BarPart {
	name: string
	value: number
	color: string
}

/** One column a month, the oldest first, with a dashed line at the amount they are measured against. */
export const MonthBars = ({
	months,
	parts,
	mark,
	height = 150,
	label,
	amounts = true,
}: {
	months: readonly Month[]
	parts: (month: Month) => BarPart[]
	/** The level of the dashed line, 0 for none. */
	mark: number
	height?: number
	label: string
	amounts?: boolean
}) => {
	const rows = months.map(month => ({ month, parts: parts(month).filter(part => part.value > 0) }))
	const total = (list: BarPart[]) => list.reduce((sum, part) => sum + part.value, 0)
	const top = Math.max(1, mark, ...rows.map(row => total(row.parts))) * 1.05
	return (
		<figure aria-label={label}>
			<div className="relative flex items-end gap-1.5 sm:gap-4" style={{ height }}>
				{rows.map(({ month, parts: list }) => (
					<div key={month.cycle.start} className="flex h-full flex-1 flex-col justify-end gap-[2px]">
						{list.map(part => (
							<span
								key={part.name}
								className="mx-auto w-full max-w-14 rounded-[5px] first:rounded-t-xl"
								style={{ height: `${(part.value / top) * 100}%`, background: part.color }}
							/>
						))}
					</div>
				))}
				{mark > 0 ? (
					<span
						aria-hidden="true"
						className="absolute inset-x-0 border-t-2 border-dashed border-ink/55"
						style={{ bottom: `${(mark / top) * 100}%` }}
					/>
				) : null}
			</div>
			<ol className="mt-2 flex gap-1.5 sm:gap-4">
				{rows.map(({ month, parts: list }, i) => (
					<li key={month.cycle.start} className="min-w-0 flex-1 text-center text-[13px] leading-tight">
						<span className={cx('block truncate', i === rows.length - 1 ? 'font-bold' : 'text-mute')}>
							<span className="sr-only">{monthYear(month.cycle.start)}</span>
							<span aria-hidden="true">{shortMonth(month.cycle.start)}</span>
						</span>
						{amounts ? <Money value={total(list)} className="text-[11px] font-semibold sm:text-[13.5px]" /> : null}
					</li>
				))}
			</ol>
		</figure>
	)
}

/** Month names are cut to three letters, except the short ones: "ספט׳", "מאי". */
export const shortMonth = (day: string) => {
	const name = monthName(day)
	return name.length > 4 ? `${name.slice(0, 3)}׳` : name
}
