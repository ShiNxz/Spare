import type { Day } from 'core'
import { Money } from '@/components/ui'
import { dayMonth } from '@/lib/format'

/** The bank balance day by day, with its lowest point. */
export const BalanceLine = ({ line }: { line: { on: Day; balance: number }[] }) => {
	const first = line[0]
	const last = line.at(-1)
	if (!first || !last || line.length < 2) return null
	const lowest = line.reduce((a, b) => (b.balance < a.balance ? b : a), first)
	const highest = line.reduce((a, b) => (b.balance > a.balance ? b : a), first)
	// Zero is drawn only when the balance gets there: from zero, a few hundred shekels up or down would look flat.
	const crosses = lowest.balance < 0
	const span = highest.balance - lowest.balance || 1
	const top = crosses ? Math.max(0, highest.balance) : highest.balance
	const bottom = crosses ? lowest.balance : lowest.balance - span * 0.35
	const x = (i: number) => 100 - (i / (line.length - 1)) * 100
	const y = (value: number) => 4 + ((top - value) / (top - bottom || 1)) * 92
	const base = crosses ? y(0) : 100
	const path = line.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)} ${y(p.balance).toFixed(2)}`).join('')
	return (
		<div>
			<div
				role="img"
				aria-label={`היתרה הצפויה בבנק מ-${dayMonth(first.on)} עד ${dayMonth(last.on)}. הנקודה הנמוכה ביותר ב-${dayMonth(lowest.on)}${lowest.balance < 0 ? ', מתחת לאפס' : ''}`}
				className="relative h-28"
			>
				<svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="size-full overflow-visible">
					<path d={`${path}L0 ${base}L100 ${base}Z`} fill="var(--color-act-soft)" />
					<path
						d={`M0 ${base}H100`}
						stroke="var(--color-act-pale)"
						strokeWidth="1.5"
						vectorEffect="non-scaling-stroke"
					/>
					<path
						d={path}
						fill="none"
						stroke="var(--color-act)"
						strokeWidth="3"
						strokeLinejoin="round"
						strokeLinecap="round"
						vectorEffect="non-scaling-stroke"
					/>
				</svg>
				<span
					aria-hidden="true"
					className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white"
					style={{
						left: `${x(line.indexOf(lowest))}%`,
						top: `${y(lowest.balance)}%`,
						background: lowest.balance < 0 ? 'var(--color-bad-fill)' : 'var(--color-act)',
					}}
				/>
			</div>
			<div className="mt-2 flex justify-between gap-3 text-sm text-mute">
				<span>
					{dayMonth(first.on)}
					<Money value={first.balance} className="block font-semibold text-ink" />
				</span>
				<span className="text-end">
					{dayMonth(last.on)}
					<Money value={last.balance} className="block font-semibold text-ink" />
				</span>
			</div>
			<p className="mt-2 text-[15px]">
				הכי נמוך: <Money value={lowest.balance} className={lowest.balance < 0 ? 'font-bold text-bad' : 'font-bold'} />{' '}
				ב-
				{dayMonth(lowest.on)}. כולל הערכה לקניות יומיומיות.
			</p>
		</div>
	)
}
