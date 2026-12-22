'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { clientApi, errorCode, errorText } from '@/lib/client'
import { Button } from '../ui'

/** Joins, then goes to what was joined; someone new sets up their own account first. */
export const InviteAccept = ({ token, ready, label }: { token: string; ready: boolean; label: string }) => {
	const router = useRouter()
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const accept = async () => {
		setBusy(true)
		setError(null)
		try {
			const res = await clientApi().invites({ token }).accept.post()
			if (res.error || !res.data) {
				setBusy(false)
				return setError(
					errorCode(res.error) === 'INVALID'
						? 'ההזמנה הזו יצאה ממך. צריך לשלוח את הקישור למי שרוצים לצרף'
						: errorText(res.error),
				)
			}
			toast.success('הצטרפת')
			router.replace(ready ? res.data.url : '/onboarding')
			router.refresh()
		} catch {
			setBusy(false)
			setError('אין חיבור לשרת. אפשר לנסות שוב')
		}
	}
	return (
		<div className="flex flex-col gap-3">
			{error ? (
				<p role="alert" className="rounded-2xl bg-bad-soft px-4 py-3 text-[15px] text-bad">
					{error}
				</p>
			) : null}
			<Button variant="primary" size="lg" wide busy={busy} onClick={accept}>
				{label}
			</Button>
		</div>
	)
}
