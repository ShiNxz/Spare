import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { ItemPage } from '@/components/recurring/item-page'
import { must, requireMe, serverApi } from '@/lib/server'

type Props = { params: Promise<{ id: string }> }

const load = cache(async (id: string) => {
	const api = await serverApi()
	const data = must(await api.recurring.get(), `/recurring/${id}`)
	const item = data.items.find(one => one.id === id)
	return item ? { item, today: data.today } : null
})

export const generateMetadata = async ({ params }: Props): Promise<Metadata> => ({
	title: (await load((await params).id))?.item.name ?? 'תשלום קבוע',
})

const Page = async ({ params }: Props) => {
	const { id } = await params
	const [me, found] = await Promise.all([requireMe(`/recurring/${id}`), load(id)])
	if (!found) notFound()
	return <ItemPage item={found.item} today={found.today} household={me.household?.name ?? null} />
}
export default Page
