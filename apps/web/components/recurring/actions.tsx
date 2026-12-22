'use client'

import { BellRing, Check, RotateCcw, Trash2, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type ReactNode, useState } from 'react'
import { Button, Confirm, cx, Switch } from '@/components/ui'
import { useAct } from '@/lib/client'
import type { Item } from './model'

type ItemRef = Pick<Item, 'id' | 'name'>

/** "I cancelled it": out of the forecast, and watched. */
export const CancelItem = ({
	item,
	children = 'ביטלתי את זה',
	size = 'md',
	income,
}: {
	item: ItemRef
	children?: ReactNode
	size?: 'sm' | 'md'
	income?: boolean
}) => {
	const { act, busy } = useAct()
	const [open, setOpen] = useState(false)
	return (
		<>
			<Button size={size} className={size === 'sm' ? 'min-h-11' : ''} onClick={() => setOpen(true)}>
				<BellRing size={18} aria-hidden="true" />
				{children}
			</Button>
			<Confirm
				open={open}
				onClose={() => setOpen(false)}
				busy={busy}
				title={income ? 'ההכנסה הסתיימה?' : 'לסמן כמבוטל?'}
				yes={income ? 'כן, הסתיימה' : 'כן, ביטלתי'}
				onYes={() =>
					act(api => api.recurring({ id: item.id }).patch({ status: 'ended' }), {
						done: income ? 'סומן שההכנסה הסתיימה' : 'סומן כמבוטל. אם יחייב שוב, תישלח התראה',
					}).then(done => done && setOpen(false))
				}
			>
				{income ? (
					<p>
						<bdi className="font-semibold text-ink">{item.name}</bdi> יוצא מהתחזית. אם הכסף ייכנס שוב, זה יחזור לרשימה.
					</p>
				) : (
					<>
						<p>
							<bdi className="font-semibold text-ink">{item.name}</bdi> יוצא מהתחזית, ואם יגיע ממנו עוד חיוב תישלח
							התראה.
						</p>
						<p className="mt-2">את הביטול עצמו עושים מול החברה. האפליקציה רק עוקבת.</p>
					</>
				)}
			</Confirm>
		</>
	)
}

/** One tap that sets the status, with the line that says so. */
export const SetStatus = ({
	item,
	status,
	done,
	children,
	variant = 'soft',
	icon,
	size = 'sm',
}: {
	item: ItemRef
	status: 'confirmed' | 'dismissed'
	done: string
	children: ReactNode
	variant?: 'soft' | 'primary' | 'quiet' | 'outline'
	icon?: 'check' | 'x' | 'back'
	size?: 'sm' | 'md'
}) => {
	const { act, busy } = useAct()
	const Icon = icon ? { check: Check, x: X, back: RotateCcw }[icon] : null
	return (
		<Button
			size={size}
			variant={variant}
			busy={busy}
			className={size === 'sm' ? 'min-h-11' : ''}
			onClick={() => act(api => api.recurring({ id: item.id }).patch({ status }), { done })}
		>
			{Icon && !busy ? <Icon size={18} aria-hidden="true" /> : null}
			{children}
		</Button>
	)
}

export const DeleteItem = ({ item }: { item: ItemRef }) => {
	const { act, busy } = useAct()
	const router = useRouter()
	const [open, setOpen] = useState(false)
	return (
		<>
			<Button variant="dangerSoft" onClick={() => setOpen(true)}>
				<Trash2 size={18} aria-hidden="true" />
				למחוק
			</Button>
			<Confirm
				open={open}
				onClose={() => setOpen(false)}
				busy={busy}
				danger
				title="למחוק את זה?"
				yes="למחוק"
				onYes={() =>
					// This page is gone with it, so it leaves instead of refreshing.
					act(api => api.recurring({ id: item.id }).delete(), { done: 'נמחק', refresh: false }).then(done => {
						if (!done) return
						router.replace('/recurring')
						router.refresh()
					})
				}
			>
				<p>
					<bdi className="font-semibold text-ink">{item.name}</bdi> יימחק מהרשימה ומהתחזית. אי אפשר לשחזר.
				</p>
			</Confirm>
		</>
	)
}

export const FollowBank = ({ item }: { item: ItemRef }) => {
	const { act, busy } = useAct()
	return (
		<Button
			size="sm"
			className="min-h-11 bg-white"
			busy={busy}
			onClick={() =>
				act(api => api.recurring({ id: item.id }).patch({ followBank: true }), { done: 'חזרנו לנתונים מהבנק' })
			}
		>
			לחזור לנתוני הבנק
		</Button>
	)
}

export const ShareSwitch = ({ item, household }: { item: Item; household: string }) => {
	const { act, busy } = useAct()
	return (
		<Switch
			checked={item.shared}
			disabled={busy}
			label="משותף עם הבית"
			hint={`מי שנמצא ב${household ? `"${household}"` : 'בית'} רואה את התשלום הזה ואת החיובים שלו`}
			onChange={shared =>
				act(api => api.recurring({ id: item.id }).patch({ shared }), {
					done: shared ? 'משותף עכשיו עם הבית' : 'כבר לא משותף',
				})
			}
		/>
	)
}

/** Putting money aside for a yearly payment. Switched on, the monthly part is kept out of "what is left". */
export const AsideSwitch = ({ item }: { item: ItemRef & { setAside: boolean } }) => {
	const { act, busy } = useAct()
	return (
		<Switch
			checked={item.setAside}
			disabled={busy}
			label="לשמור לזה מראש"
			hint="החלק החודשי יורד מהסכום שנשאר להוציא במסך הבית"
			onChange={setAside =>
				act(api => api.recurring({ id: item.id }).patch({ setAside }), {
					done: setAside ? 'נשמר לזה כסף כל חודש' : 'כבר לא שומרים לזה',
				})
			}
		/>
	)
}
export const AsideChip = ({ item }: { item: ItemRef & { setAside: boolean } }) => {
	const { act, busy } = useAct()
	return (
		<button
			type="button"
			aria-pressed={item.setAside}
			aria-label={`לשמור מראש בשביל ${item.name}`}
			disabled={busy}
			onClick={() =>
				act(api => api.recurring({ id: item.id }).patch({ setAside: !item.setAside }), {
					done: item.setAside ? 'כבר לא שומרים לזה' : 'נשמר לזה כסף כל חודש',
				})
			}
			className={cx(
				'inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition-colors disabled:opacity-55',
				item.setAside ? 'bg-good-soft text-good' : 'bg-act-soft text-act hover:bg-track',
			)}
		>
			{item.setAside ? <Check size={16} aria-hidden="true" /> : null}
			{item.setAside ? 'שומרים לזה' : 'לשמור מראש'}
		</button>
	)
}
