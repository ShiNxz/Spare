'use client'

import { ChevronLeft } from 'lucide-react'
import { useState } from 'react'
import { Avatar } from '@/components/art'
import { type Payment, SettleHistory, SettleSheet, transferLine } from '@/components/house/settle'
import { Button, Card, CardHead, Money } from '@/components/ui'
import { useAct } from '@/lib/client'
import { plural } from '@/lib/format'
import type { Group } from './types'

/** My place in the group, then the fewest payments that close it for everyone. */
export const GroupBalance = ({ group }: { group: Group }) => {
	const { act, busy } = useAct()
	const [start, setStart] = useState<Payment | null>(null)
	const { members, transfers } = group
	const me = members.find(m => m.me)
	const net = me?.net ?? 0
	const other = members.find(m => !m.me)
	return (
		<>
			<section aria-label="המצב שלי" className="rounded-[34px] bg-act px-5 py-7 text-center text-white">
				<p className="text-[15px]">
					{net > 0
						? 'מגיע לך בקבוצה'
						: net < 0
							? 'נשאר לך להעביר'
							: group.expenses.length
								? 'סגור מבחינתך'
								: 'עוד אין מה לחשב'}
				</p>
				{net ? (
					<Money value={Math.abs(net)} exact className="block text-[40px] font-extrabold leading-tight" />
				) : (
					<p className="text-2xl font-bold">{group.expenses.length ? 'אין חוב לאף כיוון' : 'מתחילים מהוצאה אחת'}</p>
				)}
			</section>
			{group.expenses.length || group.settlements.length ? (
				<Card>
					<CardHead title="מי מעביר למי">
						{transfers.length ? (
							<span className="text-[15px] text-mute">
								{plural(transfers.length, 'העברה אחת', 'העברות')} והכול סגור
							</span>
						) : null}
					</CardHead>
					{transfers.length ? (
						<ul className="flex flex-col gap-2.5">
							{transfers.map(t => {
								const from = members.find(m => m.id === t.from)
								const to = members.find(m => m.id === t.to)
								const mine = from?.me || to?.me
								return (
									<li key={`${t.from}${t.to}`}>
										<button
											type="button"
											onClick={() => setStart(t)}
											className={`flex min-h-[72px] w-full items-center gap-3 rounded-[20px] px-3.5 py-2.5 text-start transition-colors hover:bg-track ${mine ? 'bg-act-soft' : 'bg-bg'}`}
										>
											<span aria-hidden="true" className="flex shrink-0">
												<Avatar name={from?.name ?? ''} size={38} />
												<span className="-ms-3">
													<Avatar name={to?.name ?? ''} size={38} />
												</span>
											</span>
											<span className="min-w-0 flex-1">
												<span className="block leading-snug">{transferLine(members, t)}</span>
												<span className="block text-[13.5px] font-semibold text-act">לסמן שעבר</span>
											</span>
											<Money value={t.amount} exact className="font-bold" />
											<ChevronLeft aria-hidden="true" size={18} className="-ms-1 text-mute" />
										</button>
									</li>
								)
							})}
						</ul>
					) : (
						<p className="text-mute">הכול סגור, אף אחד לא חייב לאף אחד.</p>
					)}
					{me && other ? (
						<Button
							variant="quiet"
							wide
							className="mt-2"
							onClick={() => setStart({ from: me.id, to: other.id, amount: 0 })}
						>
							לרשום העברה אחרת
						</Button>
					) : null}
				</Card>
			) : null}
			{group.settlements.length ? (
				<Card>
					<CardHead title="העברות שכבר נרשמו" />
					<SettleHistory
						list={group.settlements}
						people={members}
						act={act}
						busy={busy}
						remove={id => api => api.groups({ id: group.id }).settlements({ settlementId: id }).delete()}
					/>
				</Card>
			) : null}
			<SettleSheet
				start={start}
				onClose={() => setStart(null)}
				people={members}
				where={group.name}
				busy={busy}
				save={async payment => {
					const saved = await act(
						api =>
							api
								.groups({ id: group.id })
								.settle.post({ fromId: payment.from, toId: payment.to, amount: payment.amount }),
						{ done: 'ההעברה נרשמה' },
					)
					if (saved) setStart(null)
				}}
			/>
		</>
	)
}
