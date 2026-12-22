import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { must, one, type Search, serverApi } from '@/lib/server'
import { AlertsView } from '../alerts-view'

export const metadata: Metadata = { title: 'התראה' }

const Page = async ({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) => {
	const [{ id }, { show }, api] = await Promise.all([params, searchParams, serverApi()])
	const alerts = must(await api.alerts.get(), `/alerts/${id}`)
	const open = alerts.find(a => a.id === id)
	if (!open) notFound()
	return <AlertsView alerts={alerts} show={one(show)} open={open} />
}
export default Page
