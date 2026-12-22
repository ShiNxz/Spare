'use client'

import type { Day } from 'core'
import { type PointerEvent, useState } from 'react'
import { relativeDay } from '@/lib/format'
import { Money } from '../ui'

export interface Series {
	name: string
	color: string
	dashed?: boolean
	points: readonly { on: Day; value: number }[]
}

/**
 * Lines over days, the first day on the right like the rest of the page. All series share the same days. Touching or
 * pointing at a day shows its amounts above the chart. Text is HTML over the drawing, so it is not stretched with it.
 */
export const LineChart = ({
	series,
	today,
	label,
	height = 190,
}: {
	series: readonly Series[]
	today: Day
	label: string
	height?: number
}) => {
	const [at, setAt] = useState<number | null>(null)
	const days = series[0]?.points.map(p => p.on) ?? []
	const n = days.length
	if (n < 2) return null
	const values = series.flatMap(s => s.points.map(p => p.value))
	const high = Math.max(...values)
	const low = Math.min(...values)
	const pad = Math.max((high - low) * 0.12, Math.abs(high) * 0.02, 1000)
	const top = high + pad
	const bottom = low - pad
	const x = (i: number) => 100 - (i / (n - 1)) * 100
	const y = (value: number) => ((top - value) / (top - bottom)) * 100
	const shown = at === null ? n - 1 : Math.min(at, n - 1)
	const move = (event: PointerEvent<HTMLDivElement>) => {
		const box = event.currentTarget.getBoundingClientRect()
		setAt(Math.round(Math.min(1, Math.max(0, (box.right - event.clientX) / box.width)) * (n - 1)))
	}
	return (
		<div>
			<div className="mb-3 flex flex-wrap items-baseline gap-x-5 gap-y-1 text-[15px]">
				<span className="min-w-20 text-mute">{relativeDay(days[shown] as Day, today)}</span>
				{series.map(s => (
					<span key={s.name} className="flex items-center gap-1.5">
						<svg aria-hidden="true" width="18" height="4">
							<line
								x1="1"
								x2="17"
								y1="2"
								y2="2"
								stroke={s.color}
								strokeWidth="3"
								strokeLinecap="round"
								strokeDasharray={s.dashed ? '4 5' : undefined}
							/>
						</svg>
						{s.name}
						<Money value={s.points[shown]?.value ?? 0} className="font-bold" />
					</span>
				))}
			</div>
			<div
				role="img"
				aria-label={label}
				className="relative touch-pan-y"
				style={{ height }}
				onPointerMove={move}
				onPointerDown={move}
				onPointerLeave={() => setAt(null)}
			>
				<svg
					aria-hidden="true"
					viewBox="0 0 100 100"
					preserveAspectRatio="none"
					className="absolute inset-0 size-full overflow-visible"
				>
					{[0.25, 0.5, 0.75].map(part => (
						<line
							key={part}
							x1="0"
							x2="100"
							y1={part * 100}
							y2={part * 100}
							stroke="var(--color-line)"
							vectorEffect="non-scaling-stroke"
						/>
					))}
					{bottom < 0 && top > 0 ? (
						<line
							x1="0"
							x2="100"
							y1={y(0)}
							y2={y(0)}
							stroke="var(--color-bad-fill)"
							strokeWidth="1.5"
							strokeDasharray="4 4"
							vectorEffect="non-scaling-stroke"
						/>
					) : null}
					{at === null ? null : (
						<line
							x1={x(shown)}
							x2={x(shown)}
							y1="0"
							y2="100"
							stroke="var(--color-act-pale)"
							vectorEffect="non-scaling-stroke"
						/>
					)}
					{series.map(s => (
						<polyline
							key={s.name}
							points={s.points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')}
							fill="none"
							stroke={s.color}
							strokeWidth="3"
							strokeLinecap="round"
							strokeLinejoin="round"
							strokeDasharray={s.dashed ? '4 7' : undefined}
							vectorEffect="non-scaling-stroke"
						/>
					))}
				</svg>
				{[0.25, 0.75].map(part => (
					<span
						key={part}
						aria-hidden="true"
						className="absolute left-0 -translate-y-full text-xs leading-tight text-mute"
						style={{ top: `${part * 100}%` }}
					>
						<Money value={Math.round((top - part * (top - bottom)) / 100) * 100} />
					</span>
				))}
				{series.map(s => (
					<span
						key={s.name}
						aria-hidden="true"
						className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full shadow-[0_0_0_2.5px_#fff]"
						style={{ left: `${x(shown)}%`, top: `${y(s.points[shown]?.value ?? 0)}%`, background: s.color }}
					/>
				))}
				{bottom < 0 && top > 0 ? (
					<span
						aria-hidden="true"
						className="absolute right-0 rounded bg-white px-1 text-xs text-bad"
						style={{ top: `calc(${y(0)}% - 8px)` }}
					>
						אפס
					</span>
				) : null}
			</div>
			<div aria-hidden="true" className="mt-2 flex justify-between text-[13px] text-mute">
				<span>{relativeDay(days[0] as Day, today)}</span>
				<span>{relativeDay(days[n - 1] as Day, today)}</span>
			</div>
		</div>
	)
}
