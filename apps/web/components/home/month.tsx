import { addDays, dayOfMonth, sumOf } from 'core'
import { Money, StackBar, TextLink } from '@/components/ui'
import { dayMonth } from '@/lib/format'
import { cx, daysLeft, Swatch } from './text'
import type { Month, Overview } from './types'

/** The one number, what is free until then, and where the month's money goes. */
export const MonthCard = ({ o, month }: { o: Overview; month: Month | undefined }) => {
	const calendar = dayOfMonth(addDays(o.cycle.end, 1)) === 1
	const until = calendar ? 'בסוף החודש' : `עד ${dayMonth(o.cycle.end)}`
	const coming = -sumOf(o.expectedBills.map(b => b.amount))
	const paid = Math.max(0, month?.fixed ?? 0)
	const daily = Math.max(0, -o.spent - paid)
	const income = o.received + sumOf(o.expectedIncome.map(i => i.amount))
	const noIncome = income <= 0
	const short = o.left < 0
	const value = noIncome ? -o.spent : Math.abs(o.left)
	const long = Math.abs(value) >= 1_000_000_00
	const parts = [
		{ name: 'קבועים', value: paid + coming, color: 'var(--color-act)' },
		{ name: 'יצא ביום יום', value: daily, color: 'var(--color-act-mid)' },
		{ name: 'עוד צפוי', value: -o.everyday, color: 'var(--color-act-pale)' },
		{ name: 'בצד ליעדים', value: o.promised, color: 'var(--color-warn-fill)' },
		...(short || noIncome ? [] : [{ name: 'יישאר', value: o.left, color: 'var(--color-good-fill)' }]),
	].filter(part => part.value > 0)
	const total = sumOf(parts.map(p => p.value)) || 1

	return (
		<section aria-label="החודש" className="lg:card lg:px-7 lg:py-6">
			<div className="lg:mb-5 lg:flex lg:flex-wrap lg:items-end lg:gap-x-12 lg:gap-y-3">
				<div className="text-center lg:text-start">
					<h2 className="text-mute">
						{noIncome ? 'יצאו החודש' : short ? `${until} יחסרו בערך` : `${until} יישארו לך בערך`}
					</h2>
					<p
						className={cx(
							'font-extrabold leading-[1.12] tracking-[-.02em]',
							long ? 'text-[44px] lg:text-[60px]' : 'text-[62px] lg:text-[76px]',
							noIncome ? 'text-ink' : short ? 'text-bad' : 'text-act',
						)}
					>
						<Money value={value} />
					</p>
				</div>
				<div className="mt-1 mb-4 text-center leading-normal lg:mt-0 lg:mb-3 lg:max-w-md lg:text-start lg:text-[17px]">
					<p>
						<Free o={o} noIncome={noIncome} />
					</p>
					{noIncome ? (
						<TextLink href="/settings/accounts" className="inline-block">
							לבדוק אילו חשבונות מחוברים
						</TextLink>
					) : (
						<p className="text-[15px] text-mute lg:text-base">
							נכנסו <Money value={o.received} />
							{o.expectedIncome.length ? (
								<>
									, ועוד <Money value={income - o.received} /> בדרך
								</>
							) : null}
							{o.daysLeft > 0 ? `. ${daysLeft(o.daysLeft)}` : null}
						</p>
					)}
				</div>
			</div>
			{parts.length ? (
				<div className="card p-4 lg:rounded-none lg:p-0 lg:shadow-none">
					<StackBar
						parts={parts}
						height={34}
						label={`חלוקת החודש: ${parts.map(p => `${p.name} ${Math.round((p.value / total) * 100)} אחוז`).join(', ')}`}
					/>
					<dl
						className={cx(
							'mt-3 grid grid-cols-1 gap-x-9 gap-y-2 text-[15px] lg:grid-cols-[repeat(auto-fit,minmax(140px,1fr))]',
							parts.every(p => p.value < 100_000_00) && 'min-[360px]:grid-cols-2',
						)}
					>
						{parts.map(part => (
							<div key={part.name} className="flex items-baseline gap-2">
								<Swatch color={part.color} />
								<dt className="min-w-0 flex-1 leading-tight">{part.name}</dt>
								<dd className="font-bold">
									<Money value={part.value} />
								</dd>
							</div>
						))}
					</dl>
					{short && !noIncome ? (
						<p className="mt-3 border-t border-line pt-3 text-[15px] text-bad">
							יוצא יותר ממה שנכנס: <Money value={-o.left} className="font-bold" /> מעבר להכנסות החודש.
						</p>
					) : null}
				</div>
			) : null}
		</section>
	)
}

const Free = ({ o, noIncome }: { o: Overview; noIncome: boolean }) => {
	if (noIncome) return 'לא נמצאה הכנסה החודש, ולכן אי אפשר לחשב כמה יישאר.'
	if (o.free <= 0)
		return (
			<>
				הכסף של החודש כבר תפוס. חסרים <Money value={-o.free} className="font-semibold" /> לתשלומים שכבר ידועים.
			</>
		)
	const free = <Money value={o.free} className="font-semibold" />
	if (o.daysLeft === 0) return <>היום האחרון של החודש, ופנויים {free}</>
	if (o.left < 0) return <>כרגע פנויים {free}, אבל בקצב הרגיל שלך זה לא יספיק</>
	return (
		<>
			כרגע פנויים {free}, עד <Money value={o.perDay} className="font-semibold" /> ביום
		</>
	)
}
