'use client'
import { Check, Copy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button, Sheet, Switch } from '@/components/ui'
import { useAct } from '@/lib/client'

/** Read once it is opened. A question stays open until it is answered. */
export const Opened = ({ id }: { id: string }) => {
	const { act } = useAct()
	const sent = useRef('')
	useEffect(() => {
		if (sent.current === id) return
		sent.current = id
		void act(api => api.alerts({ id }).read.post())
	}, [act, id])
	return null
}

export const ReadAll = () => {
	const { act, busy } = useAct()
	return (
		<Button
			size="sm"
			variant="quiet"
			busy={busy}
			className="min-h-11"
			onClick={() => act(api => api.alerts.read.post(), { done: 'הכול סומן כנקרא' })}
		>
			לסמן הכול כנקרא
		</Button>
	)
}

/** "It is fine": closes the question. */
export const Fine = ({
	id,
	children,
	primary,
	done,
}: {
	id: string
	children: string
	primary?: boolean
	done: string
}) => {
	const { act, busy } = useAct()
	return (
		<Button
			wide
			variant={primary ? 'primary' : 'soft'}
			busy={busy}
			onClick={() => act(api => api.alerts({ id }).handled.post(), { done })}
		>
			{children}
		</Button>
	)
}

type Answer = 'confirmed' | 'dismissed' | 'ended'
export const RecurringAnswer = ({
	id,
	recurringId,
	status,
	children,
	primary,
	done,
}: {
	id: string
	recurringId: string
	status: Answer
	children: string
	primary?: boolean
	done: string
}) => {
	const { act, busy } = useAct()
	return (
		<Button
			wide
			variant={primary ? 'primary' : 'soft'}
			busy={busy}
			onClick={async () => {
				const saved = await act(api => api.recurring({ id: recurringId }).patch({ status }), { refresh: false })
				if (saved) await act(api => api.alerts({ id }).handled.post(), { done })
			}}
		>
			{children}
		</Button>
	)
}

/** Waiting for money back: the app watches for it, and says when two weeks pass without it. */
export const WatchRefund = ({ id, txId, amount }: { id: string; txId: string; amount: number }) => {
	const { act, busy } = useAct()
	return (
		<Button
			wide
			busy={busy}
			onClick={async () => {
				const saved = await act(api => api.transactions({ id: txId }).patch({ refundExpected: amount }), {
					refresh: false,
				})
				if (saved) await act(api => api.alerts({ id }).handled.post(), { done: 'נעקוב, ונתריע אם הזיכוי לא מגיע' })
			}}
		>
			לעקוב שהכסף חוזר
		</Button>
	)
}
export const RefundArrived = ({ id, txId }: { id: string; txId: string }) => {
	const { act, busy } = useAct()
	return (
		<Button
			wide
			variant="primary"
			busy={busy}
			onClick={async () => {
				const saved = await act(api => api.transactions({ id: txId }).patch({ refundExpected: null }), {
					refresh: false,
				})
				if (saved) await act(api => api.alerts({ id }).handled.post(), { done: 'סומן שהכסף חזר' })
			}}
		>
			הכסף חזר
		</Button>
	)
}

export const SetAside = ({ recurringId, on }: { recurringId: string; on: boolean }) => {
	const { act, busy } = useAct()
	return (
		<Switch
			checked={on}
			disabled={busy}
			label="לשמור לזה מראש בכל שנה"
			hint="הסכום מתחלק על החודשים ויורד ממה שפנוי"
			onChange={setAside => act(api => api.recurring({ id: recurringId }).patch({ setAside }), { done: 'נשמר' })}
		/>
	)
}

/** A ready letter to the bank or the card company. The app sends nothing: it is copied and sent by the person. */
export const Letter = ({
	label,
	title,
	text,
	primary,
}: {
	label: string
	title: string
	text: string
	primary?: boolean
}) => {
	const [open, setOpen] = useState(false)
	const [value, setValue] = useState(text)
	const [copied, setCopied] = useState(false)
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(value)
			setCopied(true)
			toast.success('הטקסט הועתק')
		} catch {
			toast.error('ההעתקה לא הצליחה. אפשר לסמן את הטקסט ולהעתיק ידנית')
		}
	}
	return (
		<>
			<Button
				wide
				variant={primary ? 'primary' : 'soft'}
				onClick={() => {
					setValue(text)
					setCopied(false)
					setOpen(true)
				}}
			>
				{label}
			</Button>
			<Sheet open={open} onClose={() => setOpen(false)} title={title}>
				<div className="flex flex-col gap-3">
					<p className="text-mute">אפשר לשנות את הטקסט, להעתיק, ולשלוח בצ׳אט או בטופס הפנייה. מכאן לא נשלח כלום.</p>
					<textarea
						aria-label="נוסח הפנייה"
						value={value}
						rows={9}
						maxLength={2000}
						onChange={event => {
							setValue(event.target.value)
							setCopied(false)
						}}
						className="amount w-full resize-y rounded-[18px] border-2 border-act-pale bg-white p-4 leading-relaxed outline-none focus:border-act focus:[filter:none]"
					/>
					<Button variant="primary" size="lg" wide onClick={copy}>
						{copied ? <Check size={20} aria-hidden="true" /> : <Copy size={20} aria-hidden="true" />}
						{copied ? 'הועתק' : 'להעתיק'}
					</Button>
				</div>
			</Sheet>
		</>
	)
}
