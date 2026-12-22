import { addMonths, daysBetween, isDay, today as todayIs } from 'core'
import type { Metadata } from 'next'
import { CalendarTab, MONTHS_AHEAD, MONTHS_BACK } from '@/components/recurring/calendar-tab'
import { AddItem } from '@/components/recurring/item-form'
import type { Tab } from '@/components/recurring/model'
import { MonthTab, NoItems, PartialHistory } from '@/components/recurring/month-tab'
import { Tabs } from '@/components/recurring/parts'
import { SubsTab } from '@/components/recurring/subs-tab'
import { YearTab } from '@/components/recurring/year-tab'
import { PageHead } from '@/components/ui'
import { must, one, requireMe, type Search, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'תשלומים קבועים' }

const Page = async ({ searchParams }: { searchParams: Promise<Search> }) => {
	const search = await searchParams
	const asked = one(search.tab)
	const tab: Tab = asked === 'year' || asked === 'calendar' || asked === 'subscriptions' ? asked : 'month'
	const today = todayIs()
	const wanted = one(search.month)
	const month =
		tab === 'calendar' &&
		wanted &&
		isDay(`${wanted}-01`) &&
		wanted >= addMonths(today, -MONTHS_BACK).slice(0, 7) &&
		wanted <= addMonths(today, MONTHS_AHEAD).slice(0, 7)
			? wanted
			: today.slice(0, 7)
	const path = tab === 'month' ? '/recurring' : `/recurring?tab=${tab}`
	const [me, api] = await Promise.all([requireMe(path), serverApi()])
	const [list, calendar] = await Promise.all([
		api.recurring.get(),
		tab === 'month' || tab === 'calendar' ? api.calendar.get({ query: { month } }) : null,
	])
	const data = must(list, path)
	const days = calendar ? must(calendar, path) : null
	const charges = data.items.flatMap(item => item.charges)
	const oldest = charges.reduce((a, c) => (c.on < a ? c.on : a), today)
	return (
		<div className="flex flex-col gap-4">
			<PageHead title="תשלומים קבועים" sub="זוהו לבד מהבנק ומהכרטיסים">
				<AddItem />
			</PageHead>
			<Tabs current={tab} />
			{data.items.length === 0 && data.payers.length === 0 ? (
				<NoItems connected={me.connections > 0} />
			) : (
				<>
					{charges.length && daysBetween(oldest, today) < 100 ? <PartialHistory /> : null}
					{tab === 'month' && days ? <MonthTab data={data} month={days} /> : null}
					{tab === 'year' ? <YearTab data={data} /> : null}
					{tab === 'calendar' && days ? <CalendarTab month={days} /> : null}
					{tab === 'subscriptions' ? <SubsTab data={data} /> : null}
				</>
			)}
		</div>
	)
}
export default Page
