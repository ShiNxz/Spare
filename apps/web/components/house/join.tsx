'use client'

import { useRouter } from 'next/navigation'
import { type FormEvent, useState } from 'react'
import { toast } from 'sonner'
import { Avatar } from '@/components/art'
import { Button, Field, Input } from '@/components/ui'
import { clientApi, errorCode, errorText } from '@/lib/client'

/** The secret inside a pasted invitation, whether the whole message, the link or only its end was pasted. */
const tokenIn = (text: string) =>
	text.match(/\/invite\/([A-Za-z0-9_-]{20,60})/)?.[1] ?? text.trim().match(/^[A-Za-z0-9_-]{20,60}$/)?.[0] ?? null

const WHY: Record<string, string> = {
	INVALID: 'את ההזמנה הזאת יצרת בעצמך. צריך לשלוח אותה למי שמצטרף',
	CONFLICT: 'כבר יש לך מקום בקבוצה הזאת',
}
const why = (error: unknown) => WHY[errorCode(error) ?? ''] ?? errorText(error)

/** Joining from a pasted link: first who invited and to what, then joining. */
export const JoinByLink = () => {
	const router = useRouter()
	const [text, setText] = useState('')
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [found, setFound] = useState<{ token: string; from: string; kind: string; name: string | null } | null>(null)

	const run = async (work: () => Promise<void>) => {
		setBusy(true)
		setError(null)
		try {
			await work()
		} catch {
			setError('אין חיבור לשרת. אפשר לנסות שוב')
		}
		setBusy(false)
	}
	const look = (event: FormEvent) => {
		event.preventDefault()
		const token = tokenIn(text)
		if (!token) return setError('זה לא נראה כמו קישור הזמנה. צריך להדביק אותו שלם')
		void run(async () => {
			const res = await clientApi().invites({ token }).get()
			if (res.data) setFound({ token, ...res.data })
			else setError(why(res.error))
		})
	}
	const join = () =>
		run(async () => {
			if (!found) return
			const res = await clientApi().invites({ token: found.token }).accept.post()
			if (!res.data) return setError(why(res.error))
			toast.success(found.kind === 'household' ? 'הצטרפת לבית' : 'הצטרפת לקבוצה')
			router.push(res.data.url)
			router.refresh()
		})

	if (found)
		return (
			<div className="flex flex-col gap-4">
				<div className="flex items-center gap-3 rounded-[22px] bg-act-soft p-4">
					<Avatar name={found.from || '?'} size={48} />
					<p>
						<strong>{found.from || 'מישהו'}</strong>{' '}
						{found.kind === 'household'
							? `מזמין אותך לנהל יחד את ההוצאות של ${found.name || 'הבית'}`
							: `מזמין אותך לקבוצה ${found.name ?? ''}`}
					</p>
				</div>
				{found.kind === 'household' ? (
					<p className="text-[15px] text-mute">
						כל מה שלך פרטי עד שבוחרים אחרת. רואים יחד רק הוצאות שמסמנים כמשותפות וחשבונות שפותחים. מה שסימנת כמשותף לפני
						ההצטרפות חוזר להיות פרטי.
					</p>
				) : null}
				{error ? (
					<p role="alert" className="text-bad">
						{error}
					</p>
				) : null}
				<div className="flex gap-3">
					<Button variant="primary" className="flex-1" busy={busy} onClick={join}>
						להצטרף
					</Button>
					<Button
						className="flex-1"
						onClick={() => {
							setFound(null)
							setError(null)
						}}
					>
						קישור אחר
					</Button>
				</div>
			</div>
		)
	return (
		<form onSubmit={look} className="flex flex-col gap-4">
			<Field label="קישור ההזמנה" hint="הקישור שנשלח אליך. הוא תקף לשבוע ולאדם אחד" error={error}>
				{ids => (
					<Input
						{...ids}
						dir="ltr"
						autoComplete="off"
						autoCapitalize="none"
						spellCheck={false}
						value={text}
						onChange={event => setText(event.target.value)}
					/>
				)}
			</Field>
			<Button type="submit" variant="outline" busy={busy} disabled={!text.trim()}>
				לפתוח את ההזמנה
			</Button>
		</form>
	)
}
