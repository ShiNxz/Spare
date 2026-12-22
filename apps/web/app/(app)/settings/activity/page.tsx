import type { Metadata } from 'next'
import { ActivityLog } from '@/components/settings/activity'
import { type ActorKind, logLine } from '@/components/settings/text'
import { must, one, type Search, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'יומן פעילות' }

const KINDS: ActorKind[] = ['me', 'person', 'app', 'manager', 'sync']
const Page = async ({ searchParams }: { searchParams: Promise<Search> }) => {
	const who = one((await searchParams).who)
	const log = must(await (await serverApi()).me.log.get(), '/settings/activity')
	return <ActivityLog key={who} lines={log.map(logLine)} who={KINDS.find(kind => kind === who) ?? null} />
}
export default Page
