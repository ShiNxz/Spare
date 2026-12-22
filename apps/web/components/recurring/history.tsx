import type { Day } from 'core'
import { ChevronLeft } from 'lucide-react'
import Link from 'next/link'
import { Money } from '@/components/ui'
import { dayMonth, fullDay, monthName, plural } from '@/lib/format'
import type { Item } from './model'
import { More } from './more'

const BARS = 14
const short = new Intl.DateTimeFormat('he-IL', { month: 'short', timeZone: 'UTC' })
const label = (day: Day, yearly: boolean) => (yearly ? day.slice(0, 4) : short.format(new Date(`${day}T00:00:00Z`)))

/** Every charge as a bar, oldest first. After a price rise the bars change colour. */
export const HistoryBars = ({ item }: { item: Item }) => {
	const charges = item.charges.slice(-BARS)
	const first = charges[0]
	const last = charges.at(-1)
	if (!first || !last || charges.length < 2) return null
	const top = charges.reduce((a, c) => Math.max(a, Math.abs(c.amount)), 1)
	const income = item.amount > 0
	const summary = [
		`${plural(charges.length, 'חיוב אחד', income ? 'כניסות' : 'חיובים')} בין ${monthName(first.on)} ${first.on.slice(0, 4)} ל${monthName(last.on)} ${last.on.slice(0, 4)}`,
		item.variable ? 'הסכום משתנה' : item.rise ? `הסכום עלה ב${monthName(item.rise.on)}` : 'הסכום קבוע',
	].join('. ')
	return (
		<div role="img" aria-label={summary} className="flex items-end gap-1 sm:gap-1.5">
			{charges.map((charge, i) => {
				const risen = item.rise && charge.on >= item.rise.on
				return (
					<span key={charge.id} className="flex min-w-0 flex-1 flex-col items-center gap-1">
						<span className="flex h-[120px] w-full flex-col justify-end">
							<span
								className="mx-auto w-full max-w-9 rounded-[6px]"
								style={{
									height: `${Math.max(4, (Math.abs(charge.amount) / top) * 100)}%`,
									background: risen
										? 'var(--color-bad-fill)'
										: income
											? 'var(--color-good-fill)'
											: i === charges.length - 1
												? 'var(--color-act)'
												: 'var(--color-act-mid)',
								}}
							/>
						</span>
						<span className="text-[11px] whitespace-nowrap text-mute sm:text-[12.5px]">
							{charges.length <= 8 || (charges.length - 1 - i) % 2 === 0
								? label(charge.on, item.cadence === 'yearly')
								: '\u00a0'}
						</span>
					</span>
				)
			})}
		</div>
	)
}

export const HistoryList = ({ item }: { item: Item }) => (
	<More first={5}>
		{[...item.charges].reverse().map((charge, i, all) => {
			const before = all[i + 1]
			const change = before ? Math.abs(charge.amount) - Math.abs(before.amount) : 0
			return (
				<Link
					key={charge.id}
					href={`/transactions/${charge.id}`}
					className="-mx-2 flex min-h-13 items-center gap-3 rounded-2xl px-2 py-2 hover:bg-bg"
				>
					<span className="flex-1">
						{charge.on.slice(0, 4) === all[0]?.on.slice(0, 4) ? dayMonth(charge.on) : fullDay(charge.on)}
						{change && Math.abs(change) >= 50 ? (
							<span className="block text-[13.5px] text-mute">
								<Money value={Math.abs(change)} exact /> {change > 0 ? 'יותר' : 'פחות'} מהפעם הקודמת
							</span>
						) : null}
					</span>
					<Money value={Math.abs(charge.amount)} exact className="font-semibold" />
					<ChevronLeft size={18} aria-hidden="true" className="text-mute" />
				</Link>
			)
		})}
	</More>
)
