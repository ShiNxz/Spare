'use client'

import { Check, Lock } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Art, Avatar } from '@/components/art'
import { useMe } from '@/components/me'
import { Button, Card, CardHead, Field, Input, PageHead } from '@/components/ui'
import { useAct } from '@/lib/client'
import { JoinByLink } from './join'

const SEEN = [
	'הוצאות שמסמנים כמשותפות, כמו שכר דירה וסופר',
	'תשלומים קבועים שמסמנים כשל הבית',
	'חשבון שבוחרים לפתוח, כולו או רק היתרה שלו',
]
const UNSEEN = ['כל שאר ההוצאות והחשבונות', 'כמה כל אחד מרוויח', 'פרטי הכניסה לבנק, אף פעם']

const List = ({ title, items, seen }: { title: string; items: string[]; seen?: boolean }) => (
	<div className={`rounded-[22px] p-4 ${seen ? 'bg-good-soft' : 'bg-act-soft'}`}>
		<h3 className="mb-2 font-bold">{title}</h3>
		<ul className="flex flex-col gap-2 text-[15px]">
			{items.map(item => (
				<li key={item} className="flex gap-2">
					{seen ? (
						<Check aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-good" />
					) : (
						<Lock aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-act" />
					)}
					{item}
				</li>
			))}
		</ul>
	</div>
)

export const NoHouse = () => {
	const { me } = useMe()
	const { act, busy } = useAct()
	const [name, setName] = useState('הבית שלנו')
	const create = (event: FormEvent) => {
		event.preventDefault()
		if (name.trim()) void act(api => api.household.post({ name: name.trim() }), { done: 'הבית נפתח' })
	}
	return (
		<div className="flex flex-col gap-4">
			<PageHead title="הבית" sub="לנהל יחד רק את מה שמשותף" />
			<div className="grid items-start gap-4 lg:grid-cols-[1fr_400px]">
				<Card className="flex flex-col gap-5">
					<div className="flex flex-col items-center gap-3 rounded-[22px] bg-act px-5 py-7 text-center text-white">
						<div aria-hidden="true" className="flex items-center gap-3">
							<Avatar name={me.name} index={0} size={68} />
							<span className="flex size-16 items-center justify-center rounded-full bg-white">
								<Art name="home" size={40} />
							</span>
							<Avatar name="" index={1} size={68} />
						</div>
						<p className="max-w-sm text-lg font-bold leading-snug">
							מסמנים מה משותף, ורואים מי שילם, כמה החלק של כל אחד ומי צריך להעביר למי
						</p>
					</div>
					<div className="grid gap-3 sm:grid-cols-2">
						<List title="מה רואים יחד" items={SEEN} seen />
						<List title="מה נשאר רק שלך" items={UNSEEN} />
					</div>
					<p className="text-[15px] text-mute">
						אפשר גם להתחלק לפי הכנסה, אבל רק אם כולם מאשרים: רואים אחוזים בלבד, ומהם אפשר להעריך כמה כל אחד מרוויח.
					</p>
				</Card>
				<div className="flex flex-col gap-4">
					<Card>
						<CardHead title="לפתוח בית חדש" />
						<form onSubmit={create} className="flex flex-col gap-4">
							<Field label="איך לקרוא לבית" hint="אחר כך אפשר להזמין אליו את מי שגר איתך">
								{ids => <Input {...ids} maxLength={80} value={name} onChange={event => setName(event.target.value)} />}
							</Field>
							<Button type="submit" variant="primary" size="lg" busy={busy} disabled={!name.trim()}>
								לפתוח
							</Button>
						</form>
					</Card>
					<Card>
						<CardHead title="כבר הזמינו אותך" />
						<JoinByLink />
					</Card>
				</div>
			</div>
		</div>
	)
}
