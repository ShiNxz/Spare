import type { Metadata } from 'next'
import { HistoryView } from '@/components/budgets/history-view'
import { MonthView } from '@/components/budgets/month-view'
import { VIEWS } from '@/components/budgets/model'
import { ViewTabs } from '@/components/budgets/view-tabs'
import { WhatIf } from '@/components/budgets/what-if'
import { PageHead } from '@/components/ui'
import { dayMonth } from '@/lib/format'
import { must, one, requireMe, type Search, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'תקציב' }

const Page = async ({ searchParams }: { searchParams: Promise<Search> }) => {
	const asked = one((await searchParams).view)
	const view = VIEWS.find(item => item.value === asked)?.value ?? 'month'
	const path = view === 'month' ? '/budgets' : `/budgets?view=${view}`
	const [me, api] = await Promise.all([requireMe(path), serverApi()])
	const [budgets, overview, trends] = await Promise.all([
		api.budgets.get().then(res => must(res, path)),
		api.overview.get().then(res => must(res, path)),
		api.trends.get({ query: { months: 6 } }).then(res => must(res, path)),
	])
	// Months from before the first transaction say nothing.
	const first = trends.findIndex(month => month.spent > 0 || month.income > 0)
	const months = first < 0 ? trends.slice(-1) : trends.slice(first)
	return (
		<div className="flex flex-col gap-4 lg:gap-5">
			<PageHead title="תקציב" sub={`${dayMonth(budgets.cycle.start)} עד ${dayMonth(budgets.cycle.end)}`} />
			<ViewTabs view={view} />
			{view === 'month' ? <MonthView budgets={budgets} months={months} today={overview.today} /> : null}
			{view === 'what-if' ? <WhatIf overview={overview} floor={me.settings.floor} /> : null}
			{view === 'history' ? <HistoryView budgets={budgets} overview={overview} months={months} /> : null}
		</div>
	)
}
export default Page
