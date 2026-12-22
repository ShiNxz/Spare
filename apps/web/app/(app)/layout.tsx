import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { Locked } from '@/components/locked'
import { MeProvider } from '@/components/me'
import { Shell } from '@/components/shell'
import { requireMe } from '@/lib/server'

const Layout = async ({ children }: { children: ReactNode }) => {
	const me = await requireMe((await headers()).get('x-page') ?? '/')
	if (!me.onboarded && !me.demo) redirect('/onboarding')
	return (
		<MeProvider me={me}>
			<Locked>
				<Shell>{children}</Shell>
			</Locked>
		</MeProvider>
	)
}
export default Layout
