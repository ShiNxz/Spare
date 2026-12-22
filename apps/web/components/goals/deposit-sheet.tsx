'use client'

import { type FormEvent, useState } from 'react'
import { useAct } from '@/lib/client'
import { AmountInput, Button, Chip, Field, Money, Segmented, Sheet } from '../ui'
import type { Goal } from './model'

export interface DepositTarget {
	goal: Goal
	way?: 'in' | 'out'
	amount?: number
}

const Form = ({ target, onClose }: { target: DepositTarget; onClose: () => void }) => {
	const { goal } = target
	const { act, busy } = useAct()
	const [way, setWay] = useState(target.way ?? 'in')
	const [amount, setAmount] = useState<number | null>(target.amount ?? null)
	const [error, setError] = useState<string | null>(null)
	const { rest } = goal.plan
	const quick = [
		...new Set(
			way === 'in'
				? [goal.monthly, 10_000, 50_000, rest].filter(value => value > 0 && value <= Math.max(rest, goal.monthly))
				: [10_000, 50_000, goal.saved].filter(value => value > 0 && value <= goal.saved),
		),
	]
	const save = async (event: FormEvent) => {
		event.preventDefault()
		if (!amount) return setError('צריך לכתוב סכום גדול מאפס')
		if (way === 'out' && amount > goal.saved) return setError('אין מספיק ביעד. אפשר להוציא עד מה שנחסך')
		const saved = await act(
			api => api.goals({ id: goal.id }).deposits.post({ amount: way === 'in' ? amount : -amount }),
			{ done: way === 'in' ? (amount >= rest && rest > 0 ? 'היעד הושג' : 'הכסף נוסף ליעד') : 'הכסף ירד מהיעד' },
		)
		if (saved) onClose()
	}
	return (
		<form onSubmit={save} noValidate className="flex flex-col gap-5">
			{goal.saved > 0 ? (
				<Segmented
					label="להוסיף או להוציא"
					value={way}
					options={[
						{ value: 'in', label: 'להוסיף' },
						{ value: 'out', label: 'להוציא' },
					]}
					onChange={next => {
						setWay(next)
						setError(null)
					}}
				/>
			) : null}
			<div className="flex flex-col gap-3">
				<Field
					label={way === 'in' ? 'כמה להוסיף' : 'כמה להוציא'}
					error={error}
					hint={
						way === 'in' ? (
							<>
								חסרים עוד <Money value={rest} />
							</>
						) : (
							<>
								יש ביעד <Money value={goal.saved} />
							</>
						)
					}
				>
					{ids => (
						<AmountInput
							{...ids}
							value={amount}
							placeholder="0"
							onChange={value => {
								setAmount(value)
								setError(null)
							}}
						/>
					)}
				</Field>
				<div className="flex flex-wrap gap-2">
					{quick.map(value => (
						<Chip
							key={value}
							on={amount === value}
							onClick={() => {
								setAmount(value)
								setError(null)
							}}
						>
							<Money value={value} />
							{way === 'in' && value === rest ? 'להשלים' : null}
							{way === 'out' && value === goal.saved ? 'הכול' : null}
						</Chip>
					))}
				</div>
			</div>
			<p className="text-[15px] text-mute">זה רק רישום. את הכסף עצמו צריך להעביר לחיסכון דרך הבנק.</p>
			<Button type="submit" variant="primary" busy={busy} wide>
				{way === 'in' ? 'להוסיף ליעד' : 'להוציא מהיעד'}
			</Button>
		</form>
	)
}

export const DepositSheet = ({ target, onClose }: { target: DepositTarget | null; onClose: () => void }) => (
	<Sheet open={target !== null} onClose={onClose} title={target?.goal.name ?? ''}>
		{target ? <Form target={target} onClose={onClose} /> : null}
	</Sheet>
)
