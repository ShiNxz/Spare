import { today } from 'core'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { GoalDetail } from '@/components/goals/goal-detail'
import { must, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'יעד' }

const Page = async ({ params }: { params: Promise<{ id: string }> }) => {
	const { id } = await params
	const path = `/goals/${id}`
	const api = await serverApi()
	const [data, deposits] = await Promise.all([
		api.goals.get().then(res => must(res, path)),
		api
			.goals({ id })
			.deposits.get()
			.then(res => must(res, path)),
	])
	const goal = data.goals.find(item => item.id === id)
	if (!goal) notFound()
	return <GoalDetail goal={goal} deposits={deposits} emergency={data.emergency} today={today()} />
}
export default Page
