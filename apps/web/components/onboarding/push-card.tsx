'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { errorText } from '@/lib/client'
import { Disc } from '../art'
import { useMe } from '../me'
import { currentSubscription, isIos, isStandalone, pushSupported, turnOnPush } from '../pwa'
import { Button, Card } from '../ui'

type State = 'off' | 'on' | 'denied' | 'install' | 'none'

const readState = async (): Promise<State> => {
	if (isIos() && !isStandalone()) return 'install'
	if (!pushSupported()) return 'none'
	if (Notification.permission === 'denied') return 'denied'
	return Notification.permission === 'granted' && (await currentSubscription()) ? 'on' : 'off'
}

/** Offers notifications. On an iPhone they exist only in the installed app, so installing comes first. */
export const PushCard = () => {
	const { me } = useMe()
	const [state, setState] = useState<State | null>(null)
	const [busy, setBusy] = useState(false)
	useEffect(() => {
		let gone = false
		readState()
			.catch((): State => 'none')
			.then(next => !gone && setState(next))
		return () => {
			gone = true
		}
	}, [])
	const key = me.pushKey
	if (!key || !state || state === 'none') return null

	const turnOn = async () => {
		setBusy(true)
		try {
			const { permission, error } = await turnOnPush(key)
			if (error) toast.error(errorText(error))
			else if (permission === 'granted') setState('on')
			else if (permission === 'denied') setState('denied')
		} catch {
			toast.error('ההתראות לא הופעלו. אפשר לנסות שוב, או אחר כך בהגדרות')
		} finally {
			setBusy(false)
		}
	}
	return (
		<Card>
			<div className="flex items-center gap-3">
				<Disc name="tel" />
				<div className="min-w-0 flex-1">
					<h2 className="text-lg leading-tight font-bold">{state === 'on' ? 'ההתראות פועלות' : 'לדעת בזמן'}</h2>
					<p className="text-[15px] leading-snug text-mute">
						{state === 'on' ? 'נעדכן רק כשמשהו דורש תשומת לב' : 'חיוב כפול, התייקרות, או חשבון שעומד להיכנס למינוס'}
					</p>
				</div>
			</div>
			{state === 'off' ? (
				<Button className="mt-3" wide busy={busy} onClick={turnOn}>
					להפעיל התראות
				</Button>
			) : null}
			{state === 'denied' ? (
				<p className="mt-3 text-[15px]">ההתראות חסומות בדפדפן. אפשר לפתוח אותן בהגדרות האתר בדפדפן.</p>
			) : null}
			{state === 'install' ? (
				<div className="mt-3 rounded-2xl bg-bg p-4 text-[15px]">
					<p className="font-semibold">באייפון צריך קודם להוסיף למסך הבית:</p>
					<ol className="mt-2 flex list-decimal flex-col gap-1.5 ps-5">
						<li>לוחצים על כפתור השיתוף בדפדפן</li>
						<li>בוחרים ״הוספה למסך הבית״</li>
						<li>פותחים מהאייקון החדש, נכנסים עם הטלפון ומפעילים התראות בהגדרות</li>
					</ol>
				</div>
			) : null}
		</Card>
	)
}
