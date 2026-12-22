import type { Metadata } from 'next'
import { AccountsSettings } from '@/components/settings/accounts'
import { must, one, type Search, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'בנקים, כרטיסים ומזומן' }

const PATH = '/settings/accounts'
const Page = async ({ searchParams }: { searchParams: Promise<Search> }) => {
	const api = await serverApi()
	const [connections, accounts, search] = await Promise.all([
		api.connections.get().then(res => must(res, PATH)),
		api.accounts.get().then(res => must(res, PATH)),
		searchParams,
	])
	return <AccountsSettings connections={connections} accounts={accounts} connect={one(search.connect) === '1'} />
}
export default Page
