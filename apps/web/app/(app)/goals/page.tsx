import type { Metadata } from 'next'
import { GoalsView } from '@/components/goals/goals-view'
import { must, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'יעדים' }

const Page = async () => {
	const api = await serverApi()
	const [data, overview] = await Promise.all([
		api.goals.get().then(res => must(res, '/goals')),
		api.overview.get().then(res => must(res, '/goals')),
	])
	return <GoalsView data={data} left={overview.left} today={overview.today} />
}
export default Page
