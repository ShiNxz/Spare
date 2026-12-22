'use client'

import { INCOME_KIND_KEYS, INCOME_KINDS, SPEND_CATEGORIES } from 'core'
import { useEffect, useState } from 'react'
import { Field, Input, Select } from '@/components/ui'
import { monthYear } from '@/lib/format'
import { categoryName, type Filter, SHOWS, type Show } from './filter'

export interface AccountOption {
	id: string
	name: string
	number: string | null
}
export const accountLabel = (account: { name: string; number: string | null }) =>
	account.number ? `${account.name} ${account.number.slice(-4)}` : account.name

/** Whole shekels, sent when the person leaves the field or stops typing. */
const Shekels = ({
	id,
	value,
	onChange,
	placeholder,
	label,
}: {
	id?: string
	value: number | null
	onChange: (value: number | null) => void
	placeholder: string
	label: string
}) => {
	const [text, setText] = useState(value === null ? '' : String(value))
	useEffect(() => setText(value === null ? '' : String(value)), [value])
	useEffect(() => {
		const next = text === '' ? null : Number(text)
		if (next === value) return
		const timer = setTimeout(() => onChange(next), 600)
		return () => clearTimeout(timer)
	}, [text, value, onChange])
	return (
		<Input
			id={id}
			aria-label={label}
			inputMode="numeric"
			autoComplete="off"
			placeholder={placeholder}
			value={text}
			onChange={event => setText(event.target.value.replace(/\D/g, '').slice(0, 7).replace(/^0+/, ''))}
			className="h-12 min-w-0 tabular-nums"
		/>
	)
}

/** Every filter in one place: the side card on a computer, the sheet on a phone. Each change applies at once. */
export const FilterFields = ({
	filter,
	months,
	accounts,
	onChange,
}: {
	filter: Filter
	months: string[]
	accounts: AccountOption[]
	onChange: (change: Partial<Filter>) => void
}) => {
	const [setMin] = useState(() => (min: number | null) => onChange({ min }))
	const [setMax] = useState(() => (max: number | null) => onChange({ max }))
	const monthOptions = filter.month && !months.includes(filter.month) ? [...months, filter.month] : months
	return (
		<div className="flex flex-col gap-4">
			<Field label="חודש">
				{ids => (
					<Select
						{...ids}
						value={filter.month}
						onChange={event => onChange({ month: event.target.value, from: '', to: '' })}
						className="h-12"
					>
						<option value="">{filter.from || filter.to ? 'טווח תאריכים' : 'כל הזמן'}</option>
						{monthOptions.map(month => (
							<option key={month} value={month}>
								{monthYear(`${month}-01`)}
							</option>
						))}
					</Select>
				)}
			</Field>
			<Field label="קטגוריה">
				{ids => (
					<Select
						{...ids}
						value={filter.category}
						onChange={event =>
							onChange({
								category: event.target.value as Filter['category'],
								...(event.target.value ? { incomeKind: '' } : {}),
								...(event.target.value && ['income', 'moves'].includes(filter.show) ? { show: 'all' } : {}),
							})
						}
						className="h-12"
					>
						<option value="">כל הקטגוריות</option>
						{SPEND_CATEGORIES.map(category => (
							<option key={category} value={category}>
								{categoryName(category)}
							</option>
						))}
					</Select>
				)}
			</Field>
			{accounts.length > 1 || filter.account ? (
				<Field label="חשבון או כרטיס">
					{ids => (
						<Select
							{...ids}
							value={filter.account}
							onChange={event => onChange({ account: event.target.value })}
							className="h-12"
						>
							<option value="">כולם</option>
							{accounts.map(account => (
								<option key={account.id} value={account.id}>
									{accountLabel(account)}
								</option>
							))}
						</Select>
					)}
				</Field>
			) : null}
			<Field label="סוג">
				{ids => (
					<Select
						{...ids}
						value={filter.incomeKind ? `income:${filter.incomeKind}` : filter.show}
						onChange={event => {
							const [show, incomeKind = ''] = event.target.value.split(':')
							onChange({
								show: show as Show,
								incomeKind: incomeKind as Filter['incomeKind'],
								...(show === 'income' || show === 'moves' ? { category: '' } : {}),
							})
						}}
						className="h-12"
					>
						{(Object.keys(SHOWS) as Show[]).map(show => (
							<option key={show} value={show}>
								{SHOWS[show]}
							</option>
						))}
						<optgroup label="סוג הכנסה">
							{INCOME_KIND_KEYS.map(kind => (
								<option key={kind} value={`income:${kind}`}>
									{INCOME_KINDS[kind]}
								</option>
							))}
						</optgroup>
					</Select>
				)}
			</Field>
			<fieldset>
				<legend className="mb-1.5 font-semibold">סכום בשקלים</legend>
				<div className="flex items-center gap-2">
					<Shekels label="מסכום" placeholder="החל מ" value={filter.min} onChange={setMin} />
					<Shekels label="עד סכום" placeholder="עד" value={filter.max} onChange={setMax} />
				</div>
				{filter.min && filter.max && filter.min > filter.max ? (
					<p role="alert" className="mt-1.5 text-sm text-bad">
						הסכום הראשון גדול מהשני, אז אין מה להציג
					</p>
				) : null}
			</fieldset>
		</div>
	)
}
