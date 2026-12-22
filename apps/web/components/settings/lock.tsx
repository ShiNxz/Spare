'use client'

import { LogOut } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import {
	askOwner,
	clearLock,
	LOCK_MINUTES,
	type LockMinutes,
	lockSupported,
	setLockMinutes,
	turnOnLock,
	useLockMinutes,
} from '@/components/app-lock'
import { currentSubscription } from '@/components/pwa'
import {
	Button,
	Card,
	CardHead,
	Confirm,
	IconButton,
	Notice,
	Row,
	Rows,
	Segmented,
	Spinner,
	Switch,
} from '@/components/ui'
import { clientApi, useAct } from '@/lib/client'
import { SettingDisc } from './drawings'
import { Ago, SettingsHead, SignOutButton } from './parts'
import { deviceKey, deviceName, momentText } from './text'

interface Session {
	id: string
	label: string
	here: boolean
	signedInAt: string
	seenAt: string
}

const LockCard = () => {
	const minutes = useLockMinutes()
	const [supported, setSupported] = useState<boolean | null>(null)
	const [busy, setBusy] = useState(false)
	useEffect(() => void lockSupported().then(setSupported), [])
	const change = async (on: boolean) => {
		setBusy(true)
		if (on) {
			if (await turnOnLock(5)) toast.success('הנעילה פועלת במכשיר הזה')
			else toast.error('הנעילה לא הופעלה, כי הזיהוי לא הושלם. אפשר לנסות שוב')
		} else if (await askOwner()) {
			clearLock()
			toast.success('הנעילה כבויה')
		} else toast.error('כדי לכבות את הנעילה צריך להזדהות. אפשר לנסות שוב')
		setBusy(false)
	}
	return (
		<Card>
			{supported === null && !minutes ? (
				<div className="flex min-h-14 items-center gap-3 text-mute">
					<Spinner /> בודקים את המכשיר הזה
				</div>
			) : supported || minutes ? (
				<Switch
					label="לנעול את האפליקציה במכשיר הזה"
					hint="נפתחת עם Face ID, טביעת אצבע או קוד המכשיר"
					checked={minutes !== null}
					disabled={busy}
					onChange={on => void change(on)}
				/>
			) : (
				<Notice tone="warn" title="אי אפשר לנעול במכשיר הזה">
					צריך מכשיר עם Face ID, טביעת אצבע או קוד נעילה, ודפדפן עדכני. כדאי לבדוק שנעילת המסך פועלת בהגדרות המכשיר.
				</Notice>
			)}
			{minutes ? (
				<div className="mt-3 flex flex-col gap-2 border-t border-line pt-4">
					<p className="font-semibold">לנעול שוב אחרי יציאה של</p>
					<Segmented
						label="אחרי כמה זמן לנעול שוב"
						value={String(minutes)}
						onChange={value => setLockMinutes(Number(value) as LockMinutes)}
						options={LOCK_MINUTES.map(n => ({ value: String(n), label: n === 1 ? 'דקה' : `${n} דקות` }))}
					/>
					<p className="text-sm text-mute">כשפותחים את האפליקציה מחדש היא תמיד נעולה.</p>
				</div>
			) : null}
			<div className="mt-3 rounded-[18px] bg-bg px-4 py-3 text-[15px]">
				<p className="font-semibold">מה הנעילה עושה, ומה לא</p>
				<ul className="mt-1 flex list-disc flex-col gap-1 ps-5 text-mute marker:text-act-mid">
					<li>היא מסתירה את המסך ממי שמחזיק את המכשיר הפתוח שלך.</li>
					<li>היא לא כניסה נוספת לחשבון, ולא מגנה עליו במכשירים אחרים.</li>
					<li>מי שיודע את קוד המכשיר יכול לפתוח אותה, ומי ששולט במכשיר עצמו יכול לעקוף אותה.</li>
					<li>היא פועלת רק בדפדפן או באפליקציה שבהם הופעלה. אם הזיהוי לא עובד, נכנסים מחדש עם הטלפון.</li>
				</ul>
			</div>
		</Card>
	)
}

const SessionsCard = ({ sessions }: { sessions: Session[] }) => {
	const { act, busy } = useAct()
	const [asking, setAsking] = useState(false)
	const others = sessions.filter(s => !s.here)
	const out = async () => {
		const done = await act(
			async api => {
				const res = await api.me.sessions.delete(undefined, { query: {} })
				if (res.error) return res
				// A device that is out must not go on getting amounts in notifications. This one keeps them.
				const mine = await currentSubscription().catch(() => null)
				const devices = await api.me.devices.get()
				const here = mine ? await deviceKey(mine.endpoint) : null
				await Promise.all(
					(devices.data ?? []).filter(d => d.key !== here).map(d => clientApi().me.devices({ id: d.id }).delete()),
				)
				return res
			},
			{ done: 'כל שאר המכשירים נותקו' },
		)
		if (done) setAsking(false)
	}
	return (
		<Card>
			<CardHead title="איפה החשבון פתוח" />
			<Rows>
				{[...sessions]
					.sort((a, b) => Number(b.here) - Number(a.here))
					.map(session => (
						<Row
							key={session.id}
							start={<SettingDisc name={session.here ? 'home' : 'phone'} />}
							title={deviceName(session.label)}
							sub={
								session.here ? (
									<span className="text-good">המכשיר הזה, מ{momentText(session.signedInAt)}</span>
								) : (
									<>
										שימוש אחרון בערך <Ago at={session.seenAt} />
									</>
								)
							}
							end={
								session.here ? null : (
									<IconButton
										label={`לנתק את ${deviceName(session.label)}`}
										disabled={busy}
										className="text-bad"
										onClick={() =>
											void act(api => api.me.sessions.delete(undefined, { query: { id: session.id } }), {
												done: 'המכשיר נותק. אם הוא מקבל התראות, מסירים אותו גם בהגדרות ההתראות',
											})
										}
									>
										<LogOut size={20} />
									</IconButton>
								)
							}
						/>
					))}
			</Rows>
			<div className="mt-3 flex flex-wrap gap-2">
				<SignOutButton />
				{others.length ? (
					<Button variant="dangerSoft" onClick={() => setAsking(true)}>
						לנתק את כל השאר
					</Button>
				) : null}
			</div>
			<Confirm
				open={asking}
				onClose={() => setAsking(false)}
				title="לנתק את כל שאר המכשירים?"
				yes="לנתק"
				danger
				busy={busy}
				onYes={() => void out()}
			>
				בכל מכשיר אחר צריך יהיה להיכנס שוב עם קוד לטלפון, וההתראות שם ייפסקו. אפליקציות AI נשארות מחוברות ומנותקות בעמוד
				שלהן.
			</Confirm>
		</Card>
	)
}

export const LockSettings = ({ sessions }: { sessions: Session[] }) => (
	<>
		<SettingsHead title="נעילה וכניסות" />
		<LockCard />
		<SessionsCard sessions={sessions} />
	</>
)
