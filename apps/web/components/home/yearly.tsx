'use client'
import { sumOf } from 'core'
import Link from 'next/link'
import { Disc } from '@/components/art'
import { Card, CardHead, Money, Switch } from '@/components/ui'
import { useAct } from '@/lib/client'
import { relativeDay } from '@/lib/format'
import { artOf } from './text'
import type { Overview } from './types'

type Item = Overview['aside'][number] & { category: string }

/** Yearly payments, and what makes each one painless when it comes. */
export const Yearly = ({ items }: { items: Item[] }) => {
	if (!items.length) return null
	const saved = sumOf(items.filter(i => i.on).map(i => i.perMonth))
	return (
		<Card>
			<CardHead title="תשלומים שנתיים בדרך">
				{saved > 0 ? (
					<span className="text-[15px] text-mute">
						בצד <Money value={saved} /> בחודש
					</span>
				) : null}
			</CardHead>
			<ul className="divide-y divide-line">
				{items.map(item => (
					<YearlyRow key={item.id} item={item} />
				))}
			</ul>
		</Card>
	)
}

const YearlyRow = ({ item }: { item: Item }) => {
	const { act, busy } = useAct()
	return (
		<li className="py-2.5 first:pt-0 last:pb-0">
			<div className="flex items-center gap-3">
				<Disc name={artOf(item.category)} size={40} />
				<Link href={`/recurring/${item.id}`} className="min-w-0 flex-1 rounded-lg hover:underline">
					<span className="block truncate font-semibold">
						<bdi>{item.name}</bdi>
					</span>
					<span className="block text-[13.5px] text-mute">{relativeDay(item.nextOn)}</span>
				</Link>
				<Money value={-item.amount} className="text-[17px] font-bold" />
			</div>
			<Switch
				checked={item.on}
				disabled={busy}
				label="לשמור לזה מראש"
				hint={
					<>
						<Money value={item.perMonth} /> בחודש, יורד מהסכום הפנוי
					</>
				}
				onChange={setAside =>
					act(api => api.recurring({ id: item.id }).patch({ setAside }), {
						done: setAside ? 'הסכום נשמר מראש כל חודש' : 'הסכום חזר להיות פנוי',
					})
				}
			/>
		</li>
	)
}
