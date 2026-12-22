'use client'

import { addDays, type Day } from 'core'
import { type FormEvent, useState } from 'react'
import { useAct } from '@/lib/client'
import { plural } from '@/lib/format'
import { type ArtName, Disc } from '../art'
import { useMe } from '../me'
import { AmountInput, Button, Chip, cx, Field, Input, Money, Notice, Sheet, Switch } from '../ui'
import { type Emergency, fundTarget, GOAL_ART, type Goal, goalArt, monthlyFor, type Template, TEMPLATES } from './model'

const MONTHS = [1, 3, 6, 9, 12]

/** How many months of living the fund should cover. Used here and on the fund's own card. */
export const MonthsPicker = ({
	value,
	onChange,
	disabled,
}: {
	value: number
	onChange: (months: number) => void
	disabled?: boolean
}) => (
	<div role="group" aria-label="כמה חודשי מחיה לכסות" className="flex gap-1 rounded-[20px] bg-track p-[5px]">
		{[...new Set([...MONTHS, value])]
			.sort((a, b) => a - b)
			.map(months => (
				<button
					key={months}
					type="button"
					disabled={disabled}
					aria-pressed={months === value}
					aria-label={plural(months, 'חודש אחד', 'חודשים')}
					onClick={() => onChange(months)}
					className={cx(
						'num min-h-11 flex-1 rounded-2xl font-semibold transition-colors',
						months === value ? 'bg-act text-white' : 'hover:bg-white/60',
					)}
				>
					{months}
				</button>
			))}
	</div>
)

const Templates = ({ hasFund, onPick }: { hasFund: boolean; onPick: (template: Template) => void }) => (
	<div>
		<p className="mb-4 text-mute">על מה חוסכים?</p>
		<div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
			{TEMPLATES.filter(item => !(hasFund && item.kind === 'emergency')).map(item => (
				<button
					key={item.key}
					type="button"
					onClick={() => onPick(item)}
					className="flex flex-col items-center gap-2 rounded-[22px] bg-bg p-4 font-semibold transition-colors hover:bg-act-soft"
				>
					<Disc name={item.art} size={64} />
					{item.label}
				</button>
			))}
		</div>
	</div>
)

const Form = ({
	goal,
	template,
	emergency,
	today,
	onClose,
	onCreated,
}: {
	goal?: Goal
	template?: Template
	emergency: Emergency
	today: Day
	onClose: () => void
	onCreated?: (id: string) => void
}) => {
	const { me } = useMe()
	const { act, busy } = useAct()
	const kind = goal?.kind ?? template?.kind ?? 'goal'
	const fund = kind === 'emergency'
	const [name, setName] = useState(goal?.name ?? template?.name ?? '')
	const [icon, setIcon] = useState<ArtName>(goal ? goalArt(goal) : (template?.art ?? 'pig'))
	// The one it starts with comes first, so it is in sight without scrolling.
	const [drawings] = useState(() => [...GOAL_ART].sort((a, b) => Number(b.art === icon) - Number(a.art === icon)))
	const [months, setMonths] = useState(emergency.months)
	const [target, setTarget] = useState<number | null>(
		goal?.target ?? (fund && emergency.monthlySpend > 0 ? fundTarget(emergency.monthlySpend, emergency.months) : null),
	)
	const [dueOn, setDueOn] = useState(goal?.dueOn ?? '')
	const [monthly, setMonthly] = useState<number | null>(goal?.monthly || null)
	const [shared, setShared] = useState(Boolean(goal?.householdId))
	const [error, setError] = useState<{ name?: string; target?: string; dueOn?: string }>({})
	const needed = target && dueOn > today ? monthlyFor(target - (goal?.saved ?? 0), dueOn, today) : null
	const save = async (event: FormEvent) => {
		event.preventDefault()
		const problems = {
			...(name.trim() ? {} : { name: 'צריך לתת ליעד שם' }),
			...(target ? {} : { target: 'צריך לכתוב סכום גדול מאפס' }),
			...(dueOn && dueOn <= today && dueOn !== goal?.dueOn ? { dueOn: 'צריך לבחור תאריך שעוד לא עבר' } : {}),
		}
		setError(problems)
		if (Object.keys(problems).length || !target) return
		const body = { name: name.trim(), target, monthly: monthly ?? 0, dueOn: dueOn || null, icon }
		if (goal) {
			const change = shared === Boolean(goal.householdId) ? body : { ...body, shared }
			if (await act(api => api.goals({ id: goal.id }).patch(change), { done: 'היעד עודכן' })) onClose()
			return
		}
		if (fund && months !== emergency.months)
			if (!(await act(api => api.me.patch({ emergencyMonths: months }), { refresh: false }))) return
		const made = await act(api => api.goals.post({ ...body, kind, shared }), { done: 'היעד נוסף' })
		if (made) {
			onClose()
			onCreated?.(made.id)
		}
	}
	return (
		<form onSubmit={save} noValidate className="flex flex-col gap-5">
			<div className="flex items-end gap-3">
				<Disc name={icon} size={64} />
				<div className="min-w-0 flex-1">
					<Field label="שם היעד" error={error.name}>
						{ids => (
							<Input
								{...ids}
								value={name}
								maxLength={80}
								autoComplete="off"
								placeholder="למשל: טיול ליפן"
								onChange={event => setName(event.target.value)}
							/>
						)}
					</Field>
				</div>
			</div>
			<fieldset className="min-w-0">
				<legend className="mb-2 font-semibold">ציור</legend>
				<div className="-mx-5 flex gap-1.5 overflow-x-auto px-5 py-1 [scrollbar-width:none]">
					{drawings.map(item => (
						<button
							key={item.art}
							type="button"
							aria-label={item.name}
							aria-pressed={icon === item.art}
							onClick={() => setIcon(item.art)}
							className={cx(
								'shrink-0 rounded-full p-[3px]',
								icon === item.art && 'shadow-[inset_0_0_0_3px_var(--color-act)]',
							)}
						>
							<Disc name={item.art} size={46} />
						</button>
					))}
				</div>
			</fieldset>
			{fund && !goal && emergency.monthlySpend > 0 ? (
				<div className="flex flex-col gap-2">
					<p className="font-semibold">כמה חודשי מחיה לכסות</p>
					<MonthsPicker
						value={months}
						onChange={next => {
							setMonths(next)
							setTarget(fundTarget(emergency.monthlySpend, next))
						}}
					/>
					<p className="text-sm text-mute">
						יוצאים בערך <Money value={emergency.monthlySpend} /> בחודש, לפי שלושת החודשים האחרונים.
					</p>
				</div>
			) : null}
			<Field label="כמה צריך" error={error.target}>
				{ids => <AmountInput {...ids} value={target} onChange={setTarget} placeholder="0" />}
			</Field>
			<Field label="עד מתי" error={error.dueOn} hint="לא חובה. עם תאריך רואים כמה צריך לשים בצד כל חודש.">
				{ids => (
					<Input
						{...ids}
						type="date"
						value={dueOn}
						min={addDays(today, 1)}
						onChange={event => setDueOn(event.target.value)}
					/>
				)}
			</Field>
			<div className="flex flex-col gap-2">
				<Field label="כמה לשים בצד כל חודש" hint="הסכום נשמר בצד בתחזית, ולא נספר ככסף פנוי.">
					{ids => <AmountInput {...ids} value={monthly} onChange={setMonthly} placeholder="0" />}
				</Field>
				{needed ? (
					<div className="flex flex-wrap items-center gap-2 text-[15px] text-mute">
						<span>כדי להגיע בזמן צריך</span>
						<Chip on={monthly === needed} onClick={() => setMonthly(needed)}>
							<Money value={needed} />
						</Chip>
					</div>
				) : null}
			</div>
			{me.household ? (
				<Switch
					checked={shared}
					onChange={setShared}
					label={`משותף עם ${me.household.name}`}
					hint="כולם בבית רואים את היעד ויכולים להוסיף אליו כסף."
				/>
			) : null}
			{goal?.householdId && !shared && goal.people.some(p => !p.me) ? (
				<Notice tone="warn">אחרים בבית כבר הוסיפו כסף ליעד הזה. אם מפסיקים לשתף, הם לא יראו אותו יותר.</Notice>
			) : null}
			<Button type="submit" variant="primary" busy={busy} wide>
				לשמור
			</Button>
		</form>
	)
}

export const GoalSheet = ({
	open,
	goal,
	start,
	hasFund = false,
	onClose,
	...rest
}: {
	open: boolean
	goal?: Goal
	/** Skips the choice of what to save for. */
	start?: Template
	hasFund?: boolean
	emergency: Emergency
	today: Day
	onClose: () => void
	onCreated?: (id: string) => void
}) => {
	const [picked, setPicked] = useState<Template | null>(null)
	const template = start ?? picked ?? undefined
	const close = () => {
		setPicked(null)
		onClose()
	}
	return (
		<Sheet open={open} onClose={close} title={goal ? 'עריכת יעד' : 'יעד חדש'}>
			{goal || template ? (
				<Form goal={goal} template={template} onClose={close} {...rest} />
			) : (
				<Templates hasFund={hasFund} onPick={setPicked} />
			)}
		</Sheet>
	)
}
