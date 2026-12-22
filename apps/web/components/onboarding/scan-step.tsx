'use client'

import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { plural } from '@/lib/format'
import { CATEGORY_ART, Disc } from '../art'
import { ConnectBank } from '../connect-bank'
import { Button, ButtonLink, Card, CardHead, Notice, Progress, Row, Rows } from '../ui'
import { ConnectionCard } from './connection-card'
import { Frame, stepHref } from './frame'
import { rhythmOf } from './payment'
import type { Connection, Item } from './types'
import { isActive, useConnections } from './use-connections'

const SLOW_MS = 90_000
const SHOWN = 5

export const ScanStep = ({ connections, items }: { connections: Connection[]; items: Item[] }) => {
	const { list, active, offline } = useConnections(connections)
	const [adding, setAdding] = useState(false)
	const [slow, setSlow] = useState(false)
	const waiting = list.some(c => c.status === 'queued') && !list.some(c => c.status === 'syncing')
	useEffect(() => {
		setSlow(false)
		if (!waiting) return
		const timer = setTimeout(() => setSlow(true), SLOW_MS)
		return () => clearTimeout(timer)
	}, [waiting])

	const settled = list.filter(c => !isActive(c)).length
	const ready = list.filter(c => c.lastSyncAt).length
	const stuck = list.filter(c => !isActive(c) && c.status !== 'ok').length
	const percent =
		(list.reduce((sum, c) => sum + (c.status === 'queued' ? 0.06 : isActive(c) ? 0.5 : 1), 0) / list.length) * 100
	const found = items
		.filter(i => !i.manual && i.amount < 0 && (i.status === 'confirmed' || i.status === 'suggested'))
		.sort((a, b) => a.amount - b.amount)

	return (
		<Frame
			step={3}
			back={stepHref(2)}
			title={active ? 'מחפשים מה יורד לך לבד' : stuck && !ready ? 'החיבור לא הושלם' : 'סיימנו לקרוא'}
			sub={
				active
					? 'אפשר לסגור ולחזור אחר כך, הקריאה ממשיכה לבד'
					: stuck
						? 'יש חיבור שצריך טיפול. אפשר לתקן עכשיו, או אחר כך בהגדרות'
						: 'עברנו על השנה האחרונה'
			}
			aside={
				found.length ? (
					<Card>
						<CardHead title={active ? 'כבר מצאנו' : 'חלק ממה שמצאנו'}>
							<span className="text-[15px] text-mute">{plural(found.length, 'תשלום אחד', 'תשלומים')}</span>
						</CardHead>
						<Rows>
							{found.slice(0, SHOWN).map(item => (
								<Row
									key={item.id}
									start={<Disc name={CATEGORY_ART[item.category]} />}
									title={item.name}
									sub={rhythmOf(item)}
									end={
										<span className="text-sm font-semibold text-good">
											{item.seen > 1
												? `ירד ${item.seen} פעמים`
												: item.cadence === 'yearly'
													? 'כנראה שנתי'
													: 'ירד פעם אחת'}
										</span>
									}
								/>
							))}
						</Rows>
					</Card>
				) : (
					<Card>
						<h2 className="font-bold">מה אנחנו מחפשים</h2>
						<ul className="mt-2 flex flex-col">
							{(
								[
									['home', 'מה חוזר כל חודש', 'שכירות, חשבונות, מנויים'],
									['umb', 'מה מגיע פעם בשנה', 'ביטוחים, רישוי, חידושים'],
									['case', 'מה נכנס', 'משכורת, הכנסה כעצמאי, קצבאות'],
								] as const
							).map(([art, title, sub]) => (
								<li key={title}>
									<Row start={<Disc name={art} />} title={title} sub={sub} />
								</li>
							))}
						</ul>
					</Card>
				)
			}
			footer={
				ready ? (
					<ButtonLink href={stepHref(4)} variant={active ? 'outline' : 'primary'} size="lg" wide>
						{active ? 'לראות מה נמצא עד עכשיו' : 'לראות מה נמצא'}
					</ButtonLink>
				) : (
					<ButtonLink href={stepHref(4)} variant="quiet" wide>
						להמשיך בלי לחכות
					</ButtonLink>
				)
			}
		>
			<div className="flex flex-col gap-2">
				<Progress percent={percent} label="התקדמות הקריאה" />
				<p aria-live="polite" className="text-[15px] text-mute">
					{list.length === 1
						? active
							? 'קוראים חיבור אחד'
							: 'החיבור נבדק'
						: `${settled} מתוך ${list.length} חיבורים נבדקו`}
				</p>
			</div>
			{offline ? <Notice tone="warn">אין חיבור לשרת כרגע. ממשיכים לנסות.</Notice> : null}
			{slow ? (
				<Notice tone="info" art="cup">
					זה לוקח יותר מהרגיל. אין צורך להישאר כאן, אפשר להמשיך ולחזור.
				</Notice>
			) : null}
			<ul className="flex flex-col gap-3">
				{list.map(c => (
					<ConnectionCard key={c.id} connection={c} />
				))}
			</ul>
			<Button variant="quiet" onClick={() => setAdding(true)}>
				<Plus size={20} aria-hidden="true" />
				עוד בנק או כרטיס
			</Button>
			<ConnectBank open={adding} onClose={() => setAdding(false)} />
		</Frame>
	)
}
