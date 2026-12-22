'use client'

import { useState } from 'react'
import { Avatar } from '@/components/art'
import { Button, Money } from '@/components/ui'
import { useAct } from '@/lib/client'
import { dayMonth } from '@/lib/format'
import { InviteSheet } from './manage'
import { type Payment, SettleSheet, transferLine } from './settle'
import type { House, Person } from './types'

/** The one thing people open this page for: who owes whom right now. */
export const Balance = ({ house, people }: { house: House; people: Person[] }) => {
	const { act, busy } = useAct()
	const [start, setStart] = useState<Payment | null>(null)
	const [inviting, setInviting] = useState(false)
	const me = people.find(p => p.me)
	const other = people.find(p => !p.me)
	const [first, ...more] = house.transfers
	const faces = first
		? [people.find(p => p.id === first.from), people.find(p => p.id === first.to)]
		: [me, other ?? undefined]
	const white = 'bg-white text-act hover:bg-act-soft'
	return (
		<section aria-label="מי חייב למי" className="rounded-[34px] bg-act px-4 pt-6 pb-20 text-center text-white">
			<div className="flex items-center justify-center gap-3 sm:gap-6">
				{faces[0] ? <Avatar name={faces[0].name} index={faces[0].index} size={58} /> : null}
				<div className="min-w-0">
					{first ? (
						<>
							<p className="text-[15px]">{transferLine(people, first)}</p>
							<Money value={first.amount} className="block text-[34px] font-extrabold sm:text-[40px] leading-tight" />
							<p className="text-[13.5px]">מצטבר מ-{dayMonth(house.since)}</p>
						</>
					) : other ? (
						<>
							<p className="text-2xl font-bold">אתם מאוזנים</p>
							<p className="text-[15px]">אף אחד לא חייב כלום</p>
						</>
					) : (
						<>
							<p className="text-xl font-bold">בינתיים הבית רק שלך</p>
							<p className="text-[15px]">החישוב מתחיל כשמישהו מצטרף</p>
						</>
					)}
				</div>
				{faces[1] ? <Avatar name={faces[1].name} index={faces[1].index} size={58} /> : null}
			</div>
			{more.length ? (
				<ul className="mx-auto mt-4 flex max-w-md flex-col gap-1">
					{more.map(item => (
						<li key={`${item.from}${item.to}`}>
							<button
								type="button"
								onClick={() => setStart(item)}
								className="flex min-h-11 w-full items-center justify-between gap-3 rounded-2xl px-3 text-start hover:bg-act-deep"
							>
								<span>{transferLine(people, item)}</span>
								<Money value={item.amount} className="font-bold" />
							</button>
						</li>
					))}
				</ul>
			) : null}
			<div className="mt-5 flex justify-center">
				{first ? (
					<Button className={white} onClick={() => setStart(first)}>
						סגרנו חשבון
					</Button>
				) : other && me ? (
					<Button className={white} onClick={() => setStart({ from: me.id, to: other.id, amount: 0 })}>
						לרשום העברה
					</Button>
				) : (
					<Button className={white} onClick={() => setInviting(true)}>
						להזמין לבית
					</Button>
				)}
			</div>
			<div className="text-start text-ink">
				<SettleSheet
					start={start}
					onClose={() => setStart(null)}
					people={people}
					where="הבית"
					busy={busy}
					save={async payment => {
						const saved = await act(
							api => api.household.settle.post({ fromId: payment.from, toId: payment.to, amount: payment.amount }),
							{ done: 'ההעברה נרשמה' },
						)
						if (saved) setStart(null)
					}}
				/>
				<InviteSheet open={inviting} onClose={() => setInviting(false)} house={house} />
			</div>
		</section>
	)
}
