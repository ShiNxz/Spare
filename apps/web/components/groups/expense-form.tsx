'use client'

import { splitByWeights, splitReceipt, sumOf, today } from 'core'
import { Check, Plus, Trash2 } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Avatar } from '@/components/art'
import { AmountInput, Button, cx, Field, IconButton, Input, Money, Segmented, Select, Sheet } from '@/components/ui'
import { useAct } from '@/lib/client'
import type { Expense, Group, GroupMember } from './types'

interface Item {
	key: number
	name: string
	price: number | null
	who: string[]
}
let keys = 0
const blank = (): Item => ({ key: ++keys, name: '', price: null, who: [] })
const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter(i => i !== id) : [...list, id])

/** Tap who is in. Everyone is one tap away. */
const Who = ({
	label,
	members,
	chosen,
	onChange,
}: {
	label: string
	members: readonly GroupMember[]
	chosen: string[]
	onChange: (ids: string[]) => void
}) => {
	const all = members.every(m => chosen.includes(m.id))
	return (
		<div role="group" aria-label={label} className="flex flex-wrap gap-2">
			<button
				type="button"
				aria-pressed={all}
				onClick={() => onChange(all ? [] : members.map(m => m.id))}
				className={cx(
					'min-h-11 rounded-full px-4 text-[15px] font-semibold',
					all ? 'bg-act text-white' : 'bg-act-soft text-act',
				)}
			>
				כולם
			</button>
			{members.map(m => {
				const on = chosen.includes(m.id)
				return (
					<button
						key={m.id}
						type="button"
						aria-pressed={on}
						onClick={() => onChange(toggle(chosen, m.id))}
						className={cx(
							'flex min-h-11 items-center gap-2 rounded-full ps-1.5 pe-3.5 text-[15px] font-medium',
							on
								? 'bg-act-soft shadow-[inset_0_0_0_2px_var(--color-act)]'
								: 'bg-white shadow-[inset_0_0_0_1.5px_var(--color-act-pale)]',
						)}
					>
						<span aria-hidden="true" className="relative">
							<Avatar name={m.name} size={30} />
							{on ? (
								<span className="absolute -bottom-1 -left-1 flex size-4 items-center justify-center rounded-full bg-act text-white">
									<Check size={11} strokeWidth={4} />
								</span>
							) : null}
						</span>
						{m.me ? 'אני' : m.name}
					</button>
				)
			})}
		</div>
	)
}

const ExpenseForm = ({ group, expense, close }: { group: Group; expense: Expense | null; close: () => void }) => {
	const { act, busy } = useAct()
	const { members } = group
	const everyone = members.map(m => m.id)
	const [name, setName] = useState(expense?.name ?? '')
	const [amount, setAmount] = useState<number | null>(expense?.amount ?? null)
	const [on, setOn] = useState(expense?.on ?? today())
	const [payerId, setPayer] = useState(expense?.payerId ?? members.find(m => m.me)?.id ?? everyone[0] ?? '')
	const [mode, setMode] = useState<'equal' | 'items'>(expense?.items ? 'items' : 'equal')
	const [who, setWho] = useState<string[]>(expense && !expense.items ? Object.keys(expense.parts) : everyone)
	const [items, setItems] = useState<Item[]>(
		expense?.items ? expense.items.map(i => ({ key: ++keys, ...i })) : [blank()],
	)
	/** Tip and service over the items, or a discount when negative. */
	const [extra, setExtra] = useState<number | null>(
		expense?.items ? expense.amount - sumOf(expense.items.map(i => i.price)) || null : null,
	)
	const [tried, setTried] = useState(false)

	const used = items.filter(i => i.name.trim() || i.price || i.who.length)
	const listed = sumOf(used.map(i => i.price ?? 0))
	const left = (amount ?? 0) - listed - (extra ?? 0)
	const ready = used.filter(i => i.price && i.who.length)
	const parts: Record<string, number> =
		mode === 'equal'
			? Object.fromEntries(
					splitByWeights(
						amount ?? 0,
						who.map(() => 1),
					).map((part, i) => [who[i] ?? '', part]),
				)
			: splitReceipt(
					sumOf(ready.map(i => i.price ?? 0)) + (ready.length ? (extra ?? 0) : 0),
					ready.map(i => ({ price: i.price ?? 0, who: i.who })),
				)

	const problem = !name.trim()
		? 'צריך לכתוב על מה הייתה ההוצאה'
		: !amount
			? 'צריך לכתוב כמה שולם'
			: !on
				? 'צריך לבחור תאריך'
				: mode === 'equal'
					? who.length
						? null
						: 'צריך לבחור מי משתתף'
					: !used.length
						? 'צריך להוסיף לפחות פריט אחד'
						: used.some(i => !i.price)
							? 'יש פריט בלי מחיר'
							: used.some(i => !i.who.length)
								? 'יש פריט שלא נבחר של מי הוא'
								: left !== 0
									? 'הפריטים עוד לא מסתכמים לסכום ששולם'
									: null

	const change = (key: number, next: Partial<Item>) =>
		setItems(now => now.map(i => (i.key === key ? { ...i, ...next } : i)))
	const save = async (event: FormEvent) => {
		event.preventDefault()
		setTried(true)
		if (problem || !amount) return
		const body = {
			name: name.trim(),
			amount,
			on,
			payerId,
			who: mode === 'equal' ? who : [],
			...(mode === 'items'
				? { items: used.map((i, n) => ({ name: i.name.trim() || `פריט ${n + 1}`, price: i.price ?? 0, who: i.who })) }
				: {}),
		}
		const saved = expense
			? await act(api => api.groups({ id: group.id }).expenses({ expenseId: expense.id }).put(body), {
					done: 'ההוצאה עודכנה',
				})
			: await act(api => api.groups({ id: group.id }).expenses.post(body), { done: 'ההוצאה נוספה' })
		if (saved) close()
	}

	return (
		<form onSubmit={save} noValidate className="flex flex-col gap-5">
			<div className="grid gap-4 sm:grid-cols-2">
				<Field label="על מה">
					{ids => (
						<Input
							{...ids}
							maxLength={80}
							placeholder="ארוחת ערב, דלק, צימר"
							value={name}
							onChange={event => setName(event.target.value)}
						/>
					)}
				</Field>
				<Field label="כמה שולם בסך הכול">{ids => <AmountInput {...ids} value={amount} onChange={setAmount} />}</Field>
				<Field label="מי שילם">
					{ids => (
						<Select {...ids} value={payerId} onChange={event => setPayer(event.target.value)}>
							{members.map(m => (
								<option key={m.id} value={m.id}>
									{m.me ? `${m.name} (אני)` : m.name}
								</option>
							))}
						</Select>
					)}
				</Field>
				<Field label="מתי">
					{ids => <Input {...ids} type="date" max={today()} value={on} onChange={event => setOn(event.target.value)} />}
				</Field>
			</div>

			<Segmented
				label="איך מחלקים"
				value={mode}
				onChange={setMode}
				options={[
					{ value: 'equal', label: 'שווה בשווה' },
					{ value: 'items', label: 'לפי מה שכל אחד לקח' },
				]}
			/>

			{mode === 'equal' ? (
				<div className="flex flex-col gap-2">
					<p className="font-semibold">בין מי מתחלקים</p>
					<Who label="בין מי מתחלקים" members={members} chosen={who} onChange={setWho} />
				</div>
			) : (
				<div className="flex flex-col gap-3">
					<p className="text-[15px] text-mute">
						מעתיקים מהחשבונית כל פריט עם המחיר, ומסמנים של מי הוא. פריט של כמה אנשים מתחלק ביניהם שווה.
					</p>
					<ol className="flex flex-col gap-3">
						{items.map((item, n) => (
							<li key={item.key} className="flex flex-col gap-3 rounded-[22px] bg-bg p-3">
								<div className="flex items-center gap-2">
									<Input
										aria-label={`שם פריט ${n + 1}`}
										placeholder={`פריט ${n + 1}`}
										maxLength={80}
										value={item.name}
										onChange={event => change(item.key, { name: event.target.value })}
										className="min-w-0 flex-1"
									/>
									<div className="w-[116px] shrink-0">
										<AmountInput
											aria-label={`מחיר פריט ${n + 1}`}
											value={item.price}
											onChange={price => change(item.key, { price })}
										/>
									</div>
									<IconButton
										label={`למחוק את פריט ${n + 1}`}
										className="-mx-1 bg-transparent text-mute"
										disabled={items.length === 1}
										onClick={() => setItems(now => now.filter(i => i.key !== item.key))}
									>
										<Trash2 size={19} />
									</IconButton>
								</div>
								<Who
									label={`של מי ${item.name || `פריט ${n + 1}`}`}
									members={members}
									chosen={item.who}
									onChange={ids => change(item.key, { who: ids })}
								/>
							</li>
						))}
					</ol>
					<Button onClick={() => setItems(now => [...now, blank()])} disabled={items.length >= 100}>
						<Plus size={19} aria-hidden="true" />
						עוד פריט
					</Button>
					{(extra ?? 0) < 0 ? (
						<div className="flex items-center justify-between gap-3 rounded-[22px] bg-good-soft px-4 py-2">
							<p>
								הנחה של <Money value={-(extra ?? 0)} exact className="font-bold" />, מתחלקת לפי מה שכל אחד לקח
							</p>
							<Button variant="quiet" size="sm" className="min-h-11" onClick={() => setExtra(null)}>
								להסיר
							</Button>
						</div>
					) : (
						<Field label="טיפ, שירות ומיסים" hint="מתחלק לפי מה שכל אחד לקח: מי שהזמין יותר משלם יותר">
							{ids => <AmountInput {...ids} value={extra} onChange={setExtra} />}
						</Field>
					)}
					{amount && listed ? (
						<div
							role="status"
							className={cx(
								'flex min-h-14 flex-wrap items-center justify-between gap-2 rounded-[20px] px-4 py-2',
								left === 0 ? 'bg-good-soft' : 'bg-warn-soft',
							)}
						>
							{left === 0 ? (
								<p className="font-semibold text-good">הכול מסתדר, הפריטים מגיעים לסכום ששולם</p>
							) : (
								<>
									<p>
										{left > 0 ? 'נשארו לחלוקה' : 'הפריטים גבוהים מהסכום ב'}{' '}
										<Money value={Math.abs(left)} exact className="font-bold" />
									</p>
									<Button
										variant="quiet"
										size="sm"
										className="min-h-11"
										onClick={() => setExtra((extra ?? 0) + left || null)}
									>
										{(extra ?? 0) + left > 0 ? 'זה הטיפ והשירות' : 'זו הנחה'}
									</Button>
								</>
							)}
						</div>
					) : null}
				</div>
			)}

			{Object.values(parts).some(Boolean) ? (
				<div className="rounded-[22px] bg-act-soft p-4">
					<h3 className="mb-1 font-bold">החלק של כל אחד</h3>
					<ul className="grid gap-x-6 sm:grid-cols-2">
						{members
							.filter(m => parts[m.id])
							.map(m => (
								<li key={m.id} className="flex min-h-9 items-center justify-between gap-3">
									{m.me ? 'אני' : m.name}
									<Money value={parts[m.id] ?? 0} exact className="font-semibold" />
								</li>
							))}
					</ul>
				</div>
			) : null}

			{tried && problem ? (
				<p role="alert" className="text-bad">
					{problem}
				</p>
			) : null}
			<Button type="submit" variant="primary" size="lg" busy={busy}>
				{expense ? 'לשמור' : 'להוסיף את ההוצאה'}
			</Button>
		</form>
	)
}

export const ExpenseSheet = ({
	open,
	onClose,
	group,
	expense = null,
}: {
	open: boolean
	onClose: () => void
	group: Group
	expense?: Expense | null
}) => (
	<Sheet open={open} onClose={onClose} title={expense ? 'עריכת הוצאה' : 'הוצאה חדשה בקבוצה'} wide>
		<ExpenseForm group={group} expense={expense} close={onClose} />
	</Sheet>
)
