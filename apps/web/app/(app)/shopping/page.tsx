import type { Metadata } from 'next'
import { Shopping } from '@/components/shopping/shopping'
import { must, one, type Search, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'רשימת קניות' }

const ShoppingPage = async ({ searchParams }: { searchParams: Promise<Search> }) => {
	const [search, api] = await Promise.all([searchParams, serverApi()])
	const list = must(await api.shopping.list.get(), '/shopping')
	return <Shopping initial={list} view={one(search.view) === 'compare' ? 'compare' : 'list'} />
}
export default ShoppingPage
