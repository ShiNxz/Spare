'use client'

import { addDays, type Cadence, CADENCES, type Day, today } from 'core'
import { useState } from 'react'
import { Avatar, CATEGORY_ART, Disc } from '@/components/art'
import { Button, Card, CardHead, Empty, Money, Row, Rows, Sheet, Switch } from '@/components/ui'
import { useAct } from '@/lib/client'
import { dayMonth, relativeDay } from '@/lib/format'
import type { Bill, House } from './types'

/** The next charge is within a year, so its year is never in doubt. */
const soon = (day: Day) => (day <= addDays(today(), 1) ? relativeDay(day) : dayMonth(day))

const PER_MONTH: Record<Cadence, number> = {
	weekly: 52 / 12,
	monthly: 1,
	bimonthly: 1 / 2,
	quarterly: 1 / 3,
	yearly: 1 / 12,
	installments: 1,
}

/** The home's automatic payments, and which of the viewer's own are part of it. */
export const Bills = ({ house, mine }: { house: House; mine: Bill[] }) => {
	const { act, busy } = useAct()
	const [choosing, setChoosing] = useState(false)
	const { bills, members } = house
	const monthly = bills.reduce((sum, bill) => sum - bill.amount * PER_MONTH[bill.cadence], 0)
	const own = mine.filter(b => b.amount < 0 && (b.status === 'confirmed' || b.status === 'suggested'))
	return (
		<Card>
			<CardHead title="הקבועים של הבית">
				{bills.length ? (
					<span className="text-end">
						<Money value={Math.round(monthly)} className="font-bold" />
						<span className="block text-[13px] text-mute">בממוצע לחודש</span>
					</span>
				) : null}
			</CardHead>
			{bills.length ? (
				<Rows>
					{bills.map(bill => {
						const i = members.findIndex(m => m.id === bill.userId)
						return (
							<Row
								key={bill.id}
								start={<Disc name={CATEGORY_ART[bill.category]} size={42} />}
								title={bill.name}
								sub={`${CADENCES[bill.cadence]}, הבא: ${soon(bill.nextOn)}`}
								end={
									<span className="flex items-center gap-2.5">
										<Avatar name={`משלם: ${members[i]?.name ?? ''}`} index={i} size={26} />
										<span className="text-end">
											<Money value={-bill.amount} className="font-bold" />
											{bill.variable ? <span className="block text-[12.5px] text-mute">בערך</span> : null}
										</span>
									</span>
								}
							/>
						)
					})}
				</Rows>
			) : (
				<p className="text-mute">עוד לא סומנו תשלומים קבועים כמשותפים, כמו שכר דירה, חשמל או אינטרנט.</p>
			)}
			<Button wide className="mt-3" onClick={() => setChoosing(true)}>
				לבחור מה משותף
			</Button>
			<Sheet open={choosing} onClose={() => setChoosing(false)} title="אילו קבועים שייכים לבית">
				{own.length ? (
					<>
						<p className="mb-2 text-[15px] text-mute">
							אלה התשלומים הקבועים שלך. סימון חל גם על החיובים שכבר היו וגם על הבאים, ורואים אותם כל מי שבבית.
						</p>
						<div className="divide-y divide-line">
							{own.map(bill => (
								<Switch
									key={bill.id}
									label={bill.name}
									hint={CADENCES[bill.cadence]}
									checked={bill.shared}
									disabled={busy}
									onChange={shared =>
										act(api => api.recurring({ id: bill.id }).patch({ shared }), {
											done: shared ? 'סומן כמשותף' : 'חזר להיות פרטי',
										})
									}
								/>
							))}
						</div>
					</>
				) : (
					<Empty art="bolt" title="עוד לא נמצאו תשלומים קבועים">
						הם יופיעו כאן לבד אחרי שיחובר חשבון בנק או כרטיס.
					</Empty>
				)}
			</Sheet>
		</Card>
	)
}
