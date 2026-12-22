'use client'

import { BRAND_NAME } from 'core'
import { useState } from 'react'
import { toast } from 'sonner'
import { clientApi, errorText } from '@/lib/client'
import { Art } from './art'
import { Button, Notice, Rows, Segmented } from './ui'

export interface ConsentData {
	app: { name: string | null; site: string | null; redirectHost: string | null }
	canAskWrite: boolean
	user: { name: string }
}

/**
 * An AI app asks to connect to the person's money: the app as it names itself, where it sends them back, and read only
 * or read and change (change only when the app asked for it). Read only is what is chosen at first.
 */
export const OAuthConsent = ({ q, data }: { q: string; data: ConsentData }) => {
	const [access, setAccess] = useState<'read' | 'write'>('read')
	const [busy, setBusy] = useState<'yes' | 'no' | null>(null)
	const [done, setDone] = useState<'yes' | 'no' | null>(null)
	const name = data.app.name ?? 'אפליקציה בלי שם'
	const to = data.app.redirectHost
	// Anything but a site's plain host is an app or a program on this device.
	const back = to?.includes('://') ? `אפליקציה במכשיר הזה (${to})` : (to ?? 'לא ידוע')

	const answer = async (accept: boolean) => {
		setBusy(accept ? 'yes' : 'no')
		const res = await clientApi().oauth.consent.post({
			q,
			accept,
			...(accept ? { access: data.canAskWrite ? access : 'read' } : {}),
		})
		setBusy(null)
		if (res.error) return void toast.error(errorText(res.error))
		window.location.assign(res.data.url)
		setDone(accept ? 'yes' : 'no')
	}
	if (done)
		return (
			<Notice tone={done === 'yes' ? 'good' : 'info'} title={done === 'yes' ? `${name} מחוברת` : 'לא חיברנו'}>
				אפשר לסגור את העמוד ולחזור לאפליקציה.
			</Notice>
		)
	return (
		<div className="card flex w-full flex-col gap-5 p-6">
			<Art name="spark" size={52} />
			<div>
				<h1 className="text-2xl leading-tight font-bold">
					{name} רוצה להתחבר ל-{BRAND_NAME}
				</h1>
				<p className="mt-2 text-mute">
					היא תראה תנועות, תשלומים קבועים, יתרות ויעדים שלך. פרטי הכניסה לבנק לא עוברים אליה.
				</p>
			</div>
			<Rows className="text-[15px]">
				{[
					['השם שלה, לפי דבריה', name],
					['האתר שלה, לפי דבריה', data.app.site ?? 'לא נמסר'],
					['אחרי האישור חוזרים אל', back],
					['החשבון שלך', data.user.name],
				].map(([label, value]) => (
					<div key={label} className="flex justify-between gap-4 py-2.5">
						<span className="text-mute">{label}</span>
						<bdi className="min-w-0 break-words font-semibold">{value}</bdi>
					</div>
				))}
			</Rows>
			{data.canAskWrite ? (
				<Segmented
					label="מה מותר לה"
					value={access}
					onChange={setAccess}
					options={[
						{ value: 'read', label: 'רק לקרוא' },
						{ value: 'write', label: 'לקרוא ולשנות' },
					]}
				/>
			) : null}
			<p className="text-sm text-mute">
				{access === 'write'
					? 'היא תוכל לשנות קטגוריות, ליצור יעדים ותקציבים ולהוסיף לרשימת הקניות. היא לא יכולה להעביר כסף.'
					: 'היא לא תוכל לשנות כלום.'}{' '}
				מאשרים רק חיבור שהתחיל מהצד שלך. אפשר לנתק בכל רגע בהגדרות.
			</p>
			<div className="flex gap-3">
				<Button
					variant="primary"
					busy={busy === 'yes'}
					disabled={!!busy}
					onClick={() => void answer(true)}
					className="flex-1"
				>
					לאשר
				</Button>
				<Button disabled={!!busy} onClick={() => void answer(false)} className="flex-1">
					לא לאשר
				</Button>
			</div>
		</div>
	)
}
