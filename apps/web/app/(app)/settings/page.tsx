import { BRAND_NAME } from 'core'
import type { Metadata } from 'next'
import { Avatar } from '@/components/art'
import { SettingsHub } from '@/components/settings/nav'
import { phoneText } from '@/components/settings/text'
import { SignOutButton } from '@/components/settings/parts'
import { ProfileSettings } from '@/components/settings/profile'
import { PageHead, TextLink } from '@/components/ui'
import { must, requireMe, serverApi } from '@/lib/server'
import { settingsGroups } from './groups'

export const metadata: Metadata = { title: 'הגדרות' }

/** On a phone the list of settings; on a computer the list is always at the side, so its first page opens. */
const Page = async () => {
	const me = await requireMe('/settings')
	const [groups, overview] = await Promise.all([
		settingsGroups(),
		serverApi()
			.then(api => api.overview.get())
			.then(res => must(res, '/settings')),
	])
	return (
		<>
			<div className="flex flex-col gap-4 lg:hidden">
				<PageHead title="הגדרות" />
				<div className="card flex items-center gap-3 p-4">
					<Avatar name={me.name} size={52} />
					<div className="min-w-0">
						<p className="truncate text-lg font-bold">{me.name}</p>
						{me.phone ? <p className="num text-[15px] text-mute">{phoneText(me.phone)}</p> : null}
					</div>
				</div>
				<SettingsHub groups={groups} />
				<SignOutButton wide />
				<p className="flex items-center justify-center gap-4 text-sm text-mute">
					<span>
						{BRAND_NAME} <span className="num">{me.version}</span>
					</span>
					<TextLink href="/terms">תנאים ופרטיות</TextLink>
				</p>
			</div>
			<div className="hidden flex-col gap-4 lg:flex">
				<ProfileSettings startDay={overview.startDay} cycle={overview.cycle} />
			</div>
		</>
	)
}
export default Page
