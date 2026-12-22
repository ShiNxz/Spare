'use client'

import { Share, SquarePlus, Trash2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useMe } from '@/components/me'
import {
	currentSubscription,
	isIos,
	isStandalone,
	pushSupported,
	turnOffPush,
	turnOnPush,
	useInstallPrompt,
} from '@/components/pwa'
import { Button, Card, CardHead, IconButton, Notice, Row, Rows, Spinner, Switch } from '@/components/ui'
import { errorText, useAct } from '@/lib/client'
import { SettingDisc } from './drawings'
import { Ago, SettingsHead, Steps } from './parts'
import { deviceKey, deviceName } from './text'

interface Device {
	id: string
	key: string
	label: string | null
	createdAt: string
	lastSentAt: string | null
}
type State = 'checking' | 'install' | 'unsupported' | 'server' | 'denied' | 'off' | 'on'

const InstallSteps = () => (
	<Steps>
		<p>
			פותחים את האתר ב-Safari ולוחצים על כפתור השיתוף{' '}
			<Share size={19} aria-hidden="true" className="inline align-[-3px] text-act" />
		</p>
		<p>
			גוללים ובוחרים "הוספה למסך הבית"{' '}
			<SquarePlus size={19} aria-hidden="true" className="inline align-[-3px] text-act" />
		</p>
		<p>פותחים את האפליקציה מהאייקון החדש, נכנסים עם הטלפון וחוזרים לעמוד הזה</p>
	</Steps>
)

const InstallCard = () => {
	const { available, install } = useInstallPrompt()
	const [show, setShow] = useState<'ios' | 'installed' | null>(null)
	useEffect(() => setShow(isStandalone() ? 'installed' : isIos() ? 'ios' : null), [])
	if (show === 'installed' || (!available && show !== 'ios')) return null
	return (
		<Card>
			<CardHead title="האפליקציה במסך הבית" />
			{show === 'ios' ? (
				<InstallSteps />
			) : (
				<>
					<p className="mb-3 text-mute">נפתחת כמו כל אפליקציה, בלי שורת כתובת. לא צריך חנות אפליקציות.</p>
					<Button variant="primary" onClick={() => void install()}>
						להתקין
					</Button>
				</>
			)}
		</Card>
	)
}

export const NotificationSettings = ({ devices }: { devices: Device[] }) => {
	const { me } = useMe()
	const { pushKey } = me
	const router = useRouter()
	const { act, busy } = useAct()
	const [state, setState] = useState<State>('checking')
	const [here, setHere] = useState<string | null>(null)
	const [changing, setChanging] = useState(false)

	const check = useCallback(async () => {
		if (!pushSupported()) return setState(isIos() && !isStandalone() ? 'install' : 'unsupported')
		if (!pushKey) return setState('server')
		if (Notification.permission === 'denied') return setState('denied')
		const subscription = await currentSubscription().catch(() => null)
		const key = subscription ? await deviceKey(subscription.endpoint) : null
		setHere(key)
		setState(key && devices.some(d => d.key === key) ? 'on' : 'off')
	}, [devices, pushKey])
	useEffect(() => void check(), [check])

	const change = async (on: boolean) => {
		if (!pushKey) return
		setChanging(true)
		try {
			if (on) {
				const { permission, error } = await turnOnPush(pushKey)
				if (permission === 'denied') setState('denied')
				else if (error) toast.error(errorText(error))
				else if (permission === 'granted') {
					setState('on')
					toast.success('ההתראות פועלות במכשיר הזה')
				}
			} else {
				await turnOffPush()
				setState('off')
				toast.success('ההתראות כבויות במכשיר הזה')
			}
			router.refresh()
		} catch {
			toast.error('ההתראות לא הופעלו. אפשר לבדוק שהדפדפן לא חוסם אותן ולנסות שוב')
		} finally {
			setChanging(false)
		}
	}

	return (
		<>
			<SettingsHead title="התראות" />
			<Card>
				{state === 'checking' ? (
					<div className="flex min-h-14 items-center gap-3 text-mute">
						<Spinner /> בודקים את המכשיר הזה
					</div>
				) : state === 'on' || state === 'off' ? (
					<Switch
						label="התראות במכשיר הזה"
						hint="הודעה לטלפון או למחשב גם כשהאפליקציה סגורה"
						checked={state === 'on'}
						disabled={changing}
						onChange={on => void change(on)}
					/>
				) : state === 'install' ? (
					<>
						<CardHead title="באייפון צריך קודם להוסיף למסך הבית" />
						<p className="-mt-1 mb-4 text-mute">אפל שולחת התראות רק לאפליקציה שנמצאת במסך הבית.</p>
						<InstallSteps />
					</>
				) : state === 'denied' ? (
					<Notice tone="warn" title="ההתראות חסומות בדפדפן">
						צריך לאפשר אותן בהגדרות האתר בדפדפן, או בהגדרות המכשיר תחת התראות, ואז לרענן את העמוד.
					</Notice>
				) : state === 'server' ? (
					<Notice tone="warn" title="השרת עוד לא מוכן להתראות">
						בעל השרת צריך להוסיף מפתחות VAPID להגדרות השרת. בינתיים הכל מופיע בעמוד ההתראות.
					</Notice>
				) : (
					<Notice tone="warn" title="הדפדפן הזה לא תומך בהתראות">
						אפשר לפתוח את האתר ב-Chrome, Edge, Firefox או Safari עדכני. בינתיים הכל מופיע בעמוד ההתראות.
					</Notice>
				)}
				<div className="my-3 h-px bg-line" />
				<Switch
					label="סיכום שבועי"
					hint="ביום ראשון בבוקר: כמה יצא השבוע, מה יורד בשבוע הקרוב וכמה נשאר"
					checked={me.settings.weeklyDigest}
					disabled={busy}
					onChange={weeklyDigest =>
						void act(api => api.me.patch({ weeklyDigest }), {
							done: weeklyDigest ? 'הסיכום השבועי פועל' : 'הסיכום השבועי כבוי',
						})
					}
				/>
			</Card>
			<Card>
				<CardHead title="על מה נודיע" />
				<ul className="flex list-disc flex-col gap-1.5 ps-5 marker:text-act-mid">
					<li>חיוב כפול, סכום חריג או בית עסק חדש עם חיוב גדול</li>
					<li>תשלום קבוע שהתייקר, מנוי שחזר לחייב ותשלום שנתי שמתקרב</li>
					<li>מינוס צפוי, תקציב שנגמר, משכורת או זיכוי שלא הגיעו</li>
					<li>חיבור לבנק שדורש טיפול</li>
				</ul>
				<p className="mt-3 text-sm text-mute">
					בין 22:00 ל-08:00 נשלח רק מה שדחוף. ההודעות כוללות סכומים, והם מופיעים גם על מסך נעול אם הטלפון מציג תצוגה
					מקדימה.
				</p>
			</Card>
			<Card>
				<CardHead title="מכשירים שמקבלים התראות" />
				{devices.length ? (
					<Rows>
						{devices.map(device => (
							<Row
								key={device.id}
								start={<SettingDisc name="phone" />}
								title={
									<>
										{deviceName(device.label)}
										{device.key === here ? <span className="font-normal text-good"> (המכשיר הזה)</span> : null}
									</>
								}
								sub={
									device.lastSentAt ? (
										<>
											התראה אחרונה <Ago at={device.lastSentAt} />
										</>
									) : (
										<>
											נוסף <Ago at={device.createdAt} />
										</>
									)
								}
								end={
									<IconButton
										label={`להסיר את ${deviceName(device.label)}`}
										disabled={busy || changing}
										className="text-bad"
										onClick={() =>
											device.key === here
												? void change(false)
												: void act(api => api.me.devices({ id: device.id }).delete(), { done: 'המכשיר הוסר' })
										}
									>
										<Trash2 size={20} />
									</IconButton>
								}
							/>
						))}
					</Rows>
				) : (
					<p className="text-mute">עוד אין מכשירים. מפעילים התראות מכל מכשיר בנפרד.</p>
				)}
			</Card>
			{state === 'install' ? null : <InstallCard />}
		</>
	)
}
