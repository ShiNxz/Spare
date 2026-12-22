import type { Metadata } from 'next'
import { TransactionDetail } from '@/components/transactions/detail'
import { must, requireMe, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'תנועה' }

const Page = async ({ params }: { params: Promise<{ id: string }> }) => {
	const { id } = await params
	const path = `/transactions/${id}`
	const [api, me] = await Promise.all([serverApi(), requireMe(path)])
	const [tx, house] = await Promise.all([
		api.transactions({ id }).get(),
		me.household ? api.household.get() : Promise.resolve(null),
	])
	const household = house ? must(house, path).household : null
	return (
		<TransactionDetail
			key={id}
			tx={must(tx, path)}
			household={
				household
					? {
							name: household.name,
							members: household.members.map((m, index) => ({
								id: m.id,
								name: m.name,
								me: m.me,
								percent: m.percent,
								index,
							})),
						}
					: null
			}
		/>
	)
}
export default Page
