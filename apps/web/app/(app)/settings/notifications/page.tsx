import type { Metadata } from 'next'
import { NotificationSettings } from '@/components/settings/notifications'
import { must, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'הגדרות התראות' }

const Page = async () => (
	<NotificationSettings devices={must(await (await serverApi()).me.devices.get(), '/settings/notifications')} />
)
export default Page
