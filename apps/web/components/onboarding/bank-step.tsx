'use client'

import { ChevronLeft, Plus } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type ReactNode, useState } from 'react'
import { useAct } from '@/lib/client'
import { type ArtName, Disc } from '../art'
import { ConnectBank } from '../connect-bank'
import { useMe } from '../me'
import { Button, ButtonLink, Card, Notice } from '../ui'
import { ConnectionCard } from './connection-card'
import { Frame, stepHref } from './frame'
import type { Connection } from './types'
import { useConnections } from './use-connections'

const FACTS: [ArtName, string, string][] = [
	['bank', 'רק קריאה', 'האפליקציה רואה תנועות ויתרות. היא לא יכולה להעביר כסף.'],
	['laptop', 'נשאר בשרת הזה', 'פרטי הכניסה נשמרים מוצפנים ולא מוצגים לאף אחד, גם לא לך.'],
	['card', 'כדאי לחבר גם את הכרטיסים', 'בבנק רואים רק חיוב אחד גדול. הפירוט, והמנויים, נמצאים בכרטיס.'],
]

const Choice = ({
	start,
	title,
	sub,
	onClick,
	disabled,
}: {
	start: ReactNode
	title: string
	sub: string
	onClick: () => void
	disabled?: boolean
}) => (
	<button
		type="button"
		onClick={onClick}
		disabled={disabled}
		className="card flex min-h-[82px] w-full items-center gap-3.5 px-4 py-3.5 text-start transition-colors hover:bg-act-soft disabled:opacity-60"
	>
		{start}
		<span className="min-w-0 flex-1">
			<span className="block text-lg leading-tight font-bold">{title}</span>
			<span className="mt-0.5 block text-[15px] leading-snug text-mute">{sub}</span>
		</span>
		<ChevronLeft size={20} aria-hidden="true" className="shrink-0 text-mute" />
	</button>
)

export const BankStep = ({ connections }: { connections: Connection[] }) => {
	const { me } = useMe()
	const router = useRouter()
	const { act, busy } = useAct()
	const { list } = useConnections(connections)
	const [adding, setAdding] = useState(false)

	return (
		<Frame
			step={2}
			back={stepHref(1)}
			title="מאיפה יורד לך הכסף?"
			sub="כדאי לחבר את הבנק וגם את כל הכרטיסים, כדי שלא נפספס תשלום קבוע"
			aside={
				<Card>
					<ul className="flex flex-col gap-4">
						{FACTS.map(([art, title, text]) => (
							<li key={title} className="flex gap-3">
								<Disc name={art} size={40} />
								<div className="text-[15px] leading-snug">
									<p className="font-bold">{title}</p>
									<p className="text-mute">{text}</p>
								</div>
							</li>
						))}
					</ul>
				</Card>
			}
			footer={
				list.length ? (
					<ButtonLink href={stepHref(3)} variant="primary" size="lg" wide>
						למצוא את התשלומים הקבועים
					</ButtonLink>
				) : null
			}
		>
			{me.demo ? (
				<Notice tone="warn" art="warn" title="יש כאן נתוני הדגמה">
					<p>כדי לחבר בנק אמיתי צריך קודם למחוק אותם, שלא יתערבבו.</p>
					<Button
						size="sm"
						variant="primary"
						busy={busy}
						className="mt-3"
						onClick={() => act(api => api.me.demo.delete(), { done: 'נתוני ההדגמה נמחקו' })}
					>
						למחוק את נתוני ההדגמה
					</Button>
				</Notice>
			) : null}
			{list.length ? (
				<ul className="flex flex-col gap-3">
					{list.map(c => (
						<ConnectionCard key={c.id} connection={c} />
					))}
				</ul>
			) : null}
			{me.demo ? (
				<ButtonLink href={stepHref(4)} variant="soft" size="lg">
					להמשיך עם נתוני ההדגמה
				</ButtonLink>
			) : (
				<>
					<Choice
						start={
							<span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-act text-white">
								<Plus size={26} strokeWidth={2.6} aria-hidden="true" />
							</span>
						}
						title={list.length ? 'עוד בנק או כרטיס' : 'לחבר בנק או כרטיס'}
						sub="עם פרטי הכניסה הרגילים לאתר שלהם"
						onClick={() => setAdding(true)}
					/>
					{list.length ? null : (
						<>
							<p className="mt-2 font-semibold text-mute">לא עכשיו?</p>
							<Choice
								start={<Disc name="spark" size={48} />}
								title="להסתכל עם נתונים לדוגמה"
								sub="שנה שלמה של נתונים בדויים. מוחקים אותם בלחיצה"
								disabled={busy}
								onClick={async () => {
									if (!(await act(api => api.me.demo.post(), { refresh: false }))) return
									router.replace('/')
									router.refresh()
								}}
							/>
							<Choice
								start={<Disc name="doc" size={48} />}
								title="להמשיך בלי בנק"
								sub="מוסיפים ידנית הכנסות ותשלומים. אפשר לחבר בנק אחר כך"
								disabled={busy}
								onClick={() => router.push(stepHref(4))}
							/>
						</>
					)}
				</>
			)}
			<ConnectBank open={adding} onClose={() => setAdding(false)} />
		</Frame>
	)
}
