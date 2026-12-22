'use client'

import { Check, CircleAlert, Clock, Trash2 } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { useAct } from '@/lib/client'
import { momentText, plural, timeOf } from '@/lib/format'
import { CompanyDisc, ConnectBank, useWaiting } from '../connect-bank'
import { Button, Card, Confirm, cx, Field, IconButton, Input, Spinner } from '../ui'
import type { Connection } from './types'

const PROBLEM: Partial<Record<Connection['status'], string>> = {
	bad_credentials: 'פרטי הכניסה לא התקבלו',
	change_password: 'הבנק מבקש להחליף סיסמה. מחליפים באתר שלו ואז מעדכנים כאן',
	error: 'הקריאה לא הצליחה',
}

/** What is happening with a connection, in words. */
const stateOf = (c: Connection): { text: string; tone: 'mute' | 'good' | 'bad' | 'warn'; icon: ReactNode } => {
	if (c.status === 'ok')
		return {
			text: c.transactions
				? `נקראו ${plural(c.transactions, 'תנועה אחת', 'תנועות')}${c.accounts > 1 ? ` מ-${c.accounts} חשבונות` : ''}`
				: 'מחובר, לא היו תנועות בשנה האחרונה',
			tone: 'good',
			icon: <Check size={20} strokeWidth={3} aria-hidden="true" />,
		}
	if (c.status === 'queued') return { text: 'ממתין בתור', tone: 'mute', icon: <Clock size={20} aria-hidden="true" /> }
	if (c.status === 'syncing')
		return {
			text: c.lastSyncAt ? 'קוראים את התנועות החדשות' : 'קוראים שנה אחורה, זה לוקח כמה דקות',
			tone: 'mute',
			icon: <Spinner size={20} />,
		}
	if (c.status === 'needs_otp')
		return {
			text: c.error ?? 'נשלח אליך קוד חד פעמי',
			tone: 'warn',
			icon: <CircleAlert size={20} aria-hidden="true" />,
		}
	const problem = (c.status === 'change_password' ? null : c.error) ?? PROBLEM[c.status] ?? 'הקריאה לא הצליחה'
	return {
		text: c.nextSyncAt ? `${problem}. ננסה שוב ${momentText(c.nextSyncAt)}` : problem,
		tone: 'bad',
		icon: <CircleAlert size={20} aria-hidden="true" />,
	}
}
const TONE = { mute: 'text-mute', good: 'text-good', bad: 'text-bad', warn: 'text-warn' }

const CodeForm = ({ connection }: { connection: Connection }) => {
	const { act, busy } = useAct()
	const [code, setCode] = useState('')
	const [error, setError] = useState<string | null>(null)
	const [sent, setSent] = useState(false)
	// The reader picks the code up within seconds. If it did not, the person can type it again.
	useEffect(() => {
		if (!sent) return
		const timer = setTimeout(() => setSent(false), 20_000)
		return () => clearTimeout(timer)
	}, [sent])
	if (sent)
		return (
			<p role="status" className="flex items-center gap-2 text-[15px] text-mute">
				<Spinner size={18} /> הקוד נשלח לבנק, בודקים אותו
			</p>
		)
	return (
		<form
			noValidate
			className="flex flex-col gap-3"
			onSubmit={async event => {
				event.preventDefault()
				if (!/^\d{4,8}$/.test(code)) return setError('הקוד הוא בין 4 ל-8 ספרות')
				const done = await act(api => api.connections({ id: connection.id }).otp.post({ code }), { refresh: false })
				setCode('')
				if (done) setSent(true)
			}}
		>
			<Field label="הקוד מההודעה" error={error} hint="יש כשתי דקות להקליד אותו. אם הוא לא הגיע, אפשר יהיה לבקש חדש">
				{ids => (
					<Input
						{...ids}
						dir="ltr"
						inputMode="numeric"
						autoComplete="one-time-code"
						maxLength={8}
						value={code}
						onChange={event => {
							setCode(event.target.value.replace(/\D/g, ''))
							setError(null)
						}}
						className="num text-center text-2xl font-bold tracking-[.2em]"
					/>
				)}
			</Field>
			<Button type="submit" variant="primary" busy={busy}>
				לשלוח את הקוד
			</Button>
		</form>
	)
}

/** One bank or card: its state, and what to do when it is stuck. */
export const ConnectionCard = ({ connection: c }: { connection: Connection }) => {
	const { act, busy } = useAct()
	const [fixing, setFixing] = useState(false)
	const [removing, setRemoving] = useState(false)
	const state = stateOf(c)
	const waiting = useWaiting(c.waitUntil)
	const wrong = c.status === 'bad_credentials' || c.status === 'change_password'
	// It stopped waiting for a code: the saved details are used again, only the code is new.
	const noCode = c.status === 'needs_otp' && !!c.error
	// Nothing will happen by itself, so the details are the first thing to look at.
	const stopped = c.status === 'error' && !c.nextSyncAt && !c.dayUsed
	return (
		<Card as="li" className="flex flex-col gap-3">
			<div className="flex items-center gap-3">
				<CompanyDisc name={c.name} color={c.color} size={48} />
				<div className="min-w-0 flex-1">
					<p className="text-lg leading-tight font-bold">{c.name}</p>
					<p role="status" className={cx('mt-0.5 text-[15px] leading-snug', TONE[state.tone])}>
						{state.text}
					</p>
				</div>
				<span className={TONE[state.tone]}>{state.icon}</span>
				<IconButton label={`הסרת ${c.name}`} onClick={() => setRemoving(true)} className="-me-2 text-mute">
					<Trash2 size={19} />
				</IconButton>
			</div>
			{c.status === 'needs_otp' && !c.error ? <CodeForm connection={c} /> : null}
			{wrong ? (
				<Button variant="primary" onClick={() => setFixing(true)}>
					לעדכן את פרטי הכניסה
				</Button>
			) : null}
			{c.status === 'error' || noCode ? (
				<div className="flex gap-2.5 [&>button]:px-2">
					<Button
						variant={stopped ? 'soft' : 'primary'}
						className="flex-1"
						busy={busy}
						disabled={waiting}
						onClick={() => act(api => api.connections({ id: c.id }).sync.post())}
					>
						{noCode
							? 'קוד חדש'
							: waiting && c.waitUntil
								? `שוב ${c.dayUsed ? momentText(c.waitUntil) : `ב-${timeOf(c.waitUntil)}`}`
								: 'לנסות שוב'}
					</Button>
					<Button variant={stopped ? 'primary' : 'soft'} className="flex-1" onClick={() => setFixing(true)}>
						לעדכן פרטים
					</Button>
				</div>
			) : null}
			<ConnectBank open={fixing} onClose={() => setFixing(false)} connectionId={c.id} company={c.company} />
			<Confirm
				open={removing}
				onClose={() => setRemoving(false)}
				title={`להסיר את ${c.name}?`}
				yes="להסיר"
				danger
				busy={busy}
				onYes={async () => {
					if (
						await act(api => api.connections({ id: c.id }).delete(undefined, { query: {} }), { done: `${c.name} הוסר` })
					)
						setRemoving(false)
				}}
			>
				פרטי הכניסה והתנועות שנקראו משם יימחקו מכאן. בבנק עצמו שום דבר לא משתנה.
			</Confirm>
		</Card>
	)
}
