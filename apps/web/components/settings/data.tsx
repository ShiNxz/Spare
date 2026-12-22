'use client'

import { BRAND_NAME } from 'core'
import { Download, FileSpreadsheet, Trash2, Upload } from 'lucide-react'
import { type ChangeEvent, useRef, useState } from 'react'
import { toast } from 'sonner'
import { leave } from '@/components/app-lock'
import { useMe } from '@/components/me'
import { toE164 } from '@/components/sign-in'
import { Button, Card, CardHead, Confirm, Field, Input, Notice, Sheet, TextLink } from '@/components/ui'
import { clientApi, errorCode, errorText, useAct } from '@/lib/client'
import { plural } from '@/lib/format'
import { SettingDisc } from './drawings'
import { SettingsHead, SignOutButton } from './parts'
import { momentText } from './text'

const MAX_BYTES = 24 * 1024 * 1024

/** Fetched here and not a plain link, so a failure is said in words and not saved as a file. */
const save = async (path: string, fallback: string) => {
	const res = await fetch(path)
	if (!res.ok) throw new Error('download failed')
	const url = URL.createObjectURL(await res.blob())
	const link = document.createElement('a')
	link.href = url
	link.download = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fallback
	link.click()
	setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

const DownloadButton = ({
	path,
	name,
	label,
	sheet,
}: {
	path: string
	name: string
	label: string
	sheet?: boolean
}) => {
	const [busy, setBusy] = useState(false)
	const Icon = sheet ? FileSpreadsheet : Download
	return (
		<Button
			busy={busy}
			onClick={async () => {
				setBusy(true)
				await save(path, name)
					.then(() => toast.success('הקובץ ירד'))
					.catch(() => toast.error('הקובץ לא ירד. אפשר לנסות שוב'))
				setBusy(false)
			}}
		>
			{busy ? null : <Icon size={20} aria-hidden="true" />}
			{label}
		</Button>
	)
}

interface Picked {
	body: Record<string, unknown>
	madeAt: string | null
	counts: { label: string; n: number }[]
}
const COUNTED = [
	['accounts', 'חשבונות'],
	['transactions', 'תנועות'],
	['budgets', 'תקציבים'],
	['goals', 'יעדים'],
	['rules', 'כללים לבתי עסק'],
	['list', 'פריטים ברשימת הקניות'],
] as const
const LABELS = Object.fromEntries(COUNTED) as Record<(typeof COUNTED)[number][0], string>

const WHY = {
	RATE_LIMITED: 'שחזור קודם עוד רץ. אפשר לנסות שוב כשהוא יסתיים',
	INVALID: 'הקובץ פגום או גדול מדי. שום דבר לא שוחזר',
}

const Restore = () => {
	const { act, busy } = useAct()
	const input = useRef<HTMLInputElement>(null)
	const [picked, setPicked] = useState<Picked | null>(null)
	const [error, setError] = useState<string | null>(null)
	const [added, setAdded] = useState<{ transactions: number; any: boolean } | null>(null)
	const { me } = useMe()

	const pick = async (event: ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0]
		event.target.value = ''
		if (!file) return
		setError(null)
		setAdded(null)
		if (file.size > MAX_BYTES) return setError('הקובץ גדול מדי. גיבוי של האפליקציה קטן מ-24MB')
		try {
			const body = JSON.parse(await file.text()) as Record<string, unknown> | null
			if (typeof body?.format !== 'string' || !body.format.startsWith('spare-backup-'))
				return setError('זה לא קובץ גיבוי של האפליקציה. צריך קובץ JSON שירד מכאן')
			setPicked({
				body,
				madeAt: typeof body.madeAt === 'string' && !Number.isNaN(Date.parse(body.madeAt)) ? body.madeAt : null,
				counts: COUNTED.map(([key, label]) => ({
					label,
					n: Array.isArray(body[key]) ? (body[key] as unknown[]).length : 0,
				})).filter(c => c.n > 0),
			})
		} catch {
			setError('אי אפשר לקרוא את הקובץ. צריך קובץ JSON שירד מכאן')
		}
	}
	const counted = (what: keyof typeof LABELS) => picked?.counts.find(c => c.label === LABELS[what])?.n ?? 0
	return (
		<>
			<input
				ref={input}
				type="file"
				accept="application/json,.json"
				aria-label="קובץ גיבוי"
				tabIndex={-1}
				onChange={event => void pick(event)}
				className="sr-only"
			/>
			<Button variant="quiet" onClick={() => input.current?.click()}>
				<Upload size={20} aria-hidden="true" />
				לשחזר מקובץ
			</Button>
			{error ? (
				<p role="alert" className="w-full rounded-2xl bg-bad-soft px-4 py-3 text-[15px] text-bad">
					{error}
				</p>
			) : null}
			{added === null ? null : (
				<div role="status" className="w-full">
					<Notice tone="good" title="השחזור הסתיים">
						{added.transactions
							? `${plural(added.transactions, 'תנועה אחת נוספה', 'תנועות נוספו')}.`
							: added.any
								? 'כל התנועות שבקובץ כבר היו כאן.'
								: null}
					</Notice>
				</div>
			)}
			<Confirm
				open={picked !== null}
				onClose={() => setPicked(null)}
				title="לשחזר מהקובץ?"
				yes="לשחזר"
				busy={busy}
				onYes={async () => {
					if (!picked) return
					const done = await act(api => api.me.restore.post(picked.body), { lines: WHY })
					setPicked(null)
					if (done) setAdded({ transactions: done.transactions, any: counted('transactions') > 0 })
				}}
			>
				{picked?.madeAt ? <p>גיבוי שנוצר {momentText(picked.madeAt)}. יש בו:</p> : <p>יש בקובץ:</p>}
				<ul className="my-2 list-disc ps-5 text-ink">
					{picked?.counts.map(c => (
						<li key={c.label}>
							{c.label}: <span className="num">{c.n.toLocaleString('en-US')}</span>
						</li>
					))}
				</ul>
				<p>השחזור רק מוסיף מה שחסר. שום דבר שנמצא כאן לא נמחק ולא נדרס.</p>
				<p className="mt-2">
					הכל חוזר פרטי, גם מה שהיה משותף כשנוצר הגיבוי. אחרי השחזור בוחרים מחדש מה לשתף.
					{me.household ? ' תנועות של חשבון שכבר פתחת לבית יופיעו גם שם.' : ''}
					{me.household && counted('list') ? ' הפריטים לקנייה נוספים לרשימה המשותפת של הבית.' : ''}
				</p>
			</Confirm>
		</>
	)
}

const DemoCard = () => {
	const { me } = useMe()
	const { act, busy } = useAct()
	const [asking, setAsking] = useState(false)
	return (
		<Card>
			<CardHead title="נתוני הדגמה" />
			<p className="mb-3 text-mute">
				{me.demo
					? 'כרגע יש כאן שנה של תנועות מומצאות. אפשר למחוק אותן בכל רגע.'
					: 'שנה של תנועות מומצאות, כדי להכיר את האפליקציה או להראות אותה בלי לחשוף את המספרים שלך.'}
			</p>
			<Button {...(me.demo ? { variant: 'dangerSoft' as const } : {})} onClick={() => setAsking(true)}>
				{me.demo ? 'למחוק את נתוני ההדגמה' : 'להוסיף נתוני הדגמה'}
			</Button>
			<Confirm
				open={asking}
				onClose={() => setAsking(false)}
				title={me.demo ? 'למחוק את נתוני ההדגמה?' : 'להוסיף נתוני הדגמה?'}
				yes={me.demo ? 'למחוק' : 'להוסיף'}
				danger={me.demo}
				busy={busy}
				onYes={async () => {
					const done = me.demo
						? await act(api => api.me.demo.delete(), { done: 'נתוני ההדגמה נמחקו' })
						: await act(api => api.me.demo.post(), { done: 'נתוני ההדגמה נוספו' })
					if (done) setAsking(false)
				}}
			>
				{me.demo
					? 'חשבונות ההדגמה והתנועות שלהם נמחקים. אם אין כאן נתונים אמיתיים, נמחקים גם היעדים, התקציבים וההתראות.'
					: 'אם כבר יש כאן נתונים אמיתיים, המומצאים יתווספו אליהם וישפיעו על כל הסכומים עד שמוחקים אותם. מה שאמיתי לא נמחק.'}
			</Confirm>
		</Card>
	)
}

const DeleteAll = () => {
	const { me } = useMe()
	const [open, setOpen] = useState(false)
	const [phone, setPhone] = useState('')
	const [error, setError] = useState<string | null>(null)
	const [busy, setBusy] = useState(false)
	const matches = toE164(phone) === me.phone
	return (
		<Card>
			<CardHead title="מחיקת החשבון" />
			<p className="mb-3 text-mute">כל הנתונים האישיים נמחקים מהשרת, לתמיד.</p>
			<Button variant="dangerSoft" onClick={() => setOpen(true)}>
				<Trash2 size={19} aria-hidden="true" />
				למחוק הכל
			</Button>
			<Sheet
				open={open}
				onClose={() => {
					setOpen(false)
					setPhone('')
					setError(null)
				}}
				title="למחוק הכל?"
			>
				<form
					className="flex flex-col gap-5"
					onSubmit={async event => {
						event.preventDefault()
						if (!matches || busy) return
						setBusy(true)
						setError(null)
						try {
							const res = await clientApi().me.delete.post({ phone })
							if (!res.error) return leave()
							setError(errorCode(res.error) === 'INVALID' ? 'המספר לא תואם לחשבון' : errorText(res.error))
						} catch {
							setError('אין חיבור לשרת. שום דבר לא נמחק')
						}
						setBusy(false)
					}}
				>
					<div>
						<p>יימחקו מהשרת הזה:</p>
						<ul className="mt-1 list-disc ps-5 text-mute marker:text-bad-fill">
							<li>פרטי הכניסה לבנקים, החשבונות והתנועות</li>
							<li>התשלומים הקבועים, התקציבים, היעדים וההתראות</li>
							<li>השיחות עם מנהל הכספים וחיבורים של אפליקציות AI</li>
							<li>החלק שלך בבית המשותף ובקבוצות. של האחרים נשאר</li>
						</ul>
						<p className="mt-3 font-semibold">אי אפשר לבטל את זה. כדאי להוריד גיבוי קודם.</p>
					</div>
					<Field label="לאישור, מספר הטלפון שלך" error={error}>
						{ids => (
							<Input
								{...ids}
								type="tel"
								dir="ltr"
								inputMode="tel"
								autoComplete="off"
								value={phone}
								onChange={event => {
									setPhone(event.target.value)
									setError(null)
								}}
							/>
						)}
					</Field>
					<Button type="submit" variant="danger" size="lg" wide busy={busy} disabled={!matches}>
						למחוק לתמיד
					</Button>
				</form>
			</Sheet>
		</Card>
	)
}

export const DataSettings = () => {
	const { me } = useMe()
	return (
		<>
			<SettingsHead title="הנתונים שלי" />
			<Card>
				<div className="flex items-start gap-3">
					<SettingDisc name="doc" size={48} />
					<div className="min-w-0 flex-1">
						<h2 className="text-lg font-bold">ייצוא לאקסל</h2>
						<p className="mt-0.5 mb-3 text-[15px] text-mute">
							כל התנועות בטבלה אחת, עם קטגוריות, תשלומים והערות. הקובץ הוא CSV ונפתח באקסל וב-Google Sheets.
						</p>
						<DownloadButton path="/api/me/export.csv" name="transactions.csv" label="להוריד טבלה" sheet />
					</div>
				</div>
			</Card>
			<Card>
				<div className="flex items-start gap-3">
					<SettingDisc name="drawer" size={48} />
					<div className="min-w-0 flex-1">
						<h2 className="text-lg font-bold">גיבוי ושחזור</h2>
						<p className="mt-0.5 mb-3 text-[15px] text-mute">
							קובץ אחד עם התנועות, התשלומים הקבועים, התקציבים והיעדים. פרטי הכניסה לבנק לא נכללים. הקובץ לא מוצפן, אז
							כדאי לשמור אותו במקום בטוח.
						</p>
						<div className="flex flex-wrap gap-2">
							<DownloadButton path="/api/me/backup" name="backup.json" label="להוריד גיבוי" />
							<Restore />
						</div>
					</div>
				</div>
			</Card>
			<DemoCard />
			<Card>
				<CardHead title="יציאה" />
				<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
					<SignOutButton />
					<TextLink href="/settings/lock">לנתק מכשירים אחרים</TextLink>
				</div>
			</Card>
			<DeleteAll />
			<p className="flex items-center justify-center gap-4 text-sm text-mute">
				<span>
					{BRAND_NAME}, גרסה <span className="num">{me.version}</span>
				</span>
				<TextLink href="/terms">תנאים ופרטיות</TextLink>
			</p>
		</>
	)
}
