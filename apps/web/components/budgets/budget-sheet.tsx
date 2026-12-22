'use client'

import { CATEGORIES, type Category } from 'core'
import { type FormEvent, useState } from 'react'
import { useAct } from '@/lib/client'
import { Disc, CATEGORY_ART } from '../art'
import { AmountInput, Button, Chip, Field, Money, Select, Sheet, Switch } from '../ui'
import { type BudgetLine, type Month, putBudget, spentIn } from './model'
import { MonthBars } from './month-bars'

export interface BudgetTarget {
	/** The budget being changed; none for a new one. */
	line?: BudgetLine
	category?: Category
}

const Form = ({
	target,
	free,
	usual,
	months,
	onClose,
	onRemove,
}: {
	target: BudgetTarget
	free: readonly Category[]
	usual: Record<string, number>
	months: readonly Month[]
	onClose: () => void
	onRemove: (line: BudgetLine) => void
}) => {
	const { line } = target
	const { act, busy } = useAct()
	const [category, setCategory] = useState<Category | ''>(line?.category ?? target.category ?? '')
	const [amount, setAmount] = useState<number | null>(line?.amount ?? (category ? (usual[category] ?? null) : null))
	const [rollover, setRollover] = useState(line?.rollover ?? false)
	const [error, setError] = useState<{ category?: string; amount?: string }>({})
	const suggested = category ? usual[category] : undefined
	const save = async (event: FormEvent) => {
		event.preventDefault()
		if (!category) return setError({ category: 'צריך לבחור קטגוריה' })
		if (!amount) return setError({ amount: 'צריך לכתוב סכום גדול מאפס' })
		const saved = await act(api => putBudget(api, category, amount, rollover), {
			done: line ? 'התקציב עודכן' : 'התקציב נוסף',
		})
		if (saved) onClose()
	}
	return (
		<form onSubmit={save} noValidate className="flex flex-col gap-5">
			{line || target.category ? (
				<div className="flex items-center gap-3">
					<Disc name={CATEGORY_ART[category as Category]} size={52} />
					<p className="text-lg font-bold">{CATEGORIES[category as Category]}</p>
				</div>
			) : (
				<Field label="קטגוריה" error={error.category}>
					{ids => (
						<Select
							{...ids}
							value={category}
							onChange={event => {
								const next = event.target.value as Category
								setCategory(next)
								setAmount(usual[next] ?? null)
								setError({})
							}}
						>
							<option value="" disabled>
								לבחור קטגוריה
							</option>
							{free.map(key => (
								<option key={key} value={key}>
									{CATEGORIES[key]}
								</option>
							))}
						</Select>
					)}
				</Field>
			)}
			<Field label="כמה לחודש" error={error.amount}>
				{ids => (
					<AmountInput
						{...ids}
						value={amount}
						onChange={value => {
							setAmount(value)
							setError({})
						}}
						placeholder="0"
					/>
				)}
			</Field>
			{suggested ? (
				<div className="-mt-2 flex flex-wrap items-center gap-2 text-[15px] text-mute">
					<span>בחודש רגיל יוצאים בערך</span>
					<Chip on={amount === suggested} onClick={() => setAmount(suggested)}>
						<Money value={suggested} />
					</Chip>
				</div>
			) : null}
			{category && months.some(month => spentIn(month, category) > 0) ? (
				<div className="rounded-[22px] bg-bg p-4">
					<p className="mb-3 text-[15px] font-semibold">כמה יצא בכל חודש</p>
					<MonthBars
						months={months}
						mark={amount ?? 0}
						height={92}
						label={`ההוצאות על ${CATEGORIES[category]} בחודשים האחרונים, מול התקציב`}
						parts={month => {
							const value = spentIn(month, category)
							return [
								{
									name: 'spent',
									value,
									color: amount && value > amount ? 'var(--color-bad-fill)' : 'var(--color-act-mid)',
								},
							]
						}}
					/>
				</div>
			) : null}
			<Switch
				checked={rollover}
				onChange={setRollover}
				label="להעביר את מה שנשאר לחודש הבא"
				hint="מה שלא יצא החודש מתווסף לתקציב של החודש הבא. חריגה לא עוברת."
			/>
			<div className="flex gap-3">
				<Button type="submit" variant="primary" busy={busy} className="flex-1">
					לשמור
				</Button>
				{line ? (
					<Button variant="dangerSoft" onClick={() => onRemove(line)}>
						להסיר
					</Button>
				) : null}
			</div>
		</form>
	)
}

export const BudgetSheet = ({
	target,
	onClose,
	...rest
}: { target: BudgetTarget | null } & Omit<Parameters<typeof Form>[0], 'target'>) => (
	<Sheet open={target !== null} onClose={onClose} title={target?.line ? 'עריכת תקציב' : 'תקציב חדש'}>
		{target ? <Form target={target} onClose={onClose} {...rest} /> : null}
	</Sheet>
)
