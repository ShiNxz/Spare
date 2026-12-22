import type { Metadata } from 'next'
import { Download } from 'lucide-react'
import { redirect } from 'next/navigation'
import { asMonth, filterUrl, lastMonths, readFilter, toQuery } from '@/components/transactions/filter'
import { TransactionsView } from '@/components/transactions/list'
import { Money, PageHead } from '@/components/ui'
import { monthName } from '@/lib/format'
import { must, one, type Search, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'תנועות' }

const Page = async ({ searchParams }: { searchParams: Promise<Search> }) => {
	const search = await searchParams
	// Alerts and notifications from before each transaction had its own page.
	const old = one(search.tx)
	if (old) redirect(`/transactions/${encodeURIComponent(old)}`)
	const asked = readFilter(name => one(search[name]))
	const path = filterUrl(asked)
	const api = await serverApi()
	const list = (startDay: number) => api.transactions.get({ query: toQuery(asked, startDay) })
	// Only a month needs to know the day the person's budget month starts on.
	const early = asked.month ? null : list(1)
	const [overviewRes, accountsRes] = await Promise.all([api.overview.get(), api.accounts.get()])
	const overview = must(overviewRes, path)
	const filter = asMonth(asked, overview.startDay)
	const accounts = must(accountsRes, path)
	const { sums, rows, days, more } = must(await (early ?? list(overview.startDay)), path)
	const month = monthName(overview.cycle.start)
	return (
		<>
			<PageHead
				title="תנועות"
				sub={
					<>
						<Money value={-overview.spent} /> יצאו ב{month}
					</>
				}
			>
				<a
					href="/api/me/export.csv"
					download
					className="flex min-h-[46px] items-center gap-2 rounded-full bg-white px-3.5 font-semibold text-act hover:bg-act-soft"
				>
					<Download size={20} aria-hidden="true" />
					<span className="max-sm:sr-only">הורדה לאקסל</span>
				</a>
			</PageHead>
			<TransactionsView
				filter={filter}
				first={{ rows, days, more }}
				sums={sums}
				month={{
					title: month,
					sums: {
						count: 0,
						out: -overview.spent,
						in: overview.received,
						skipped: 0,
						unpriced: 0,
						categories: overview.byCategory,
					},
				}}
				accounts={accounts.map(({ id, name, number }) => ({ id, name, number }))}
				months={lastMonths(overview.cycle.start, 14)}
				startDay={overview.startDay}
				merchantName={filter.merchant ? (rows[0]?.name ?? null) : null}
				adding={one(search.add) === '1'}
			/>
		</>
	)
}
export default Page
