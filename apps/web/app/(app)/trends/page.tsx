import { daysBetween, today as todayIs } from 'core'
import type { Metadata } from 'next'
import { known, keyOf, type Month } from '@/components/trends/model'
import { MonthsView } from '@/components/trends/months-view'
import { LinkTabs } from '@/components/trends/parts'
import { YearView } from '@/components/trends/year-view'
import { ButtonLink, Card, Empty, PageHead } from '@/components/ui'
import { must, one, type Search, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'מגמות' }

const RANGES = ['3', '6', '12']
/** Early in a month there is nothing to say about it yet, so the last whole month opens instead. */
const ENOUGH_DAYS = 10

const TrendsPage = async ({ searchParams }: { searchParams: Promise<Search> }) => {
	const search = await searchParams
	const api = await serverApi()
	const all = known(must(await api.trends.get({ query: { months: 13 } }), '/trends'))
	const today = todayIs()
	const yearly = one(search.view) === 'year'
	const asked = one(search.months) ?? ''
	const range = RANGES.includes(asked) ? asked : '6'
	const months = all.slice(-Number(range))
	const last = months.at(-1)
	if (!last)
		return (
			<div className="flex flex-col gap-4">
				<PageHead title="מגמות" />
				<Card>
					<Empty
						art="spark"
						title="עוד אין מה להשוות"
						action={
							<ButtonLink href="/settings" variant="primary">
								לחיבור חשבון
							</ButtonLink>
						}
					>
						אחרי חיבור של בנק או כרטיס יופיעו כאן החודשים זה ליד זה: מה נכנס, מה יצא ומה השתנה.
					</Empty>
				</Card>
			</div>
		)

	const href = (next: { months?: string; month?: Month }) => {
		const params = new URLSearchParams({ months: next.months ?? range })
		const month = next.month ? keyOf(next.month) : one(search.month)
		if (month) params.set('month', month)
		return `/trends?${params}`
	}
	const early = last.cycle.end >= today && daysBetween(last.cycle.start, today) < ENOUGH_DAYS
	const picked = months.find(m => keyOf(m) === one(search.month)) ?? (early ? (months.at(-2) ?? last) : last)
	// In a year's first month there is no story yet: the year that just ended is told.
	const thisYear = last.cycle.start.slice(0, 4)
	const year = last.cycle.start.slice(5, 7) === '01' && all.length > 1 ? String(Number(thisYear) - 1) : thisYear

	return (
		<div className="flex flex-col gap-4 lg:gap-6">
			<PageHead title={yearly ? `הסיפור של ${year}` : 'מגמות'} />
			<div className="flex flex-wrap items-center gap-3">
				<LinkTabs
					label="תצוגה"
					value={yearly ? 'year' : 'months'}
					className="max-sm:w-full sm:w-64"
					options={[
						{ value: 'months', label: 'חודשים', href: href({}) },
						{ value: 'year', label: 'סיכום שנה', href: '/trends?view=year' },
					]}
				/>
				{yearly ? null : (
					<LinkTabs
						label="טווח"
						value={range}
						className="max-sm:w-full sm:w-80"
						options={RANGES.map(value => ({ value, label: `${value} חודשים`, href: href({ months: value }) }))}
					/>
				)}
			</div>
			{yearly ? (
				<YearView year={year} months={all.filter(m => m.cycle.start.startsWith(year))} today={today} />
			) : (
				<MonthsView all={all} months={months} picked={picked} today={today} hrefOf={month => href({ month })} />
			)}
		</div>
	)
}
export default TrendsPage
