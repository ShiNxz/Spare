'use client'

import {
	addDays,
	CATEGORIES,
	type Category,
	categorize,
	INCOME_KIND_KEYS,
	INCOME_KINDS,
	type IncomeKind,
	SPEND_CATEGORIES,
	today,
} from 'core'
import { ChevronDown } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { clientApi, useAct } from '@/lib/client'
import { dayMonth, fullDay } from '@/lib/format'
import { INCOME_ART, Disc } from './art'
import { useMe } from './me'
import { accountLabel } from './transactions/filters'
import { CategoryGrid } from './transactions/parts'
import { nextTime, REPEATS, type Repeat, repeatName } from './transactions/repeat'
import { AmountInput, Button, Chip, cx, Field, Input, Segmented, Select, Sheet, Switch } from './ui'

type Spend = (typeof SPEND_CATEGORIES)[number]
interface Known {
	name: string
	category: Category
	incomeKind: IncomeKind | null
	income: boolean
}
interface Draft {
	side: 'out' | 'in'
	amount: number | null
	name: string
	category: Spend | null
	/** The category was picked by hand: a new name does not change it, and only then is it sent. */
	picked: boolean
	incomeKind: IncomeKind | null
	pickedKind: boolean
	on: string
	account: string
	/** Null until the switch is touched. */
	shared: boolean | null
	repeat: Repeat | ''
	note: string
}
const blank = (): Draft => ({
	side: 'out',
	amount: null,
	name: '',
	category: null,
	picked: false,
	incomeKind: null,
	pickedKind: false,
	on: today(),
	account: '',
	shared: null,
	repeat: '',
	note: '',
})

const FIRST: Spend[] = ['groceries', 'eating', 'transport', 'shopping', 'leisure', 'home', 'health', 'kids']

const knownOf = (
	rows: readonly { name: string; category: Category; kind: string; incomeKind: IncomeKind | null }[],
): Known[] => {
	const all = new Map<string, Known>()
	for (const row of rows)
		if ((row.kind === 'expense' || row.kind === 'income') && !all.has(row.name))
			all.set(row.name, {
				name: row.name,
				category: row.category,
				incomeKind: row.incomeKind,
				income: row.kind === 'income',
			})
	return [...all.values()]
}

const Form = ({
	draft,
	set,
	onSaved,
}: {
	draft: Draft
	set: (change: Partial<Draft>) => void
	onSaved: () => void
}) => {
	const { me } = useMe()
	const { act, busy } = useAct()
	const [recent, setRecent] = useState<Known[]>([])
	const [found, setFound] = useState<Known[]>([])
	const [accounts, setAccounts] = useState<{ id: string; name: string; number: string | null }[]>([])
	const [all, setAll] = useState(false)
	const [details, setDetails] = useState(draft.repeat !== '' || draft.note !== '' || draft.account !== '')
	const [missing, setMissing] = useState(false)
	const amount = useRef<HTMLDivElement>(null)
	const income = draft.side === 'in'
	const now = today()

	useEffect(() => {
		// After the dialog opened: opening it moves the focus to its close button.
		const timer = setTimeout(() => amount.current?.querySelector('input')?.focus(), 30)
		// An app left open overnight: an empty form starts on today, not on the day it was made.
		if (!draft.amount && !draft.name) set({ on: today() })
		let gone = false
		const api = clientApi()
		void Promise.all([api.transactions.get({ query: {} }), api.accounts.get()])
			.then(([txs, list]) => {
				if (gone) return
				if (txs.data) setRecent(knownOf(txs.data.rows))
				if (list.data) setAccounts(list.data.filter(a => !a.connectionId && !a.demo && a.kind !== 'card' && a.name))
			})
			.catch(() => undefined)
		return () => {
			gone = true
			clearTimeout(timer)
		}
		// Once, when the form opens.
	}, [])
	const typed = draft.name.trim()
	useEffect(() => {
		if (typed.length < 2) {
			setFound([])
			return
		}
		let gone = false
		const timer = setTimeout(
			() =>
				void clientApi()
					.transactions.get({ query: { q: typed } })
					.then(res => {
						if (!gone && res.data) setFound(knownOf(res.data.rows.filter(row => row.name.includes(typed))))
					})
					.catch(() => undefined),
			250,
		)
		return () => {
			gone = true
			clearTimeout(timer)
		}
	}, [typed])

	const guess = (
		name: string,
		from = [...found, ...recent].find(k => !k.income && k.name === name.trim()),
		keep = draft.picked,
	): Partial<Draft> => {
		if (keep) return {}
		if (from?.category && from.category !== 'income') return { category: from.category, picked: false }
		const auto = name.trim().length > 1 ? categorize(name, -1) : 'other'
		return { category: auto === 'other' || auto === 'income' ? null : auto, picked: false }
	}
	const suggestions = (typed.length > 1 ? found : recent)
		.filter(item => item.income === income && item.name !== typed && item.name.length <= 80)
		.slice(0, typed.length > 1 ? 5 : 6)
	const shown = all
		? SPEND_CATEGORIES
		: draft.category && !FIRST.includes(draft.category)
			? [draft.category, ...FIRST.slice(0, 7)]
			: FIRST

	const save = async () => {
		if (!draft.amount) {
			setMissing(true)
			amount.current?.querySelector('input')?.focus()
			return
		}
		const name =
			typed ||
			(income
				? draft.incomeKind
					? INCOME_KINDS[draft.incomeKind]
					: 'הכנסה'
				: draft.category
					? CATEGORIES[draft.category]
					: 'הוצאה')
		const signed = income ? draft.amount : -draft.amount
		const saved = await act(
			api =>
				api.transactions.post({
					name,
					amount: signed,
					on: draft.on,
					// Only what was chosen: the server fills in the rest the way it was shown here.
					...(!income && draft.picked && draft.category ? { category: draft.category } : {}),
					...(income && draft.pickedKind && draft.incomeKind ? { incomeKind: draft.incomeKind } : {}),
					...(draft.account ? { account: draft.account } : {}),
					...(me.household && !income && draft.shared !== null ? { shared: draft.shared } : {}),
					...(draft.note.trim() ? { note: draft.note.trim() } : {}),
				}),
			{ refresh: !draft.repeat },
		)
		if (!saved) return
		if (draft.repeat) {
			const { repeat } = draft
			const regular = await act(api =>
				api.recurring.post({
					name,
					amount: signed,
					cadence: repeat,
					nextOn: nextTime(draft.on, repeat),
					...(!income && draft.picked && draft.category ? { category: draft.category } : {}),
					...(income && draft.pickedKind && draft.incomeKind ? { incomeKind: draft.incomeKind } : {}),
				}),
			)
			// The money itself is saved, so the form must not stay open and invite saving it twice.
			if (!regular) toast.warning('התנועה נשמרה, אבל החזרה לא. אפשר להוסיף אותה במסך הקבועים')
			else toast.success(income ? 'ההכנסה נוספה ותחזור' : 'ההוצאה נוספה ותחזור')
		} else toast.success(income ? 'ההכנסה נוספה' : 'ההוצאה נוספה')
		if (saved.same) toast('יש בבנק תשלום דומה. במסך הבית אפשר לענות אם זה אותו תשלום')
		onSaved()
	}

	return (
		<form
			className="flex flex-col gap-4"
			onSubmit={event => {
				event.preventDefault()
				void save()
			}}
		>
			<Segmented
				label="הוצאה או הכנסה"
				value={draft.side}
				options={[
					{ value: 'out', label: 'הוצאה' },
					{ value: 'in', label: 'הכנסה' },
				]}
				onChange={side => set({ side })}
			/>
			<div ref={amount}>
				<Field label="כמה" error={missing && !draft.amount ? 'צריך לכתוב סכום' : null}>
					{ids => (
						<AmountInput
							{...ids}
							value={draft.amount}
							onChange={value => set({ amount: value })}
							placeholder="0"
							maxLength={10}
							enterKeyHint="next"
							className={cx('!h-[76px] !pr-10 text-center !text-[40px] !font-bold', income && 'text-good')}
						/>
					)}
				</Field>
			</div>
			<div className="flex flex-col gap-2">
				<Field label={income ? 'ממי' : 'איפה או על מה'}>
					{ids => (
						<Input
							{...ids}
							value={draft.name}
							maxLength={80}
							autoComplete="off"
							placeholder={income ? 'למשל: מתנה מסבתא' : 'למשל: פלאפל בשוק'}
							onChange={event => {
								const name = event.target.value
								set({
									name,
									...(income ? {} : guess(name)),
								})
							}}
						/>
					)}
				</Field>
				{suggestions.length ? (
					<div
						role="group"
						aria-label="הצעות ממה שכבר היה"
						className="-mx-5 flex gap-2 overflow-x-auto px-5 py-0.5 [scrollbar-width:none]"
					>
						{suggestions.map(item => (
							<Chip
								key={item.name}
								onClick={() =>
									set({
										name: item.name,
										...(income ? (draft.pickedKind ? {} : { incomeKind: item.incomeKind }) : guess(item.name, item)),
									})
								}
								className="max-w-52 shrink-0"
							>
								<bdi className="truncate">{item.name}</bdi>
							</Chip>
						))}
					</div>
				) : null}
			</div>

			{income ? (
				<div role="group" aria-label="סוג ההכנסה" className="grid grid-cols-2 gap-2">
					{INCOME_KIND_KEYS.map(kind => (
						<button
							key={kind}
							type="button"
							aria-pressed={draft.incomeKind === kind}
							onClick={() =>
								set(
									draft.pickedKind && draft.incomeKind === kind
										? { incomeKind: null, pickedKind: false }
										: { incomeKind: kind, pickedKind: true },
								)
							}
							className={cx(
								'flex min-h-16 items-center gap-2.5 rounded-2xl px-3 text-start text-[15px] leading-tight transition-colors',
								draft.incomeKind === kind
									? 'bg-act-soft font-bold text-act shadow-[inset_0_0_0_2px_var(--color-act)]'
									: 'bg-bg hover:bg-act-soft',
							)}
						>
							<Disc name={INCOME_ART[kind]} size={40} />
							{INCOME_KINDS[kind]}
						</button>
					))}
				</div>
			) : (
				<div>
					<CategoryGrid
						label="קטגוריה"
						value={draft.category}
						options={shown}
						onChange={category =>
							category !== 'income' &&
							// A second tap goes back to the app's own guess.
							set(
								draft.picked && draft.category === category
									? guess(draft.name, undefined, false)
									: { category, picked: true },
							)
						}
					/>
					<button
						type="button"
						aria-expanded={all}
						onClick={() => setAll(v => !v)}
						className="mt-1 min-h-11 w-full text-[15px] font-semibold text-act"
					>
						{all ? 'להציג פחות' : 'כל הקטגוריות'}
					</button>
				</div>
			)}

			<div role="group" aria-label="מתי" className="flex flex-wrap items-center gap-2">
				<Chip on={draft.on === now} onClick={() => set({ on: now })}>
					היום
				</Chip>
				<Chip on={draft.on === addDays(now, -1)} onClick={() => set({ on: addDays(now, -1) })}>
					אתמול
				</Chip>
				<input
					type="date"
					aria-label="תאריך אחר"
					value={draft.on}
					max={now}
					min={addDays(now, -365 * 3)}
					onChange={event => event.target.value && event.target.value <= now && set({ on: event.target.value })}
					className={cx(
						'min-h-11 flex-1 rounded-full bg-white px-3.5 text-[15px] shadow-[inset_0_0_0_1.5px_var(--color-act-pale)]',
						draft.on < addDays(now, -1) && 'bg-act-soft font-semibold text-act',
					)}
				/>
			</div>

			{me.household && !income ? (
				<Switch
					checked={draft.shared ?? false}
					onChange={shared => set({ shared })}
					label="הוצאה משותפת"
					hint="תופיע אצל כולם בבית ותתחלק"
				/>
			) : null}

			<div>
				<button
					type="button"
					aria-expanded={details}
					onClick={() => setDetails(v => !v)}
					className="flex min-h-11 items-center gap-1.5 font-semibold text-act"
				>
					חזרה, חשבון והערה
					<ChevronDown size={18} aria-hidden="true" className={cx('transition-transform', details && 'rotate-180')} />
				</button>
				{details ? (
					<div className="mt-2 flex flex-col gap-4">
						<Field
							label="חוזר בקביעות"
							hint={
								draft.repeat
									? `הפעם הבאה: ${(draft.repeat === 'yearly' ? fullDay : dayMonth)(nextTime(draft.on, draft.repeat))}`
									: undefined
							}
						>
							{ids => (
								<Select
									{...ids}
									value={draft.repeat}
									onChange={event => set({ repeat: event.target.value as Repeat | '' })}
								>
									<option value="">רק הפעם</option>
									{REPEATS.map(repeat => (
										<option key={repeat} value={repeat}>
											{repeatName(repeat)}
										</option>
									))}
								</Select>
							)}
						</Field>
						<Field label="מאיזה כסף" hint="מה שיורד בכרטיס או בבנק מחובר מגיע לבד, ואין צורך להוסיף אותו כאן">
							{ids => (
								<Select {...ids} value={draft.account} onChange={event => set({ account: event.target.value })}>
									<option value="">מזומן</option>
									{accounts
										.filter(account => account.name !== 'מזומן')
										.map(account => (
											<option key={account.id} value={account.id}>
												{accountLabel(account)}
											</option>
										))}
								</Select>
							)}
						</Field>
						<Field label="הערה">
							{ids => (
								<Input
									{...ids}
									value={draft.note}
									maxLength={300}
									autoComplete="off"
									onChange={event => set({ note: event.target.value })}
								/>
							)}
						</Field>
					</div>
				) : null}
			</div>

			<div className="sticky bottom-0 -mb-2 bg-white py-2">
				<Button type="submit" variant="primary" size="lg" wide busy={busy}>
					{income ? 'להוסיף הכנסה' : 'להוסיף הוצאה'}
				</Button>
			</div>
		</form>
	)
}

/**
 * Cash and anything the bank does not know. What was typed stays here until it is saved, also when saving fails or the
 * sheet is closed by mistake.
 */
export const AddTransaction = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
	const [draft, setDraft] = useState(blank)
	return (
		<Sheet open={open} onClose={onClose} title={draft.side === 'in' ? 'הכנסה חדשה' : 'הוצאה חדשה'}>
			<Form
				draft={draft}
				set={change => setDraft(now => ({ ...now, ...change }))}
				onSaved={() => {
					setDraft(blank())
					onClose()
				}}
			/>
		</Sheet>
	)
}
