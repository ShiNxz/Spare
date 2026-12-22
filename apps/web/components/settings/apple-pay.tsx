'use client'

import { ArrowLeft, KeyRound } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { useMe } from '@/components/me'
import { Original } from '@/components/transactions/parts'
import { Button, Card, CardHead, Confirm, Money, Notice, Row, Rows, TextLink } from '@/components/ui'
import { useAct } from '@/lib/client'
import { isUnpriced, relativeDay } from '@/lib/format'
import { SettingDisc } from './drawings'
import { CopyLine, SettingsHead, Steps } from './parts'

interface Note {
	id: string
	on: string
	name: string
	amount: number
	original: { amount: number; currency: string } | null
}

/** A name on the iPhone's own screens: in Hebrew, with the English one, because phones here use both. */
const Name = ({ he, en }: { he: string; en: string }) => (
	<>
		<strong>{he}</strong> <bdi className="text-mute">({en})</bdi>
	</>
)

const Field = ({ name, children }: { name: string; children: ReactNode }) => (
	<li className="flex flex-wrap items-center gap-2 rounded-2xl bg-bg px-3.5 py-2">
		<code dir="ltr" className="font-sans font-semibold">
			{name}
		</code>
		<ArrowLeft size={16} aria-hidden="true" className="text-mute" />
		<span>{children}</span>
	</li>
)

export const ApplePaySettings = ({ address, notes }: { address: string; notes: Note[] }) => {
	const { me } = useMe()
	const { act, busy } = useAct()
	/** Lives only here: the server keeps a fingerprint of it and cannot show it again. */
	const [token, setToken] = useState<string | null>(null)
	const [asking, setAsking] = useState<'new' | 'off' | null>(null)
	const create = async () => {
		const made = await act(api => api.me.intake.post(), { done: 'המפתח מוכן' })
		setAsking(null)
		if (made) setToken(made.token)
	}
	return (
		<>
			<SettingsHead title="Apple Pay מהאייפון" />
			<Card>
				<div className="flex items-start gap-3">
					<SettingDisc name="phone" size={52} />
					<div>
						<p className="font-semibold">כל תשלום ב-Apple Pay נרשם כאן מיד</p>
						<p className="mt-1 text-[15px] text-mute">
							האייפון שולח את הסכום ואת שם העסק ברגע התשלום, בלי לחכות לחברת האשראי. כשהחיוב מגיע מהכרטיס הוא מחליף את
							הרישום, אז שום דבר לא נספר פעמיים.
						</p>
					</div>
				</div>
				<div className="mt-4 flex flex-col gap-3">
					{token ? (
						<>
							<Notice tone="good" title="זה המפתח. הוא מוצג רק עכשיו">
								מעתיקים אותו לקיצור באייפון לפי השלבים למטה. אם העמוד נסגר, יוצרים מפתח חדש.
							</Notice>
							<CopyLine label="המפתח, עם המילה Bearer לפניו" value={`Bearer ${token}`} wrap />
						</>
					) : me.intake ? (
						<Notice tone="good" title="יש מפתח פעיל">
							את המפתח עצמו אי אפשר להציג שוב. אם הוא אבד, יוצרים חדש במקומו.
						</Notice>
					) : null}
					<div className="flex flex-wrap gap-2">
						{me.intake ? (
							<>
								<Button onClick={() => setAsking('new')}>מפתח חדש</Button>
								<Button variant="dangerSoft" onClick={() => setAsking('off')}>
									לבטל את המפתח
								</Button>
							</>
						) : (
							<Button variant="primary" busy={busy} onClick={() => void create()}>
								<KeyRound size={19} aria-hidden="true" />
								ליצור מפתח
							</Button>
						)}
					</div>
				</div>
			</Card>
			<Card>
				<CardHead title="איך מגדירים באייפון" />
				<p className="-mt-1 mb-4 text-[15px] text-mute">
					פעם אחת, כחמש דקות. צריך iOS 17 ומעלה. נוח לפתוח את העמוד הזה באייפון עצמו כדי להעתיק.
				</p>
				<Steps>
					<p>
						פותחים את האפליקציה <Name he="קיצורים" en="Shortcuts" />, עוברים ל
						<Name he="אוטומציה" en="Automation" /> ולוחצים על הפלוס.
					</p>
					<p>
						בוחרים בטריגר <Name he="עסקה" en="Transaction" />, או <bdi>Wallet</bdi> בגרסאות חדשות. מסמנים את הכרטיסים
						ואת <Name he="הפעלה מיידית" en="Run Immediately" />, כדי שהאייפון לא ישאל בכל תשלום.
					</p>
					<p>
						בוחרים אוטומציה ריקה חדשה, ומוסיפים את הפעולה <Name he="קבלת תוכן של כתובת URL" en="Get Contents of URL" />.
					</p>
					<div className="flex flex-col gap-2">
						<p>מדביקים בה את הכתובת:</p>
						<CopyLine label="כתובת" value={address} wrap />
					</div>
					<p>
						לוחצים על החץ שליד הכתובת כדי לפתוח את האפשרויות, ומשנים את <Name he="השיטה" en="Method" /> ל-
						<bdi className="font-semibold">POST</bdi>.
					</p>
					<div className="flex flex-col gap-2">
						<p>
							ב
							<Name he="כותרות" en="Headers" /> מוסיפים שורה אחת:
						</p>
						<ul className="flex flex-col gap-2">
							<Field name="Authorization">המפתח שהעתקנו, כולל המילה Bearer</Field>
						</ul>
					</div>
					<div className="flex flex-col gap-2">
						<p>
							ב
							<Name he="גוף הבקשה" en="Request Body" /> בוחרים <bdi className="font-semibold">JSON</bdi> ומוסיפים שני
							שדות מסוג טקסט. את הערך בוחרים מתוך <Name he="קלט הקיצור" en="Shortcut Input" />:
						</p>
						<ul className="flex flex-col gap-2">
							<Field name="amount">
								<Name he="סכום" en="Amount" />
							</Field>
							<Field name="merchant">
								<Name he="בית עסק" en="Merchant" />
							</Field>
						</ul>
						<p className="text-sm text-mute">את שמות השדות כותבים באנגלית ובאותיות קטנות, בדיוק כמו כאן.</p>
					</div>
					<p>שומרים. בתשלום הבא ב-Apple Pay ההוצאה תופיע כאן למטה וברשימת התנועות.</p>
				</Steps>
			</Card>
			<Card>
				<CardHead title="מה הגיע מהאייפון">
					{notes.length ? <TextLink href="/transactions">לכל התנועות</TextLink> : null}
				</CardHead>
				{notes.length ? (
					<Rows>
						{notes.map(note => (
							<Row
								key={note.id}
								start={<SettingDisc name="phone" />}
								title={note.name}
								sub={relativeDay(note.on)}
								end={
									note.original && isUnpriced(note) ? (
										<span className="font-semibold">
											<Original {...note.original} />
										</span>
									) : (
										<Money value={-note.amount} exact className="font-semibold" />
									)
								}
							/>
						))}
					</Rows>
				) : (
					<p className="text-mute">אין רישומים שמחכים לחיוב מהכרטיס. התשלום הבא ב-Apple Pay יופיע כאן.</p>
				)}
			</Card>
			<Card>
				<CardHead title="לא עובד?" />
				<ul className="flex list-disc flex-col gap-1.5 ps-5 text-[15px] marker:text-act-mid">
					<li>בודקים שלפני המפתח כתוב Bearer ורווח אחד.</li>
					<li>בודקים שנבחרה הפעלה מיידית, ושהכרטיס ששילמת איתו מסומן.</li>
					<li>השרת צריך להיות נגיש מהטלפון גם מחוץ לבית.</li>
					<li>המפתח יכול רק להוסיף הוצאות. אי אפשר לקרוא איתו שום דבר.</li>
				</ul>
			</Card>
			<Confirm
				open={asking === 'new'}
				onClose={() => setAsking(null)}
				title="ליצור מפתח חדש?"
				yes="ליצור"
				busy={busy}
				onYes={() => void create()}
			>
				המפתח הקודם יפסיק לעבוד מיד, וצריך יהיה להחליף אותו בקיצור באייפון.
			</Confirm>
			<Confirm
				open={asking === 'off'}
				onClose={() => setAsking(null)}
				title="לבטל את המפתח?"
				yes="לבטל את המפתח"
				danger
				busy={busy}
				onYes={async () => {
					if (!(await act(api => api.me.intake.delete(), { done: 'המפתח בוטל' }))) return
					setToken(null)
					setAsking(null)
				}}
			>
				תשלומים חדשים מהאייפון לא יירשמו. מה שכבר נרשם נשאר.
			</Confirm>
		</>
	)
}
