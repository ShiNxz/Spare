import type { Metadata } from 'next'
import { must, one, type Search, serverApi } from '@/lib/server'
import { AlertsView } from './alerts-view'

export const metadata: Metadata = { title: 'התראות' }

const Page = async ({ searchParams }: { searchParams: Promise<Search> }) => {
	const [{ show }, api] = await Promise.all([searchParams, serverApi()])
	return <AlertsView alerts={must(await api.alerts.get(), '/alerts')} show={one(show)} />
}
export default Page
