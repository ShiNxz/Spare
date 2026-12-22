'use client'

import type { Day } from 'core'
import Link from 'next/link'
import { useState } from 'react'
import { useAct } from '@/lib/client'
import { Disc } from '../art'
import { Button, Card, cx, Money, TextLink } from '../ui'
import { MonthsPicker } from './goal-sheet'
import { type Emergency, fundTarget, type Goal } from './model'
import { StatusLine } from './status-line'

const FILL = '#9B6BFF'

/** Months of living the fund covers, one block a month, and how that number is made. */
export const EmergencyCard = ({
	goal,
	emergency,
	left,
	today,
	onStart,
	onDeposit,
}: {
	goal: Goal | null
	emergency: Emergency
	/** What this month is expected to end with. */
	left: number
	today: Day
	onStart: () => void
	onDeposit: (goal: Goal, amount?: number) => void
}) => {
	const { act, busy } = useAct()
	const [open, setOpen] = useState(false)
	const { monthlySpend, months } = emergency
	const target = fundTarget(monthlySpend, months)
	const covered = goal && monthlySpend > 0 ? goal.saved / monthlySpend : 0
	const shown = covered.toLocaleString('en-US', { maximumFractionDigits: 1 })
	const rest = goal?.plan.rest ?? 0
	// A third of what the month leaves, in round fifties: enough to matter and not all of it.
	const offer = goal ? Math.min(rest, Math.floor(left / 3 / 5000) * 5000) : 0
	const drift = goal?.mine && target > 0 && Math.abs(goal.target - target) > target * 0.05
	const pick = (next: number) =>
		act(
			async api => {
				const saved = await api.me.patch({ emergencyMonths: next })
				if (saved.error || !goal?.mine || monthlySpend <= 0) return saved
				return api.goals({ id: goal.id }).patch({ target: fundTarget(monthlySpend, next) })
			},
			{ done: 'היעד של הקרן עודכן' },
		)
	return (
		<Card label="קרן חירום" className="flex flex-col gap-4 sm:!p-6">
			<div className="flex items-center gap-3.5">
				<Disc name="umb" size={58} />
				<div className="min-w-0 flex-1">
					<h2 className="truncate text-lg font-bold">
						{goal ? (
							<Link href={`/goals/${goal.id}`} className="hover:underline">
								{goal.name}
							</Link>
						) : (
							'קרן חירום'
						)}
					</h2>
					<p className="text-[15px] text-mute">
						{goal ? (
							<>
								<Money value={goal.saved} /> מתוך <Money value={goal.target} />
							</>
						) : (
							'כסף בצד למקרה שההכנסה נעצרת'
						)}
					</p>
				</div>
				{goal && monthlySpend > 0 ? (
					<p className="amount shrink-0 text-center leading-none">
						<span className="num block text-[30px] font-extrabold">{shown}</span>
						<span className="text-[13px] text-mute">חודשי מחיה</span>
					</p>
				) : null}
			</div>
			{monthlySpend > 0 ? (
				<div
					role="img"
					aria-label={goal ? 'כמה מחודשי המחיה שנקבעו כבר מכוסים' : 'הקרן עוד ריקה'}
					className="flex gap-1"
				>
					{Array.from({ length: months }, (_, i) => (
						<span
							key={i}
							className="h-4 flex-1 overflow-hidden rounded-[5px] bg-track first:rounded-r-lg last:rounded-l-lg"
						>
							<span
								className="block h-full"
								style={{ width: `${Math.min(1, Math.max(0, covered - i)) * 100}%`, background: FILL }}
							/>
						</span>
					))}
				</div>
			) : null}
			{goal ? (
				<p className="text-[15.5px]">
					{rest === 0 ? (
						'הקרן מלאה. אם משתמשים בה, אפשר להוציא ממנה ולמלא שוב.'
					) : (
						<StatusLine goal={goal} today={today} />
					)}
				</p>
			) : (
				<p className="text-[15.5px]">
					{monthlySpend > 0 ? (
						<>
							כדי לכסות {months === 1 ? 'חודש אחד' : `${months} חודשים`} צריך בערך{' '}
							<Money value={target} className="font-bold" />.
						</>
					) : (
						'אחרי שתהיה כאן הוצאה של חודש, נדע כמה צריך כדי לכסות אותו.'
					)}
				</p>
			)}
			{goal && rest > 0 && offer > 0 ? (
				<div className="flex flex-wrap items-center gap-3 rounded-[20px] bg-act-soft p-3.5">
					<p className="min-w-44 flex-1 text-[15px]">
						בסוף החודש יישארו בערך <Money value={left} />. לשים מזה <Money value={offer} className="font-bold" /> בקרן?
					</p>
					<Button size="sm" variant="primary" className="min-h-11" onClick={() => onDeposit(goal, offer)}>
						להוסיף
					</Button>
				</div>
			) : null}
			{goal ? (
				offer > 0 && rest > 0 ? null : (
					<Button onClick={() => onDeposit(goal)}>{rest > 0 ? 'להוסיף כסף' : 'להוסיף או להוציא'}</Button>
				)
			) : (
				<Button variant="primary" onClick={onStart}>
					להתחיל קרן חירום
				</Button>
			)}
			{monthlySpend > 0 ? (
				<div className="border-t border-line pt-1">
					<button
						type="button"
						aria-expanded={open}
						onClick={() => setOpen(now => !now)}
						className="min-h-11 font-semibold text-act hover:underline"
					>
						איך זה מחושב
					</button>
					<div className={cx('flex-col gap-3 pb-1 text-[15px]', open ? 'flex' : 'hidden')}>
						<dl className="flex flex-col gap-1.5">
							<div className="flex justify-between gap-3">
								<dt className="text-mute">הוצאה בחודש, ממוצע של 3 חודשים</dt>
								<dd className="font-bold">
									<Money value={monthlySpend} />
								</dd>
							</div>
							<div className="flex justify-between gap-3">
								<dt className="text-mute">כפול חודשים לכסות</dt>
								<dd className="num font-bold">{months}</dd>
							</div>
							<div className="flex justify-between gap-3 border-t border-line pt-1.5">
								<dt>צריך בקרן, בעיגול למעלה</dt>
								<dd className="font-bold">
									<Money value={target} />
								</dd>
							</div>
						</dl>
						{goal && !goal.mine ? null : (
							<>
								<p className="font-semibold">כמה חודשים לכסות</p>
								<MonthsPicker value={months} onChange={pick} disabled={busy} />
							</>
						)}
						<p className="text-mute">
							עם משכורת קבועה מקובל לכסות 3 חודשים. כשההכנסה משתנה, או כשיש מפרנס אחד, עדיף 6.
						</p>
						{drift ? (
							<div className="flex flex-wrap items-center gap-2 rounded-[18px] bg-warn-soft p-3">
								<p className="min-w-44 flex-1">
									היעד שנקבע הוא <Money value={goal.target} />, ולפי ההוצאות של היום צריך <Money value={target} />.
								</p>
								<Button size="sm" busy={busy} className="min-h-11 bg-white" onClick={() => pick(months)}>
									לעדכן
								</Button>
							</div>
						) : null}
						<TextLink href="/trends" className="self-start">
							לראות את ההוצאות לפי חודש
						</TextLink>
					</div>
				</div>
			) : null}
		</Card>
	)
}
