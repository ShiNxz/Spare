import type { Metadata } from 'next'
import { Balance } from '@/components/house/balance'
import { Bills } from '@/components/house/bills'
import { HouseHead } from '@/components/house/manage'
import { NoHouse } from '@/components/house/no-house'
import { Comments, Privacy } from '@/components/house/privacy'
import { Rules } from '@/components/house/rules'
import { HouseSettled } from '@/components/house/settled'
import { Spending } from '@/components/house/spending'
import { Split } from '@/components/house/split'
import { cycleName } from '@/components/house/types'
import { must, one, type Search, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'הבית' }

const Page = async ({ searchParams }: { searchParams: Promise<Search> }) => {
	const search = await searchParams
	const on = one(search.on)
	const api = await serverApi()
	const [houseRes, recurringRes, accountsRes] = await Promise.all([
		api.household.get({ query: on ? { on } : {} }),
		api.recurring.get(),
		api.accounts.get(),
	])
	const page = must(houseRes, '/house')
	const house = page.household
	if (!house) return <NoHouse />
	const recurring = must(recurringRes, '/house')
	const accounts = must(accountsRes, '/house')
	const people = house.members.map((m, index) => ({ id: m.id, name: m.name, me: m.me, index }))
	// The split form starts over from what is saved: a new key after each save, not after each refresh.
	const saved = `${house.splitMode}:${house.members.map(m => `${m.id}${m.weight}${m.incomeOk}`).join()}`
	return (
		<div className="flex flex-col gap-4">
			<HouseHead house={house} />
			<div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
				<div className="flex min-w-0 flex-col gap-4">
					<div>
						<Balance house={house} people={people} />
						<Split key={saved} house={house} people={people} month={cycleName(page.cycle)} />
					</div>
					<Spending page={page} house={house} by={one(search.by) === 'date' ? 'date' : 'category'} />
				</div>
				<div className="flex min-w-0 flex-col gap-4">
					<Bills house={house} mine={recurring.items} />
					<HouseSettled house={house} people={people} />
					<Comments house={house} />
					<Rules house={house} accounts={accounts} />
					<Privacy house={house} accounts={accounts} />
				</div>
			</div>
		</div>
	)
}
export default Page
