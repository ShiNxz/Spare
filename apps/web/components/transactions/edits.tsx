'use client'

import {
	type Category,
	CATEGORIES,
	homeParts,
	INCOME_KIND_KEYS,
	INCOME_KINDS,
	SPEND_CATEGORIES,
	splitByWeights,
	sumOf,
	today,
} from 'core'
import { type ReactNode, useState } from 'react'
import { type ArtName, Avatar, Disc, INCOME_ART } from '@/components/art'
import { AmountInput, Button, cx, Field, Money, Select, Sheet, Switch } from '@/components/ui'
import { useAct } from '@/lib/client'
import type { Detail, Member } from './detail'
import { CategoryGrid } from './parts'
import { nextTime, REPEATS, type Repeat, repeatName } from './repeat'

interface EditProps {
	tx: Detail
	open: boolean
	onClose: () => void
}

const Option = ({
	art,
	title,
	hint,
	on,
	onClick,
}: {
	art: ArtName
	title: string
	hint?: string
	on: boolean
	onClick: () => void
}) => (
	<button
		type="button"
		aria-pressed={on}
		onClick={onClick}
		className={cx(
			'flex min-h-[68px] w-full items-center gap-3 rounded-[20px] px-3.5 py-2.5 text-start transition-colors',
			on ? 'bg-act-soft shadow-[inset_0_0_0_2px_var(--color-act)]' : 'bg-bg hover:bg-act-soft',
		)}
	>
		<Disc name={art} />
		<span className="min-w-0">
			<span className={cx('block font-semibold', on && 'text-act')}>{title}</span>
			{hint ? <span className="block text-sm leading-snug text-mute">{hint}</span> : null}
		</span>
	</button>
)

const CategoryForm = ({ tx, onClose }: Omit<EditProps, 'open'>) => {
	const { act, busy } = useAct()
	const [category, setCategory] = useState<Category>(tx.category)
	const [always, setAlways] = useState(true)
	return (
		<div className="flex flex-col gap-3">
			<CategoryGrid label="קטגוריה" value={category} options={SPEND_CATEGORIES} onChange={setCategory} />
			<div className="sticky bottom-0 -mb-2 border-t border-line bg-white pt-1 pb-2">
				<Switch
					checked={always}
					onChange={setAlways}
					label="לכל התנועות מהעסק הזה"
					hint="מה שכבר היה ומה שעוד יבוא, חוץ ממה ששונה ידנית"
				/>
				<Button
					variant="primary"
					wide
					className="mt-2"
					busy={busy}
					disabled={category === 'income'}
					onClick={async () => {
						if (category === 'income') return
						const done = await act(api => api.transactions({ id: tx.id }).patch({ category, always }), {
							done: `עבר אל ${CATEGORIES[category]}`,
						})
						if (done) onClose()
					}}
				>
					לשמור
				</Button>
			</div>
		</div>
	)
}
export const CategorySheet = ({ tx, open, onClose }: EditProps) => (
	<Sheet open={open} onClose={onClose} title="איזו קטגוריה">
		<CategoryForm tx={tx} onClose={onClose} />
	</Sheet>
)

export const KindSheet = ({ tx, open, onClose }: EditProps) => {
	const { act, busy } = useAct()
	const pick = async (kind: Detail['kind']) => {
		if (kind === tx.kind) return onClose()
		const done = await act(
			api =>
				api.transactions({ id: tx.id }).patch({
					kind,
					// Money back belongs to a spending category; until now this one was under income.
					...(kind === 'refund' && tx.category === 'income' ? { category: 'other' as const } : {}),
				}),
			{ done: 'הסוג עודכן' },
		)
		if (done) onClose()
	}
	const options: { kind: Detail['kind']; art: ArtName; title: string; hint: string }[] =
		tx.amount > 0
			? [
					{ kind: 'income', art: 'coins', title: 'הכנסה', hint: 'משכורת, תשלום מלקוח, קצבה או מתנה' },
					{ kind: 'refund', art: 'gift', title: 'החזר על הוצאה', hint: 'זיכוי מחנות או חבר שהחזיר. מקטין את ההוצאות' },
					{ kind: 'transfer', art: 'swap', title: 'העברה בין החשבונות שלי', hint: 'לא נספרת כהכנסה' },
				]
			: [
					{ kind: 'expense', art: 'cart', title: 'הוצאה', hint: 'נספרת בתקציב ובסיכומים' },
					{ kind: 'transfer', art: 'swap', title: 'העברה בין החשבונות שלי', hint: 'הכסף נשאר שלך, אז היא לא נספרת' },
					{
						kind: 'card_payment',
						art: 'card',
						title: 'חיוב של כרטיס אשראי',
						hint: 'הקניות בכרטיס כבר מופיעות אחת אחת, אז הוא לא נספר שוב',
					},
				]
	return (
		<Sheet open={open} onClose={onClose} title="מה זה היה">
			<div aria-busy={busy} className={cx('flex flex-col gap-2', busy && 'pointer-events-none opacity-60')}>
				{options.map(option => (
					<Option key={option.kind} {...option} on={option.kind === tx.kind} onClick={() => pick(option.kind)} />
				))}
			</div>
		</Sheet>
	)
}

export const IncomeSheet = ({ tx, open, onClose }: EditProps) => {
	const { act, busy } = useAct()
	const [always, setAlways] = useState(true)
	return (
		<Sheet open={open} onClose={onClose} title="איזו הכנסה">
			<div aria-busy={busy} className={cx('flex flex-col gap-2', busy && 'pointer-events-none opacity-60')}>
				<Switch checked={always} onChange={setAlways} label="לכל התשלומים מכאן" hint="מה שכבר היה ומה שעוד יבוא" />
				{INCOME_KIND_KEYS.map(kind => (
					<Option
						key={kind}
						art={INCOME_ART[kind]}
						title={INCOME_KINDS[kind]}
						on={tx.incomeKind === kind}
						onClick={async () => {
							const done = await act(api => api.transactions({ id: tx.id }).patch({ incomeKind: kind, always }), {
								done: 'סוג ההכנסה עודכן',
							})
							if (done) onClose()
						}}
					/>
				))}
			</div>
		</Sheet>
	)
}

const NoteForm = ({ tx, onClose }: Omit<EditProps, 'open'>) => {
	const { act, busy } = useAct()
	const [text, setText] = useState(tx.note ?? '')
	return (
		<form
			className="flex flex-col gap-4"
			onSubmit={async event => {
				event.preventDefault()
				const note = text.trim() || null
				const done = await act(api => api.transactions({ id: tx.id }).patch({ note }), {
					done: note ? 'ההערה נשמרה' : 'ההערה נמחקה',
				})
				if (done) onClose()
			}}
		>
			<Field label="הערה" hint={tx.shared ? 'התנועה משותפת, אז גם שאר הבית רואה את ההערה' : 'רק לעיניך'}>
				{ids => (
					<textarea
						{...ids}
						rows={4}
						maxLength={300}
						value={text}
						onChange={event => setText(event.target.value)}
						className="w-full resize-none rounded-[18px] border-2 border-act-pale bg-white px-4 py-3 outline-none focus:border-act"
					/>
				)}
			</Field>
			<Button type="submit" variant="primary" busy={busy}>
				לשמור
			</Button>
		</form>
	)
}
export const NoteSheet = ({ tx, open, onClose }: EditProps) => (
	<Sheet open={open} onClose={onClose} title="הערה">
		<NoteForm tx={tx} onClose={onClose} />
	</Sheet>
)

const RefundForm = ({ tx, onClose }: Omit<EditProps, 'open'>) => {
	const { act, busy } = useAct()
	const [amount, setAmount] = useState<number | null>(tx.refundExpected ?? -tx.amount)
	const send = async (refundExpected: number | null) => {
		const done = await act(api => api.transactions({ id: tx.id }).patch({ refundExpected }), {
			done: refundExpected ? 'נזכיר אם הזיכוי לא יגיע' : 'כבר לא מחכים לזיכוי',
		})
		if (done) onClose()
	}
	return (
		<form
			className="flex flex-col gap-4"
			onSubmit={event => {
				event.preventDefault()
				if (amount) void send(amount)
			}}
		>
			<p className="text-mute">החזרת מוצר או ביטול עסקה? נחפש את הכסף בתנועות ונתריע אם הוא לא חוזר.</p>
			<Field label="כמה אמור לחזור">{ids => <AmountInput {...ids} value={amount} onChange={setAmount} />}</Field>
			<Button type="submit" variant="primary" busy={busy} disabled={!amount}>
				לעקוב אחרי הזיכוי
			</Button>
			{tx.refundExpected ? (
				<Button busy={busy} onClick={() => send(null)}>
					הזיכוי הגיע או שלא מחכים לו
				</Button>
			) : null}
		</form>
	)
}
export const RefundSheet = ({ tx, open, onClose }: EditProps) => (
	<Sheet open={open} onClose={onClose} title="מחכים לזיכוי">
		<RefundForm tx={tx} onClose={onClose} />
	</Sheet>
)

const RepeatForm = ({ tx, onClose }: Omit<EditProps, 'open'>) => {
	const { act, busy } = useAct()
	const [repeat, setRepeat] = useState<Repeat>('monthly')
	const [nextOn, setNextOn] = useState(() => nextTime(tx.on, 'monthly'))
	return (
		<form
			className="flex flex-col gap-4"
			onSubmit={async event => {
				event.preventDefault()
				const done = await act(
					api =>
						api.recurring.post({
							name: tx.name.slice(0, 80),
							amount: tx.amount,
							cadence: repeat,
							nextOn,
							...(tx.categoryBy === 'user' && tx.category !== 'income' ? { category: tx.category } : {}),
						}),
					{ done: 'נוסף לקבועים' },
				)
				if (done) onClose()
			}}
		>
			<Field label="כל כמה זמן">
				{ids => (
					<Select
						{...ids}
						value={repeat}
						onChange={event => {
							const next = event.target.value as Repeat
							setRepeat(next)
							setNextOn(nextTime(tx.on, next))
						}}
					>
						{REPEATS.map(value => (
							<option key={value} value={value}>
								{repeatName(value)}
							</option>
						))}
					</Select>
				)}
			</Field>
			<Field label="הפעם הבאה">
				{ids => (
					<input
						{...ids}
						type="date"
						required
						min={today()}
						value={nextOn}
						onChange={event => setNextOn(event.target.value)}
						className="h-[54px] w-full rounded-[18px] border-2 border-act-pale bg-white px-4 outline-none focus:border-act"
					/>
				)}
			</Field>
			<Button type="submit" variant="primary" busy={busy} disabled={!nextOn}>
				להוסיף לקבועים
			</Button>
		</form>
	)
}
export const RepeatSheet = ({ tx, open, onClose }: EditProps) => (
	<Sheet open={open} onClose={onClose} title="תנועה שחוזרת">
		<RepeatForm tx={tx} onClose={onClose} />
	</Sheet>
)

/** Not split by the home's rule: set by hand, or kept as it was when someone left the home. */
export const isExact = (tx: Detail) => Object.keys(tx.parts ?? {}).length > 0

/** The same rule as the home's balance. `members`: the ones this purchase is between. */
export const sharesOf = (tx: Detail, members: readonly Member[]): Record<string, number> =>
	homeParts(
		{ payer: tx.owner.id, amount: -tx.amount, parts: tx.parts, among: tx.among ?? [] },
		members.map(m => ({ id: m.id, weight: m.percent })),
	)

const SplitForm = ({ tx, members, onClose }: Omit<EditProps, 'open'> & { members: Member[] }) => {
	const { act, busy } = useAct()
	const total = -tx.amount
	const [parts, setParts] = useState<Record<string, number>>(() => sharesOf(tx, members))
	const [house, setHouse] = useState(!isExact(tx))
	const left = total - sumOf(Object.values(parts))
	const put = (next: Record<string, number>, byHouse = false) => {
		setParts(next)
		setHouse(byHouse)
	}
	const presets: { label: string; on: boolean; run: () => void }[] = [
		{
			label: 'לפי החלוקה של הבית',
			on: house,
			run: () => put(sharesOf({ ...tx, parts: null }, members), true),
		},
		{
			label: 'שווה בשווה',
			on: false,
			run: () => {
				const equal = splitByWeights(
					total,
					members.map(() => 1),
				)
				put(Object.fromEntries(members.map((m, i) => [m.id, equal[i] ?? 0])))
			},
		},
		...members.map(member => ({
			label: member.me ? 'הכול עליי' : `הכול על ${member.name}`,
			on: false,
			run: () => put(Object.fromEntries(members.map(m => [m.id, m.id === member.id ? total : 0]))),
		})),
	]
	return (
		<form
			className="flex flex-col gap-4"
			onSubmit={async event => {
				event.preventDefault()
				if (left !== 0) return
				const done = await act(
					api => api.transactions({ id: tx.id }).patch({ shared: true, parts: house ? null : parts }),
					{ done: 'החלוקה נשמרה' },
				)
				if (done) onClose()
			}}
		>
			<p className="text-mute">
				סך הכול <Money value={total} exact className="font-semibold text-ink" />
			</p>
			<div className="flex flex-wrap gap-2">
				{presets.map(preset => (
					<button
						key={preset.label}
						type="button"
						aria-pressed={preset.on}
						onClick={preset.run}
						className={cx(
							'min-h-11 rounded-full px-3.5 text-[15px] font-medium',
							preset.on ? 'bg-act text-white' : 'bg-act-soft text-act hover:bg-track',
						)}
					>
						{preset.label}
					</button>
				))}
			</div>
			{members.map(member => (
				<div key={member.id} className="flex items-center gap-3">
					<Avatar name={member.name} index={member.index} size={44} />
					<span className="min-w-0 flex-1 truncate font-semibold">{member.me ? 'אני' : member.name}</span>
					<div className="w-40">
						<AmountInput
							aria-label={`החלק של ${member.me ? 'עצמי' : member.name}`}
							value={parts[member.id] ?? 0}
							onChange={value => {
								const mine = Math.min(value ?? 0, total)
								const other = members.find(m => m.id !== member.id)
								// Between two people the rest is always the other's.
								put({
									...parts,
									[member.id]: value ?? 0,
									...(members.length === 2 && other ? { [other.id]: total - mine } : {}),
								})
							}}
						/>
					</div>
				</div>
			))}
			{left !== 0 ? (
				<p role="alert" className="text-[15px] text-bad">
					{left > 0 ? 'נשאר עוד לחלק: ' : 'חולק יותר מדי: '}
					<Money value={Math.abs(left)} exact className="font-semibold" />
				</p>
			) : null}
			<Button type="submit" variant="primary" busy={busy} disabled={left !== 0}>
				לשמור
			</Button>
		</form>
	)
}
export const SplitSheet = ({ tx, members, open, onClose }: EditProps & { members: Member[] }) => (
	<Sheet open={open} onClose={onClose} title="איך מתחלקים">
		<SplitForm tx={tx} members={members} onClose={onClose} />
	</Sheet>
)

export const EditRow = ({ label, children, onClick }: { label: string; children: ReactNode; onClick?: () => void }) => {
	const inner = (
		<>
			<span className="shrink-0 text-mute">{label}</span>
			<span className="flex min-w-0 flex-1 items-center justify-end gap-2 text-end font-semibold">{children}</span>
		</>
	)
	const style = 'flex min-h-14 items-center gap-4 py-2'
	return onClick ? (
		// The row's rounded hover would bend the line between rows, so the line belongs to this box.
		<div>
			<button
				type="button"
				onClick={onClick}
				className={cx(style, '-mx-2 w-[calc(100%+1rem)] rounded-2xl px-2 hover:bg-bg')}
			>
				{inner}
				<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" className="shrink-0 text-act-mid">
					<path
						d="M15 5l-7 7 7 7"
						fill="none"
						stroke="currentColor"
						strokeWidth="2.4"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			</button>
		</div>
	) : (
		<div className={style}>{inner}</div>
	)
}
