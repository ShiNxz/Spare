'use client'

import { Copy, Share2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui'

export const copyText = async (text: string, done: string) => {
	try {
		await navigator.clipboard.writeText(text)
		toast.success(done)
	} catch {
		toast.error('ההעתקה נחסמה בדפדפן. אפשר לסמן את הטקסט ולהעתיק ידנית')
	}
}

const until = new Intl.DateTimeFormat('he-IL', {
	timeZone: 'Asia/Jerusalem',
	weekday: 'long',
	day: 'numeric',
	month: 'long',
})
export const untilDay = (moment: string) => until.format(new Date(moment))

/** An invitation link that was just made: shown once, since only its fingerprint is kept. */
export const ShareLink = ({ url, expiresAt, text }: { url: string; expiresAt: string; text: string }) => {
	const [canShare, setCanShare] = useState(false)
	useEffect(() => setCanShare(typeof navigator.share === 'function'), [])
	return (
		<div className="flex flex-col gap-3 rounded-[22px] bg-act-soft p-4">
			<label className="flex flex-col gap-1.5 font-semibold">
				הקישור מוכן
				<input
					readOnly
					dir="ltr"
					value={url}
					onFocus={event => event.target.select()}
					className="h-12 w-full rounded-2xl bg-white px-3.5 font-normal text-ink"
				/>
			</label>
			<div className="flex gap-2">
				<Button variant="primary" className="flex-1" onClick={() => copyText(url, 'הקישור הועתק')}>
					<Copy size={18} aria-hidden="true" />
					להעתיק
				</Button>
				{canShare ? (
					<Button
						variant="outline"
						className="flex-1"
						onClick={() => navigator.share({ text, url }).catch(() => undefined)}
					>
						<Share2 size={18} aria-hidden="true" />
						לשלוח
					</Button>
				) : null}
			</div>
			<p className="text-sm text-mute">
				בתוקף עד {untilDay(expiresAt)}, לאדם אחד. מי שמחזיק בקישור יכול להצטרף, אז כדאי לשלוח אותו רק למי שמתכוונים
				אליו.
			</p>
		</div>
	)
}
