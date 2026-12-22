'use client'
import { type Day, dayOfMonth } from 'core'
import { useEffect, useRef, useState } from 'react'
import { Money } from '@/components/ui'
import { dayMonth, relativeDay } from '@/lib/format'

export interface Point {
	on: Day
	balance: number
	notes: string[]
}

const HEIGHT = 168
const TOP = 14
const BOTTOM = 26

const niceStep = (span: number) => {
	const raw = span / 3
	const power = 10 ** Math.floor(Math.log10(raw))
	return ([1, 2, 5].find(n => n * power >= raw) ?? 10) * power
}

/** The bank balance over the month: what was, today, and the forecast. Time runs right to left, like the page. */
export const BalanceLine = ({ points, today, floor }: { points: Point[]; today: Day; floor: number }) => {
	const box = useRef<HTMLDivElement>(null)
	const [width, setWidth] = useState(320)
	const now = Math.max(
		0,
		points.findIndex(p => p.on === today),
	)
	const [at, setAt] = useState(now)
	useEffect(() => {
		if (!box.current) return
		const watch = new ResizeObserver(([entry]) => entry && setWidth(entry.contentRect.width))
		watch.observe(box.current)
		return () => watch.disconnect()
	}, [])
	useEffect(() => setAt(now), [now])

	const last = points.length - 1
	const values = points.map(p => p.balance)
	const showFloor = floor > 0 || Math.min(...values) < 0
	const low = Math.min(...values, ...(showFloor ? [floor] : []))
	const high = Math.max(...values, ...(showFloor ? [floor] : []))
	const span = Math.max(high - low, 100_00)
	const y = (value: number) => TOP + (1 - (value - (low - span * 0.08)) / (span * 1.16)) * (HEIGHT - TOP - BOTTOM)
	const x = (i: number) => width - 8 - (i / Math.max(1, last)) * (width - 16)
	const path = (from: number, to: number) =>
		points
			.slice(from, to + 1)
			.map((p, i) => `${i ? 'L' : 'M'}${x(from + i).toFixed(1)} ${y(p.balance).toFixed(1)}`)
			.join('')
	const step = niceStep(span)
	const grid: number[] = []
	for (let v = Math.ceil(low / step) * step; v <= high; v += step) grid.push(v)
	const picked = points[at] ?? points[now]
	const lowest = points.slice(now).reduce((a, b) => (b.balance < a.balance ? b : a))
	const lowestAt = points.indexOf(lowest)
	if (!picked) return null
	const under = lowest.balance < floor
	const ticks = [...new Set([0, now, last])].filter(i => i === now || Math.abs(x(i) - x(now)) > 58)

	return (
		<div>
			<div className="mb-2 flex min-h-12 items-start justify-between gap-3">
				<p className="text-[15px] text-mute">
					<span className="block font-semibold text-ink">{relativeDay(picked.on, today)}</span>
					{picked.notes.length ? picked.notes.join(', ') : picked.on > today ? 'לפי התחזית' : 'היתרה בסוף היום'}
				</p>
				<Money
					value={picked.balance}
					className={`text-2xl font-bold ${picked.balance < 0 ? 'text-bad' : 'text-ink'}`}
				/>
			</div>
			<div ref={box} className="relative" style={{ height: HEIGHT }}>
				<svg
					role="img"
					aria-label={`היתרה בבנק מ-${dayMonth(points[0]?.on ?? today)} עד ${dayMonth(points[last]?.on ?? today)}. ${
						under ? 'היתרה צפויה לרדת מתחת לרצפה' : 'היתרה לא צפויה לרדת מתחת לרצפה'
					}. הנקודה הנמוכה מהיום והלאה: ${dayMonth(lowest.on)}.`}
					width={width}
					height={HEIGHT}
					viewBox={`0 0 ${width} ${HEIGHT}`}
					className="absolute inset-0"
				>
					{grid.map(v => (
						<line key={v} x1={0} x2={width} y1={y(v)} y2={y(v)} stroke="var(--color-line)" />
					))}
					{showFloor ? (
						<line
							x1={0}
							x2={width}
							y1={y(floor)}
							y2={y(floor)}
							stroke="var(--color-bad-fill)"
							strokeWidth={1.5}
							strokeDasharray="2 5"
							strokeLinecap="round"
						/>
					) : null}
					<path
						d={path(0, now)}
						fill="none"
						stroke="var(--color-act)"
						strokeWidth={2.5}
						strokeLinejoin="round"
						strokeLinecap="round"
					/>
					<path
						d={path(now, last)}
						fill="none"
						stroke="var(--color-act-mid)"
						strokeWidth={2.5}
						strokeDasharray="1 6"
						strokeLinejoin="round"
						strokeLinecap="round"
					/>
					<line
						x1={x(at)}
						x2={x(at)}
						y1={TOP - 8}
						y2={HEIGHT - BOTTOM}
						stroke="var(--color-act-pale)"
						strokeWidth={1.5}
					/>
					{lowestAt > now ? (
						<circle
							cx={x(lowestAt)}
							cy={y(lowest.balance)}
							r={5}
							fill="#fff"
							stroke={under ? 'var(--color-bad-fill)' : 'var(--color-act-mid)'}
							strokeWidth={2.5}
						/>
					) : null}
					<circle
						cx={x(now)}
						cy={y(points[now]?.balance ?? 0)}
						r={5}
						fill="var(--color-act)"
						stroke="#fff"
						strokeWidth={2}
					/>
					<circle cx={x(at)} cy={y(picked.balance)} r={7} fill="var(--color-act)" stroke="#fff" strokeWidth={3} />
				</svg>
				<div aria-hidden="true" className="pointer-events-none absolute inset-0 text-xs text-mute">
					{grid.map(v => (
						<span key={v} className="absolute left-0 rounded bg-white pe-1" style={{ top: y(v) - 9 }}>
							<Money value={v} />
						</span>
					))}
					{ticks.map(i => (
						<span
							key={i}
							className={`absolute bottom-0 whitespace-nowrap ${i === now ? 'font-bold text-act' : ''} ${
								i === 0 ? '' : i === last ? '' : '-translate-x-1/2'
							}`}
							style={i === 0 ? { right: 0 } : i === last ? { left: 0 } : { left: x(i) }}
						>
							{i === now ? 'היום' : `${dayOfMonth(points[i]?.on ?? today)}.${Number(points[i]?.on.slice(5, 7))}`}
						</span>
					))}
				</div>
				{/* A slider over the drawing gives touch, mouse and keyboard one way to read a day. */}
				<input
					type="range"
					aria-label="קריאת יום בגרף"
					aria-valuetext={dayMonth(picked.on)}
					min={0}
					max={last}
					value={at}
					onChange={event => setAt(Number(event.target.value))}
					onPointerMove={event => {
						if (event.pointerType !== 'mouse') return
						const area = event.currentTarget.getBoundingClientRect()
						const part = (area.right - 8 - event.clientX) / (area.width - 16)
						setAt(Math.round(Math.min(1, Math.max(0, part)) * last))
					}}
					onPointerLeave={event => event.pointerType === 'mouse' && setAt(now)}
					className="absolute inset-0 m-0 size-full cursor-crosshair touch-pan-y appearance-none rounded-xl bg-transparent [&::-moz-range-thumb]:opacity-0 [&::-webkit-slider-thumb]:h-40 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:opacity-0"
				/>
			</div>
			<p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13.5px] text-mute">
				<Key className="border-solid border-act">מה שהיה</Key>
				<Key className="border-dotted border-act-mid">תחזית</Key>
				{showFloor ? (
					<Key className="border-dotted border-bad-fill">{floor > 0 ? 'הרצפה שנקבעה' : 'אפס בחשבון'}</Key>
				) : null}
			</p>
		</div>
	)
}

const Key = ({ className, children }: { className: string; children: string }) => (
	<span className="inline-flex items-center gap-1.5">
		<span aria-hidden="true" className={`w-5 border-t-[3px] ${className}`} />
		{children}
	</span>
)
