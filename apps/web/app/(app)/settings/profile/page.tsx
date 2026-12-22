import type { Metadata } from 'next'
import { ProfileSettings } from '@/components/settings/profile'
import { must, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'פרופיל והחודש שלי' }

const Page = async () => {
	const overview = must(await (await serverApi()).overview.get(), '/settings/profile')
	return <ProfileSettings startDay={overview.startDay} cycle={overview.cycle} />
}
export default Page
