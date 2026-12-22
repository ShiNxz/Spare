import type { ReactNode } from 'react'
import { SettingsSide } from '@/components/settings/nav'
import { settingsGroups } from './groups'

const Layout = async ({ children }: { children: ReactNode }) => (
	<div className="lg:grid lg:grid-cols-[288px_minmax(0,1fr)] lg:items-start lg:gap-6">
		<SettingsSide groups={await settingsGroups()} />
		<div className="flex min-w-0 max-w-[760px] flex-col gap-4">{children}</div>
	</div>
)
export default Layout
