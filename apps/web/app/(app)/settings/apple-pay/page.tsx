import { addDays, today } from 'core'
import type { Metadata } from 'next'
import { ApplePaySettings } from '@/components/settings/apple-pay'
import { must, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'Apple Pay מהאייפון' }

const PATH = '/settings/apple-pay'
const Page = async () => {
	const api = await serverApi()
	const [apps, recent] = await Promise.all([
		api.me.apps.get().then(res => must(res, PATH)),
		api.transactions.get({ query: { from: addDays(today(), -31), show: 'expense' } }).then(res => must(res, PATH)),
	])
	return (
		<ApplePaySettings
			address={`${new URL(apps.address).origin}/api/intake/apple-pay`}
			notes={recent.rows
				.filter(row => row.source === 'apple_pay')
				.slice(0, 5)
				.map(({ id, on, name, amount, original }) => ({ id, on, name, amount, original }))}
		/>
	)
}
export default Page
