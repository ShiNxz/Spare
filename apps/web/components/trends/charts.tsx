'use client'

import { ChevronDown } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { cx, Money } from '@/components/ui'
import type { Point } from './model'

export interface Series {
	key: string
	name: string
	color: string
}

/** Clean steps for an axis that covers these agorot. */
const ticksOf = (low: number, high: number) => {
	const span = Math.max(high - low, 10_000) / 4
	const power = 10 ** Math.floor(Math.log10(span))
	const step = ([1, 2, 2.5, 5, 10].find(n => n * power >= span) ?? 10) * power
	const from = Math.floor(low / step)
	const to = Math.max(from + 1, Math.ceil(high / step))
	return Array.from({ length: to - from + 1 }, (_, i) => (from + i) * step)
}

export const Legend = ({ series, className }: { series: readonly Series[]; className?: string }) => (
	<ul className={cx('flex flex-wrap gap-x-4 gap-y-1 text-sm', className)}>
		{series.map(s => (
			<li key={s.key} className="flex items-center gap-1.5">
				<span aria-hidden="true" className="size-[11px] rounded-[4px]" style={{ background: s.color }} />
				{s.name}
			</li>
		))}
	</ul>
)

/** The numbers behind a chart, for anyone who would rather read them. */
export const AsTable = ({
	caption,
	head,
	rows,
}: {
	caption: string
	head: readonly string[]
	rows: readonly { name: ReactNode; cells: readonly (number | string)[] }[]
}) => (
	<details className="group mt-2">
		<summary className="-mb-2 inline-flex min-h-11 list-none items-center gap-1 rounded-xl text-[15px] font-semibold text-act [&::-webkit-details-marker]:hidden">
			<ChevronDown size={18} aria-hidden="true" className="transition-transform group-open:rotate-180" />
			כטבלה
		</summary>
		<div className="mt-3 overflow-x-auto">
			<table className="w-full text-sm">
				<caption className="sr-only">{caption}</caption>
				<thead>
					<tr className="text-mute">
						{head.map((h, i) => (
							<th
								key={h}
								scope="col"
								className={cx(
									'py-2 font-medium whitespace-nowrap',
									i ? 'ps-3 text-end' : 'sticky start-0 bg-white text-start',
								)}
							>
								{h}
							</th>
						))}
					</tr>
				</thead>
				<tbody className="divide-y divide-line">
					{rows.map((row, i) => (
						<tr key={i}>
							<th scope="row" className="sticky start-0 bg-white py-2 text-start font-medium whitespace-nowrap">
								{row.name}
							</th>
							{row.cells.map((cell, j) => (
								<td key={j} className="py-2 ps-3 text-end">
									{typeof cell === 'number' ? <Money value={cell} /> : <span className="num">{cell}</span>}
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	</details>
)

/**
 * Columns by month, right to left like the page. `stack` piles the series up, `group` puts them side by side, `net` is
 * one series that can go under zero. Hovering, focusing or tapping a month opens its numbers.
 */
export const Columns = ({
	points,
	series,
	values,
	mode,
	label,
	selected,
	height = 210,
	totalName,
	extra,
}: {
	points: readonly Point[]
	series: readonly Series[]
	/** By month, then by series. */
	values: readonly (readonly number[])[]
	mode: 'stack' | 'group' | 'net'
	label: string
	selected?: string
	height?: number
	/** What the sum of the series is called; without it no sum is shown. */
	totalName?: string
	/** One more number per month, said in the tooltip and the table but not drawn. */
	extra?: { name: string; values: readonly number[] }
}) => {
	const router = useRouter()
	const box = useRef<HTMLDivElement>(null)
	const [active, setActive] = useState<number | null>(null)
	const [only, setOnly] = useState<string | null>(null)
	useEffect(() => {
		if (active === null) return
		const away = (event: PointerEvent) => !box.current?.contains(event.target as Node) && setActive(null)
		document.addEventListener('pointerdown', away)
		return () => document.removeEventListener('pointerdown', away)
	}, [active])

	const pickable = mode === 'stack' && series.length > 2
	const shown = series.map((s, i) => ({ ...s, i })).filter(s => !only || s.key === only)
	const tops = values.map(row => {
		const parts = shown.map(s => row[s.i] ?? 0)
		return mode === 'stack' ? parts.reduce((a, b) => a + Math.max(0, b), 0) : Math.max(0, ...parts)
	})
	const ticks = ticksOf(mode === 'net' ? Math.min(0, ...values.map(v => v[0] ?? 0)) : 0, Math.max(...tops, 0))
	const low = ticks[0] ?? 0
	const high = ticks.at(-1) ?? 1
	const at = (value: number) => ((value - low) / (high - low)) * 100
	const crowded = points.length > 7
	const current = active === null ? null : points[active]

	return (
		<div role="group" aria-label={label}>
			{pickable ? (
				<div role="group" aria-label="להציג רק חלק אחד" className="-mt-1 mb-3 flex flex-wrap gap-x-1">
					{series.map(s => (
						<button
							key={s.key}
							type="button"
							aria-pressed={only === s.key}
							onClick={() => setOnly(now => (now === s.key ? null : s.key))}
							className={cx(
								'flex min-h-11 items-center gap-1.5 rounded-full px-2.5 text-sm transition-colors',
								only === s.key ? 'bg-act-soft font-semibold' : 'hover:bg-bg',
								only && only !== s.key && 'text-mute',
							)}
						>
							<span aria-hidden="true" className="size-[11px] rounded-[4px]" style={{ background: s.color }} />
							{s.name}
						</button>
					))}
				</div>
			) : series.length > 1 ? (
				<Legend series={series} className="mb-4" />
			) : null}
			<div ref={box} className="relative flex gap-2" onPointerLeave={e => e.pointerType === 'mouse' && setActive(null)}>
				<div aria-hidden="true" className="relative w-[50px] shrink-0 text-[12px] text-mute" style={{ height }}>
					{ticks.map(tick => (
						<span key={tick} className="absolute end-0 translate-y-1/2" style={{ bottom: `${at(tick)}%` }}>
							<Money value={tick} />
						</span>
					))}
				</div>
				<div className="relative min-w-0 flex-1">
					<div aria-hidden="true" className="absolute inset-x-0 top-0" style={{ height }}>
						{ticks.map(tick => (
							<span
								key={tick}
								className={cx('absolute inset-x-0 h-px', tick === 0 ? 'bg-act-pale' : 'bg-line')}
								style={{ bottom: `${at(tick)}%` }}
							/>
						))}
					</div>
					<div className="relative flex">
						{points.map((p, i) => {
							const row = values[i] ?? []
							const chosen = selected === p.key
							let base = 0
							return (
								<button
									key={p.key}
									type="button"
									aria-label={`${p.full}${p.note ? `, ${p.note}` : ''}${p.href ? ', לבחור את החודש הזה' : ''}`}
									aria-pressed={p.href ? chosen : undefined}
									onPointerEnter={e => e.pointerType === 'mouse' && setActive(i)}
									onFocus={() => setActive(i)}
									onBlur={() => setActive(null)}
									onClick={() => {
										setActive(i)
										if (p.href) router.replace(p.href, { scroll: false })
									}}
									className={cx(
										'min-w-0 flex-1 rounded-xl transition-colors focus-visible:outline-offset-0',
										active === i ? 'bg-act-soft/70' : chosen && 'bg-bg',
									)}
								>
									<span
										className={cx(
											'relative flex items-stretch justify-center gap-[2px]',
											mode !== 'stack' && 'px-[2px]',
										)}
										style={{ height }}
									>
										{mode === 'stack' ? (
											<span className={cx('relative w-full max-w-6', crowded ? 'mx-[3px]' : 'mx-1')}>
												{shown.map(s => {
													const value = Math.max(0, row[s.i] ?? 0)
													if (!value) return null
													const from = base
													base += value
													const last = shown.every(o => o.i <= s.i || !((row[o.i] ?? 0) > 0))
													return (
														<span
															key={s.key}
															className={cx('absolute inset-x-0', last && 'rounded-t-[4px]')}
															style={{
																bottom: `calc(${at(from)}% + ${from ? 2 : 0}px)`,
																height: `max(1px, calc(${at(value) - at(0)}% - ${from ? 2 : 0}px))`,
																background: s.color,
															}}
														/>
													)
												})}
											</span>
										) : (
											shown.map(s => {
												const value = row[s.i] ?? 0
												const bad = mode === 'net' && value < 0
												return (
													<span key={s.key} className={cx('relative w-full', mode === 'net' ? 'max-w-6' : 'max-w-4')}>
														<span
															className={cx('absolute inset-x-0', bad ? 'rounded-b-[4px]' : 'rounded-t-[4px]')}
															style={{
																bottom: `${at(Math.min(0, value))}%`,
																height: `${Math.abs(at(value) - at(0))}%`,
																background: bad ? 'var(--color-bad-fill)' : s.color,
															}}
														/>
													</span>
												)
											})
										)}
									</span>
									<span
										className={cx(
											'block pt-1.5 pb-1 text-center text-[12px]',
											chosen ? 'font-bold text-act' : 'text-mute',
											crowded && i % 2 === (points.length - 1) % 2 ? '' : crowded && 'max-sm:opacity-0',
										)}
									>
										{p.label}
									</span>
								</button>
							)
						})}
					</div>
					{current && active !== null ? (
						<div
							role="status"
							className="pointer-events-none absolute top-0 z-10 w-max min-w-36 max-w-[75%] rounded-2xl bg-white p-3 text-start text-sm shadow-[0_6px_26px_rgb(30_26_60/.2)]"
							style={
								active < points.length / 2
									? { insetInlineStart: `calc(${((active + 1) / points.length) * 100}% + 4px)` }
									: { insetInlineEnd: `calc(${(1 - active / points.length) * 100}% + 4px)` }
							}
						>
							<p className="font-bold">{current.full}</p>
							{current.note ? <p className="text-[13px] text-mute">{current.note}</p> : null}
							<dl className="mt-1.5 flex flex-col gap-1">
								{[...shown]
									.filter(s => mode !== 'stack' || (values[active]?.[s.i] ?? 0) > 0)
									.map(s => (
										<div key={s.key} className="flex items-center gap-2">
											<span aria-hidden="true" className="h-[3px] w-3 rounded-full" style={{ background: s.color }} />
											<dt className="flex-1 text-mute">{s.name}</dt>
											<dd className="font-bold">
												<Money value={values[active]?.[s.i] ?? 0} />
											</dd>
										</div>
									))}
								{extra ? (
									<div className="mt-0.5 flex gap-2 border-t border-line pt-1.5">
										<dt className="flex-1 text-mute">{extra.name}</dt>
										<dd className="font-bold">
											<Money value={extra.values[active] ?? 0} />
										</dd>
									</div>
								) : null}
								{totalName && !only ? (
									<div className="mt-0.5 flex gap-2 border-t border-line pt-1.5">
										<dt className="flex-1 text-mute">{totalName}</dt>
										<dd className="font-bold">
											<Money value={(values[active] ?? []).reduce((a, b) => a + b, 0)} />
										</dd>
									</div>
								) : null}
							</dl>
						</div>
					) : null}
				</div>
			</div>
		</div>
	)
}

/** Columns with their table under them. */
export const MonthChart = (props: Parameters<typeof Columns>[0]) => {
	const { extra } = props
	const total = props.totalName
	return (
		<>
			<Columns {...props} />
			<AsTable
				caption={props.label}
				head={['חודש', ...props.series.map(s => s.name), ...(total ? [total] : []), ...(extra ? [extra.name] : [])]}
				rows={props.points
					.map((p, i) => {
						const row = props.values[i] ?? []
						return {
							name: p.note === 'עד היום' ? `${p.full}, עד היום` : p.full,
							cells: [
								...row,
								...(total ? [row.reduce((a, b) => a + b, 0)] : []),
								...(extra ? [extra.values[i] ?? 0] : []),
							],
						}
					})
					.reverse()}
			/>
		</>
	)
}
