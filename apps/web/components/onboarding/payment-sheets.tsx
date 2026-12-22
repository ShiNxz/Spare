'use client'

import {
	CADENCES,
	CATEGORIES,
	categorize,
	type Category,
	INCOME_KIND_KEYS,
	INCOME_KINDS,
	type IncomeKind,
	isDay,
	merchantKeyOf,
	SPEND_CATEGORIES,
	today,
} from 'core'
import { type ReactNode, useState } from 'react'
import { useAct } from '@/lib/client'
import { fullDay, plural, relativeDay } from '@/lib/format'
import { CATEGORY_ART, Disc, INCOME_ART } from '../art'
import { AmountInput, Button, cx, Field, Input, Money, Segmented, Select, Sheet, Switch } from '../ui'
import { whenOf } from './payment'
import type { Item } from './types'

const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
	<div className="flex min-h-11 items-center justify-between gap-4">
		<dt className="text-mute">{name}</dt>
		<dd className="text-end font-semibold">{children}</dd>
	</div>
)

/** What kind of income a payer is: four choices, answered once. */
export const KindChoice = ({
	label,
	value,
	busy,
	onChange,
}: {
	label: string
	value: IncomeKind | null
	busy?: boolean
	onChange: (kind: IncomeKind) => void
}) => (
	<div role="group" aria-label={label} className="grid grid-cols-2 gap-2">
		{INCOME_KIND_KEYS.map(kind => (
			<button
				key={kind}
				type="button"
				aria-pressed={kind === value}
				disabled={busy}
				onClick={() => onChange(kind)}
				className={cx(
					'min-h-12 rounded-2xl px-2 text-[15px] leading-tight font-semibold transition-colors disabled:opacity-55',
					kind === value ? 'bg-act text-white' : 'bg-act-soft text-act hover:bg-track',
				)}
			>
				{INCOME_KINDS[kind]}
			</button>
		))}
	</div>
)

const Edit = ({ item, onClose }: { item: Item; onClose: () => void }) => {
	const { act, busy } = useAct()
	const [name, setName] = useState(item.name)
	const [category, setCategory] = useState<Category>(item.category)
	const [setAside, setSetAside] = useState(item.setAside)
	const [asking, setAsking] = useState(false)
	const income = item.amount > 0
	const change = async (
		body: { status?: 'dismissed'; name?: string; category?: Exclude<Category, 'income'>; setAside?: boolean },
		done: string,
	) => {
		if (await act(api => api.recurring({ id: item.id }).patch(body), { done })) onClose()
	}

	const save = () => {
		const clean = name.trim()
		if (!clean) return
		const body = {
			...(clean === item.name ? {} : { name: clean }),
			...(category === item.category || category === 'income' ? {} : { category }),
			...(setAside === item.setAside ? {} : { setAside }),
		}
		if (Object.keys(body).length) void change(body, 'נשמר')
		else onClose()
	}

	if (asking)
		return (
			<div className="flex flex-col gap-5">
				<p className="text-mute">התשלום נוסף ידנית, ולכן הוא יימחק לגמרי ולא ייספר בתחזית.</p>
				<div className="flex gap-3">
					<Button
						variant="danger"
						className="flex-1"
						busy={busy}
						onClick={async () => {
							if (await act(api => api.recurring({ id: item.id }).delete(), { done: 'נמחק' })) onClose()
						}}
					>
						למחוק
					</Button>
					<Button className="flex-1" onClick={() => setAsking(false)}>
						ביטול
					</Button>
				</div>
			</div>
		)
	return (
		<form
			noValidate
			className="flex flex-col gap-4"
			onSubmit={event => {
				event.preventDefault()
				save()
			}}
		>
			<div className="flex items-center gap-3">
				<Disc name={income ? INCOME_ART[item.incomeKind ?? 'other'] : CATEGORY_ART[item.category]} size={56} />
				<div>
					<Money value={Math.abs(item.amount)} exact className="text-[28px] leading-tight font-bold" />
					<p className="text-[15px] text-mute">{CADENCES[item.cadence]}</p>
				</div>
			</div>
			<dl className="divide-y divide-line rounded-[20px] bg-bg px-4 text-[15px]">
				<Fact name="הפעם הבאה">{relativeDay(item.nextOn)}</Fact>
				{item.account ? <Fact name={income ? 'נכנס אל' : 'יורד מ'}>{item.account}</Fact> : null}
				{item.variable ? (
					<Fact name="הסכום משתנה">
						<Money value={item.minAmount} /> עד <Money value={item.maxAmount} />
					</Fact>
				) : null}
				{item.endsOn ? <Fact name="התשלום האחרון">{fullDay(item.endsOn)}</Fact> : null}
				{item.manual ? null : <Fact name="ראינו אותו">{plural(item.seen, 'פעם אחת', 'פעמים')}</Fact>}
			</dl>
			<Field label="שם" error={name.trim() ? null : 'צריך לכתוב שם'}>
				{ids => (
					<Input
						{...ids}
						value={name}
						maxLength={80}
						autoComplete="off"
						onChange={event => setName(event.target.value)}
					/>
				)}
			</Field>
			{income ? null : (
				<Field label="קטגוריה">
					{ids => (
						<Select {...ids} value={category} onChange={event => setCategory(event.target.value as Category)}>
							{SPEND_CATEGORIES.map(key => (
								<option key={key} value={key}>
									{CATEGORIES[key]}
								</option>
							))}
						</Select>
					)}
				</Field>
			)}
			{item.cadence === 'yearly' && item.perMonth ? (
				<Switch
					checked={setAside}
					onChange={setSetAside}
					label="לשמור בצד כל חודש"
					hint={
						<>
							<Money value={item.perMonth} /> בחודש, כדי שהתשלום לא יפתיע
						</>
					}
				/>
			) : null}
			<Button type="submit" variant="primary" size="lg" wide busy={busy}>
				לשמור
			</Button>
			{item.manual ? (
				<Button variant="dangerSoft" onClick={() => setAsking(true)}>
					למחוק
				</Button>
			) : (
				<Button variant="dangerSoft" disabled={busy} onClick={() => change({ status: 'dismissed' }, 'הוסר מהקבועים')}>
					{income ? 'זו לא הכנסה קבועה' : 'זה לא תשלום קבוע'}
				</Button>
			)}
		</form>
	)
}

/** One automatic payment: its facts, a better name or category, or "this is not automatic". */
export const EditPayment = ({ item, onClose }: { item: Item | null; onClose: () => void }) => (
	<Sheet open={item !== null} onClose={onClose} title={item && item.amount > 0 ? 'הכנסה קבועה' : 'תשלום קבוע'}>
		{item ? <Edit key={item.id} item={item} onClose={onClose} /> : null}
	</Sheet>
)

const TYPED = ['monthly', 'bimonthly', 'quarterly', 'yearly', 'weekly'] as const

const Add = ({ onClose, start }: { onClose: () => void; start: 'out' | 'in' }) => {
	const { act, busy } = useAct()
	const [way, setWay] = useState<'out' | 'in'>(start)
	const [name, setName] = useState('')
	const [amount, setAmount] = useState<number | null>(null)
	const [cadence, setCadence] = useState<(typeof TYPED)[number]>('monthly')
	const [nextOn, setNextOn] = useState(today())
	const [picked, setPicked] = useState<Exclude<Category, 'income'> | null>(null)
	const guess = categorize(name, -1)
	const category = picked ?? (guess === 'income' ? 'other' : guess)
	const [kind, setKind] = useState<IncomeKind>('salary')
	const [errors, setErrors] = useState<{ name?: string; amount?: string; nextOn?: string }>({})

	const save = async () => {
		const clean = name.trim()
		const found = {
			...(clean ? {} : { name: 'צריך לכתוב שם' }),
			...(amount && amount <= 1_000_000_000 ? {} : { amount: 'צריך לכתוב סכום' }),
			...(isDay(nextOn) && nextOn >= today() ? {} : { nextOn: 'צריך לבחור תאריך מהיום והלאה' }),
		}
		setErrors(found)
		if (Object.keys(found).length || !amount) return
		const added = await act(
			api =>
				api.recurring.post({
					name: clean,
					amount: way === 'out' ? -amount : amount,
					cadence,
					nextOn,
					...(way === 'out' && picked ? { category: picked } : {}),
				}),
			{ done: 'נוסף', refresh: way === 'out' },
		)
		if (!added) return
		if (way === 'in') await act(api => api.payers.post({ merchantKey: merchantKeyOf(clean), incomeKind: kind }))
		onClose()
	}

	return (
		<form
			noValidate
			className="flex flex-col gap-4"
			onSubmit={event => {
				event.preventDefault()
				void save()
			}}
		>
			<Segmented
				label="סוג"
				value={way}
				options={[
					{ value: 'out', label: 'תשלום' },
					{ value: 'in', label: 'הכנסה' },
				]}
				onChange={setWay}
			/>
			<Field label="סכום" error={errors.amount}>
				{ids => (
					<AmountInput
						{...ids}
						value={amount}
						onChange={value => {
							setAmount(value)
							setErrors(all => ({ ...all, amount: undefined }))
						}}
						className="h-[62px] text-2xl"
					/>
				)}
			</Field>
			<Field label={way === 'out' ? 'למי או על מה' : 'ממי'} error={errors.name}>
				{ids => (
					<Input
						{...ids}
						value={name}
						maxLength={80}
						autoComplete="off"
						placeholder={way === 'out' ? 'שכר דירה' : 'משכורת'}
						onChange={event => {
							setName(event.target.value)
							setErrors(all => ({ ...all, name: undefined }))
						}}
					/>
				)}
			</Field>
			<div className="grid grid-cols-2 gap-3">
				<Field label="כל כמה זמן">
					{ids => (
						<Select {...ids} value={cadence} onChange={event => setCadence(event.target.value as typeof cadence)}>
							{TYPED.map(key => (
								<option key={key} value={key}>
									{CADENCES[key]}
								</option>
							))}
						</Select>
					)}
				</Field>
				<Field label="הפעם הבאה" error={errors.nextOn}>
					{ids => (
						<Input
							{...ids}
							type="date"
							min={today()}
							value={nextOn}
							onChange={event => setNextOn(event.target.value)}
							className="px-3"
						/>
					)}
				</Field>
			</div>
			{way === 'out' ? (
				<Field label="קטגוריה">
					{ids => (
						<Select {...ids} value={category} onChange={event => setPicked(event.target.value as typeof category)}>
							{SPEND_CATEGORIES.map(key => (
								<option key={key} value={key}>
									{CATEGORIES[key]}
								</option>
							))}
						</Select>
					)}
				</Field>
			) : (
				<div className="flex flex-col gap-1.5">
					<p className="font-semibold">סוג ההכנסה</p>
					<KindChoice label="סוג ההכנסה" value={kind} onChange={setKind} />
				</div>
			)}
			<Button type="submit" variant="primary" size="lg" wide busy={busy}>
				להוסיף
			</Button>
		</form>
	)
}

/** For what no bank reports: rent in cash, a salary to an account that is not connected. */
export const AddPayment = ({
	open,
	onClose,
	start = 'out',
}: {
	open: boolean
	onClose: () => void
	start?: 'out' | 'in'
}) => (
	<Sheet open={open} onClose={onClose} title={start === 'out' ? 'תשלום קבוע חדש' : 'הכנסה קבועה חדשה'}>
		<Add onClose={onClose} start={start} />
	</Sheet>
)

/** A regular income: its facts and what kind it is. */
export const EditIncome = ({ item, onClose }: { item: Item | null; onClose: () => void }) => {
	const { act, busy } = useAct()
	return (
		<Sheet open={item !== null} onClose={onClose} title={item?.name ?? 'הכנסה'}>
			{item ? (
				<div className="flex flex-col gap-4">
					<p className="text-mute">
						<Money value={item.amount} className="font-semibold text-good" /> {whenOf(item)}
						{item.variable ? ', הסכום משתנה' : ''}
					</p>
					<div className="flex flex-col gap-1.5">
						<p className="font-semibold">סוג ההכנסה</p>
						<KindChoice
							label="סוג ההכנסה"
							value={item.incomeKind}
							busy={busy}
							onChange={async incomeKind => {
								if (await act(api => api.payers.post({ merchantKey: item.merchantKey, incomeKind }), { done: 'נשמר' }))
									onClose()
							}}
						/>
						<p className="text-sm text-mute">הבחירה חלה על כל התשלומים מאותו מקור, גם על הבאים.</p>
					</div>
					<Button
						variant="dangerSoft"
						disabled={busy}
						onClick={async () => {
							const done = item.manual
								? await act(api => api.recurring({ id: item.id }).delete(), { done: 'נמחק' })
								: await act(api => api.recurring({ id: item.id }).patch({ status: 'dismissed' }), {
										done: 'הוסר מהקבועים',
									})
							if (done) onClose()
						}}
					>
						{item.manual ? 'למחוק' : 'זו לא הכנסה קבועה'}
					</Button>
				</div>
			) : null}
		</Sheet>
	)
}
