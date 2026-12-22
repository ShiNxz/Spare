import type { Metadata } from 'next'
import { ManagerChat } from '@/components/manager/chat'
import { Consent, NotSetUp } from '@/components/manager/consent'
import { must, requireMe, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'מנהל הכספים' }

const Page = async () => {
	const me = await requireMe('/manager')
	if (!me.ai) return <NotSetUp />
	if (!me.settings.aiEnabled) return <Consent />
	const api = await serverApi()
	const [talk, alerts] = await Promise.all([
		api.ai.get().then(res => must(res, '/manager')),
		api.alerts.get().then(res => must(res, '/manager')),
	])
	return (
		<ManagerChat
			initial={talk}
			name={me.name}
			findings={alerts
				.filter(alert => alert.kind === 'ai')
				.slice(0, 8)
				.map(({ id, title, body, read, at }) => ({ id, title, body, read, at }))}
		/>
	)
}
export default Page
