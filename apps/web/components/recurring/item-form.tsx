'use client'

import {
	addMonths,
	CADENCES,
	CATEGORIES,
	type Category,
	type Day,
	INCOME_KIND_KEYS,
	INCOME_KINDS,
	type IncomeKind,
	SPEND_CATEGORIES,
	today as todayIs,
} from 'core'
import { Pencil, Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { AmountInput, Button, Field, Input, Notice, Segmented, Select, Sheet } from '@/components/ui'
import { useAct } from '@/lib/client'
import type { Item } from './model'

const CADENCE_OPTIONS = ['monthly', 'bimonthly', 'quarterly', 'yearly', 'weekly'] as const
type FormCadence = (typeof CADENCE_OPTIONS)[number]

/** Adding one the bank does not know, or changing one. Only what was changed is sent. */
const ItemForm = ({ item, cadence: first, onDone }: { item?: Item; cadence?: FormCadence; onDone: () => void }) => {
	const { act, busy } = useAct()
	const today = todayIs()
	const plan = item?.cadence === 'installments'
	const [way, setWay] = useState<'out' | 'in'>(item && item.amount > 0 ? 'in' : 'out')
	const [name, setName] = useState(item?.name ?? '')
	const [amount, setAmount] = useState<number | null>(item ? Math.abs(item.amount) : null)
	const [cadence, setCadence] = useState<FormCadence>(
		item && item.cadence !== 'installments' ? item.cadence : (first ?? 'monthly'),
	)
	const [nextOn, setNextOn] = useState<Day>(item?.nextOn ?? '')
	const [endsOn, setEndsOn] = useState<Day>(item?.endsOn ?? '')
	const [category, setCategory] = useState<Category | ''>(item && item.amount < 0 ? item.category : '')
	const [incomeKind, setIncomeKind] = useState<IncomeKind | ''>(item?.incomeKind ?? '')
	const [tried, setTried] = useState(false)

	const errors = {
		name: name.trim() ? null : 'צריך לתת שם',
		amount: amount ? null : 'צריך לכתוב סכום',
		nextOn: !nextOn
			? 'צריך לבחור תאריך'
			: nextOn < today && nextOn !== item?.nextOn
				? 'צריך לבחור תאריך מהיום והלאה'
				: null,
		endsOn: endsOn && nextOn && endsOn < nextOn ? 'הסיום צריך להיות אחרי התאריך הבא' : null,
	}
	const invalid = plan ? Boolean(errors.name) : Object.values(errors).some(Boolean)

	const save = async (event: FormEvent) => {
		event.preventDefault()
		setTried(true)
		if (invalid || amount === null) return
		if (!item) {
			const added = await act(
				api =>
					api.recurring.post({
						name: name.trim(),
						amount: way === 'out' ? -amount : amount,
						cadence,
						nextOn,
						...(way === 'out' && category && category !== 'income' ? { category } : {}),
						endsOn: endsOn || null,
						...(way === 'in' && incomeKind ? { incomeKind } : {}),
					}),
				{ done: way === 'out' ? 'התשלום נוסף' : 'ההכנסה נוספה' },
			)
			if (added) onDone()
			return
		}
		if (way === 'in' && incomeKind && incomeKind !== item.incomeKind) {
			const taught = await act(api => api.payers.post({ merchantKey: item.merchantKey, incomeKind }))
			if (!taught) return
		}
		const change = {
			...(name.trim() === item.name ? {} : { name: name.trim() }),
			...(way === 'out' && category && category !== item.category && category !== 'income' ? { category } : {}),
			...(plan || amount === Math.abs(item.amount) ? {} : { amount }),
			...(plan || cadence === item.cadence ? {} : { cadence }),
			...(plan || nextOn === item.nextOn ? {} : { nextOn }),
			...(plan || endsOn === (item.endsOn ?? '') ? {} : { endsOn: endsOn || null }),
		}
		if (Object.keys(change).length) {
			const saved = await act(api => api.recurring({ id: item.id }).patch(change), { done: 'השינויים נשמרו' })
			if (!saved) return
		}
		onDone()
	}

	return (
		<form onSubmit={save} noValidate className="flex flex-col gap-4">
			{item ? null : (
				<Segmented
					label="סוג"
					value={way}
					onChange={setWay}
					options={[
						{ value: 'out', label: 'יוצא' },
						{ value: 'in', label: 'נכנס' },
					]}
				/>
			)}
			<Field label="שם" error={tried ? errors.name : null}>
				{ids => (
					<Input
						{...ids}
						value={name}
						maxLength={80}
						autoComplete="off"
						placeholder={item ? undefined : way === 'out' ? 'למשל שכר דירה במזומן' : 'למשל שכר דירה מדייר'}
						onChange={event => setName(event.target.value)}
					/>
				)}
			</Field>
			{plan ? null : (
				<>
					<div className="grid grid-cols-2 gap-3">
						<Field label="סכום" error={tried ? errors.amount : null}>
							{ids => <AmountInput {...ids} value={amount} onChange={setAmount} />}
						</Field>
						<Field label="כל כמה זמן">
							{ids => (
								<Select {...ids} value={cadence} onChange={event => setCadence(event.target.value as FormCadence)}>
									{CADENCE_OPTIONS.map(key => (
										<option key={key} value={key}>
											{CADENCES[key]}
										</option>
									))}
								</Select>
							)}
						</Field>
					</div>
					<div className="grid gap-4 sm:grid-cols-2 sm:gap-3">
						<Field label="התאריך הבא" error={tried ? errors.nextOn : null}>
							{ids => (
								<Input
									{...ids}
									type="date"
									value={nextOn}
									min={item && item.nextOn < today ? item.nextOn : today}
									onChange={event => setNextOn(event.target.value)}
								/>
							)}
						</Field>
						<Field label="מתי זה נגמר" hint="לא חובה" error={tried ? errors.endsOn : null}>
							{ids => (
								<Input
									{...ids}
									type="date"
									value={endsOn}
									min={nextOn || today}
									max={addMonths(today, 600)}
									onChange={event => setEndsOn(event.target.value)}
								/>
							)}
						</Field>
					</div>
				</>
			)}
			{way === 'out' ? (
				<Field label="קטגוריה" hint={item && !item.typed ? 'השינוי חל על כל החיובים מהמקום הזה' : undefined}>
					{ids => (
						<Select {...ids} value={category} onChange={event => setCategory(event.target.value as Category)}>
							{item ? null : <option value="">לפי השם</option>}
							{SPEND_CATEGORIES.map(key => (
								<option key={key} value={key}>
									{CATEGORIES[key]}
								</option>
							))}
						</Select>
					)}
				</Field>
			) : (
				<Field label="סוג ההכנסה">
					{ids => (
						<Select {...ids} value={incomeKind} onChange={event => setIncomeKind(event.target.value as IncomeKind)}>
							{incomeKind ? null : <option value="">לבחור סוג</option>}
							{INCOME_KIND_KEYS.map(key => (
								<option key={key} value={key}>
									{INCOME_KINDS[key]}
								</option>
							))}
						</Select>
					)}
				</Field>
			)}
			{plan ? (
				<Notice>הסכום והתאריכים מגיעים מחברת האשראי, ולכן אי אפשר לשנות אותם כאן.</Notice>
			) : item && !item.typed && !item.manual ? (
				<p className="text-sm text-mute">
					אם משנים סכום, תדירות או תאריך, מה שכתוב כאן קובע גם כשבבנק רואים משהו אחר. אפשר לחזור לנתוני הבנק בכל רגע.
				</p>
			) : null}
			<Button type="submit" variant="primary" size="lg" wide busy={busy}>
				{item ? 'לשמור' : 'להוסיף'}
			</Button>
		</form>
	)
}

export const AddItem = ({ cadence, text }: { cadence?: FormCadence; text?: string }) => {
	const [open, setOpen] = useState(false)
	return (
		<>
			{text ? (
				<Button variant="primary" onClick={() => setOpen(true)}>
					<Plus size={20} aria-hidden="true" />
					{text}
				</Button>
			) : (
				<button
					type="button"
					aria-label="הוספת תשלום קבוע"
					onClick={() => setOpen(true)}
					className="flex size-[46px] items-center justify-center gap-2 rounded-full bg-white font-semibold text-act transition-colors hover:bg-act-soft lg:w-auto lg:px-5"
				>
					<Plus size={24} aria-hidden="true" />
					<span className="hidden lg:inline">הוספה ידנית</span>
				</button>
			)}
			<Sheet open={open} onClose={() => setOpen(false)} title="תשלום או הכנסה קבועים">
				<ItemForm cadence={cadence} onDone={() => setOpen(false)} />
			</Sheet>
		</>
	)
}

export const EditItem = ({ item }: { item: Item }) => {
	const [open, setOpen] = useState(false)
	return (
		<>
			<Button size="sm" className="min-h-11" onClick={() => setOpen(true)}>
				<Pencil size={18} aria-hidden="true" />
				עריכה
			</Button>
			<Sheet open={open} onClose={() => setOpen(false)} title="עריכה">
				<ItemForm item={item} onDone={() => setOpen(false)} />
			</Sheet>
		</>
	)
}
