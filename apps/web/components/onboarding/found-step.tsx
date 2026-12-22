'use client'

import { CATEGORIES, type Category, INCOME_KINDS, type IncomeKind, monthlyShare, sumOf } from 'core'
import { ChevronDown, Plus } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type ReactNode, useEffect, useState } from 'react'
import { useAct } from '@/lib/client'
import { plural, relativeDay } from '@/lib/format'
import { CATEGORY_ART, Disc, INCOME_ART } from '../art'
import { useMe } from '../me'
import { Button, ButtonLink, Card, CardHead, Empty, Money, Notice, Row, Rows, Segmented, Select, StackBar } from '../ui'
import { Frame, stepHref } from './frame'
import { priceBefore, whenOf } from './payment'
import { AddPayment, EditIncome, EditPayment, KindChoice } from './payment-sheets'
import type { Item, Payer } from './types'

const SHOWN = 6
const ASKED = 3
/** The largest categories get a colour each; the rest share the last one. */
const COLORS = ['#4B3BD3', '#2FB673', '#F5A524', '#FF7BA5', '#3E8BFF']
const REST = '#C9C5E3'

const More = ({ left, onClick }: { left: number; onClick: () => void }) => (
	<button
		type="button"
		onClick={onClick}
		className="flex min-h-12 w-full items-center justify-center gap-1.5 font-semibold text-act hover:underline"
	>
		עוד {left}
		<ChevronDown size={18} aria-hidden="true" />
	</button>
)

const PaymentRow = ({ item, onOpen }: { item: Item; onOpen: () => void }) => {
	const before = priceBefore(item)
	return (
		<Row
			onClick={onOpen}
			start={<Disc name={CATEGORY_ART[item.category]} />}
			title={item.name}
			tone={before === null ? undefined : 'bad'}
			sub={
				before === null ? (
					[item.account ?? 'נוסף ידנית', item.variable ? 'סכום משתנה' : ''].filter(Boolean).join(', ')
				) : (
					<>
						התייקר, היה <Money value={before} exact />
					</>
				)
			}
			end={
				<>
					<Money value={-item.amount} className="block text-[17px] font-bold" />
					<span className="block text-[13.5px] text-mute">{whenOf(item)}</span>
				</>
			}
		/>
	)
}

const PaymentList = ({
	title,
	items,
	onOpen,
	children,
}: {
	title: string
	items: Item[]
	onOpen: (item: Item) => void
	children?: ReactNode
}) => {
	const [all, setAll] = useState(false)
	if (!items.length) return null
	const shown = all ? items : items.slice(0, SHOWN)
	return (
		<Card>
			<CardHead title={title}>
				<span className="text-[15px] text-mute">{plural(items.length, 'תשלום אחד', 'תשלומים')}</span>
			</CardHead>
			{children}
			<Rows>
				{shown.map(item => (
					<PaymentRow key={item.id} item={item} onOpen={() => onOpen(item)} />
				))}
				{items.length > shown.length ? <More left={items.length - shown.length} onClick={() => setAll(true)} /> : null}
			</Rows>
		</Card>
	)
}

/** Where the monthly payments go, by category. */
const Split = ({ items }: { items: Item[] }) => {
	const sums = new Map<Category, number>()
	for (const item of items) sums.set(item.category, (sums.get(item.category) ?? 0) - monthlyShare(item))
	const sorted = [...sums].sort((a, b) => b[1] - a[1])
	if (sorted.length < 2) return null
	const top = sorted.slice(0, COLORS.length)
	const rest = sumOf(sorted.slice(COLORS.length).map(([, value]) => value))
	const parts = [
		...top.map(([category, value], i) => ({ name: CATEGORIES[category], value, color: COLORS[i] as string })),
		...(rest > 0 ? [{ name: 'כל השאר', value: rest, color: REST }] : []),
	]
	const total = sumOf(parts.map(p => p.value)) || 1
	return (
		<div className="mb-2">
			<StackBar
				height={22}
				parts={parts}
				label={`חלוקת התשלומים החודשיים: ${parts.map(p => `${p.name} ${Math.round((p.value / total) * 100)}%`).join(', ')}`}
			/>
			<ul aria-hidden="true" className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-mute">
				{parts.map(p => (
					<li key={p.name} className="flex items-center gap-1.5">
						<span className="size-2.5 rounded-full" style={{ background: p.color }} />
						{p.name}
					</li>
				))}
			</ul>
		</div>
	)
}

/** "Is this automatic?", for what the rules were not sure about. */
const Questions = ({ items }: { items: Item[] }) => {
	const { act, busy } = useAct()
	const [all, setAll] = useState(false)
	const [answered, setAnswered] = useState<string | null>(null)
	if (!items.length) return null
	const answer = (item: Item, yes: boolean) => {
		setAnswered(`${item.id}:${yes}`)
		void act(api => api.recurring({ id: item.id }).patch({ status: yes ? 'confirmed' : 'dismissed' }), {
			done: yes ? 'נוסף לקבועים' : 'בסדר, לא נספור אותו כקבוע',
		})
	}
	const shown = all ? items : items.slice(0, ASKED)
	return (
		<Card>
			<h2 className="text-lg font-bold">
				{items.length === 1 ? 'על אחד אנחנו לא בטוחים' : `על ${items.length} אנחנו לא בטוחים`}
			</h2>
			<ul className="divide-y divide-line">
				{shown.map(item => (
					<li key={item.id} className="flex flex-col gap-3 py-4 last:pb-0">
						<div className="flex items-center gap-3">
							<Disc name={item.amount > 0 ? INCOME_ART[item.incomeKind ?? 'other'] : CATEGORY_ART[item.category]} />
							<p className="min-w-0 flex-1 leading-snug">
								<span className="block font-semibold break-words">{item.name}</span>
								<span className="text-[15px] text-mute">
									<Money value={Math.abs(item.amount)} />,{' '}
									{item.seen > 1 ? `ראינו אותו ${item.seen} פעמים` : `ירד פעם אחת, ${relativeDay(item.lastOn)}`}
								</span>
							</p>
						</div>
						<p className="text-[15px]">
							{item.cadence === 'yearly' ? 'זה חוזר כל שנה?' : item.amount > 0 ? 'זו הכנסה קבועה?' : 'זה תשלום קבוע?'}
						</p>
						<div className="flex gap-2.5">
							{([true, false] as const).map(yes => (
								<Button
									key={String(yes)}
									variant="outline"
									className="flex-1"
									disabled={busy}
									busy={busy && answered === `${item.id}:${yes}`}
									aria-label={`${yes ? 'כן' : 'לא'}, ${item.name}`}
									onClick={() => answer(item, yes)}
								>
									{yes ? 'כן' : 'לא'}
								</Button>
							))}
						</div>
					</li>
				))}
			</ul>
			{items.length > shown.length ? <More left={items.length - shown.length} onClick={() => setAll(true)} /> : null}
		</Card>
	)
}

const Incomes = ({
	items,
	payers,
	searched,
	onAdd,
}: {
	items: Item[]
	payers: Payer[]
	searched: boolean
	onAdd: () => void
}) => {
	const { act, busy } = useAct()
	const [open, setOpen] = useState<Item | null>(null)
	const [all, setAll] = useState(false)
	const shown = all ? payers : payers.slice(0, ASKED)
	const teach = (merchantKey: string, incomeKind: IncomeKind) =>
		act(api => api.payers.post({ merchantKey, incomeKind }), { done: 'נשמר' })
	return (
		<Card>
			<h2 className="text-lg font-bold">מה נכנס</h2>
			<p className="mt-0.5 mb-1 text-[15px] text-mute">משכורת והכנסה כעצמאי נספרות בנפרד</p>
			<Rows>
				{items.map(item => (
					<Row
						key={item.id}
						onClick={() => setOpen(item)}
						start={<Disc name={INCOME_ART[item.incomeKind ?? 'other']} />}
						title={item.name}
						sub={item.incomeKind ? INCOME_KINDS[item.incomeKind] : 'איזו הכנסה זו?'}
						end={
							<>
								<Money value={item.amount} sign className="block font-bold text-good" />
								<span className="block text-[13.5px] text-mute">{whenOf(item)}</span>
							</>
						}
					/>
				))}
				{shown.map(payer => (
					<div key={payer.merchantKey} className="flex flex-col gap-3 py-4">
						<div className="leading-snug">
							<p className="font-semibold break-words">{payer.name}</p>
							<p className="text-[15px] text-mute">
								<Money value={payer.amount} sign className="text-good" />
								{payer.count > 1 ? `, נכנס ${payer.count} פעמים` : `, ${relativeDay(payer.on)}`}. מה זה?
							</p>
						</div>
						<KindChoice
							label={`סוג ההכנסה מ-${payer.name}`}
							value={null}
							busy={busy}
							onChange={kind => void teach(payer.merchantKey, kind)}
						/>
					</div>
				))}
				{payers.length > shown.length ? (
					<More left={payers.length - shown.length} onClick={() => setAll(true)} />
				) : null}
			</Rows>
			{items.length || payers.length ? null : (
				<p className="py-3 text-[15px]">
					{searched ? 'לא מצאנו הכנסה קבועה.' : 'עוד אין כאן הכנסה.'} בלי הכנסה אי אפשר לדעת כמה יישאר.
				</p>
			)}
			<Button size="sm" className="mt-2" onClick={onAdd}>
				<Plus size={18} aria-hidden="true" />
				להוסיף הכנסה
			</Button>
			<EditIncome item={open} onClose={() => setOpen(null)} />
		</Card>
	)
}

const MonthStart = ({ startDay, hasSalary }: { startDay: number; hasSalary: boolean }) => {
	const { me } = useMe()
	const { act, busy } = useAct()
	const { monthStart, monthStartDay } = me.settings
	return (
		<Card>
			<h2 className="text-lg font-bold">מתי מתחיל החודש שלך?</h2>
			<p className="mt-0.5 mb-3 text-[15px] text-mute">התקציב והתחזית נספרים מהיום הזה</p>
			<Segmented
				label="תחילת החודש"
				value={monthStart}
				options={[
					{ value: 'fixed', label: 'ביום קבוע' },
					{ value: 'salary', label: 'עם המשכורת' },
				]}
				onChange={value => {
					if (!busy && value !== monthStart) void act(api => api.me.patch({ monthStart: value }), { done: 'נשמר' })
				}}
			/>
			{monthStart === 'fixed' ? (
				<div className="mt-3 flex items-center justify-between gap-4">
					<label htmlFor="month-day" className="font-semibold">
						היום בחודש
					</label>
					<Select
						id="month-day"
						value={monthStartDay}
						disabled={busy}
						onChange={event =>
							void act(api => api.me.patch({ monthStartDay: Number(event.target.value) }), { done: 'נשמר' })
						}
						className="!w-24"
					>
						{Array.from({ length: 28 }, (_, i) => (
							<option key={i} value={i + 1}>
								{i + 1}
							</option>
						))}
					</Select>
				</div>
			) : (
				<p className="mt-3 text-[15px]">
					{hasSalary
						? `המשכורת נכנסת בדרך כלל ב-${startDay} בחודש, והחודש מתחיל אז.`
						: `עוד לא מצאנו משכורת. בינתיים החודש מתחיל ב-${startDay}.`}
				</p>
			)}
		</Card>
	)
}

const Removed = ({ items }: { items: Item[] }) => {
	const { act, busy } = useAct()
	if (!items.length) return null
	return (
		<details className="card group px-4 sm:px-5">
			<summary className="flex min-h-14 list-none items-center justify-between font-semibold [&::-webkit-details-marker]:hidden">
				הוסרו מהקבועים ({items.length})
				<ChevronDown size={20} aria-hidden="true" className="text-mute transition-transform group-open:rotate-180" />
			</summary>
			<Rows className="pb-2">
				{items.map(item => (
					<Row
						key={item.id}
						title={item.name}
						sub={<Money value={Math.abs(item.amount)} />}
						end={
							<Button
								size="sm"
								disabled={busy}
								aria-label={`להחזיר את ${item.name}`}
								onClick={() =>
									act(api => api.recurring({ id: item.id }).patch({ status: 'confirmed' }), { done: 'חזר לקבועים' })
								}
							>
								להחזיר
							</Button>
						}
					/>
				))}
			</Rows>
		</details>
	)
}

/** Just after a read the server is still looking for payments: the page asks again a few times. */
const Looking = () => {
	const router = useRouter()
	const [tries, setTries] = useState(0)
	useEffect(() => {
		if (tries >= 6) return
		const timer = setTimeout(() => {
			router.refresh()
			setTries(n => n + 1)
		}, 4_000)
		return () => clearTimeout(timer)
	}, [tries, router])
	return tries < 6 ? <Notice art="spark">עדיין עוברים על התנועות. הרשימה תתעדכן כאן לבד.</Notice> : null
}

const byAmount = (a: Item, b: Item) => a.amount - b.amount

export const FoundStep = ({
	items,
	payers,
	startDay,
	connected,
	searched,
	reading,
}: {
	items: Item[]
	payers: Payer[]
	startDay: number
	/** Whether any bank or card is connected. */
	connected: boolean
	/** Whether there was anything to look through: a bank, or the demo year. */
	searched: boolean
	/** A connection is being read, or finished a moment ago. */
	reading: boolean
}) => {
	const [open, setOpen] = useState<Item | null>(null)
	const [adding, setAdding] = useState<'out' | 'in' | null>(null)
	const sure = items.filter(i => i.status === 'confirmed' && i.amount < 0)
	const monthly = sure.filter(i => i.cadence !== 'yearly' && i.cadence !== 'installments').sort(byAmount)
	const plans = sure.filter(i => i.cadence === 'installments').sort(byAmount)
	const yearly = sure.filter(i => i.cadence === 'yearly').sort((a, b) => (a.nextOn < b.nextOn ? -1 : 1))
	const perMonth = -sumOf([...monthly, ...plans].map(monthlyShare))
	const perYear = -sumOf(yearly.map(i => i.amount))
	const incomes = items.filter(i => i.status === 'confirmed' && i.amount > 0).sort((a, b) => b.amount - a.amount)
	const questions = items.filter(i => i.status === 'suggested')
	const removed = items.filter(i => i.status === 'dismissed')
	const months = monthly.length + plans.length

	return (
		<Frame
			step={4}
			wide
			back={stepHref(connected ? 3 : 2)}
			title={
				sure.length
					? `${searched ? 'מצאנו ' : ''}${plural(sure.length, 'תשלום קבוע אחד', 'תשלומים קבועים')}`
					: 'מה יורד לך לבד?'
			}
			sub={
				sure.length
					? `${[
							months ? `${months === 1 ? 'אחד' : months} במהלך החודש` : '',
							yearly.length ? `${yearly.length === 1 ? 'אחד' : yearly.length} פעם בשנה` : '',
						]
							.filter(Boolean)
							.join(', ')}. לחיצה על תשלום פותחת אותו לתיקון.`
					: 'שכירות, ביטוחים, מנויים: כל מה שחוזר בלי לחשוב עליו'
			}
			aside={
				<>
					<Incomes items={incomes} payers={payers} searched={searched} onAdd={() => setAdding('in')} />
					<MonthStart startDay={startDay} hasSalary={incomes.some(i => i.incomeKind === 'salary' && !i.manual)} />
					<Removed items={removed} />
				</>
			}
			footer={
				<ButtonLink href={stepHref(5)} variant="primary" size="lg" wide>
					{sure.length ? 'נראה נכון' : 'להמשיך'}
				</ButtonLink>
			}
		>
			{reading ? <Looking /> : null}
			{sure.length ? (
				<div className="grid grid-cols-2 gap-3">
					<div className="rounded-[22px] bg-act-soft px-4 py-3.5">
						<p className="text-[15px]">כל חודש</p>
						<Money value={perMonth} className="text-[27px] leading-tight font-extrabold" />
					</div>
					<div className="rounded-[22px] bg-warn-soft px-4 py-3.5">
						<p className="text-[15px]">פעם בשנה</p>
						{yearly.length ? (
							<Money value={perYear} className="text-[27px] leading-tight font-extrabold" />
						) : (
							<p className="mt-1 leading-tight font-semibold">
								{questions.some(i => i.cadence === 'yearly')
									? 'מחכה לתשובה כאן למטה'
									: searched
										? 'לא מצאנו כאלה'
										: 'עוד אין כאלה'}
							</p>
						)}
					</div>
				</div>
			) : (
				<Card>
					<Empty
						art="home"
						title={searched ? 'עוד לא מצאנו תשלומים קבועים' : 'אפשר להתחיל מהגדולים'}
						action={
							<Button variant="primary" onClick={() => setAdding('out')}>
								להוסיף תשלום קבוע
							</Button>
						}
					>
						{searched
							? 'צריך לפחות כמה חודשים של תנועות. אפשר להוסיף ידנית, או לחזור כשתיגמר הקריאה.'
							: 'שכר דירה או משכנתא, ביטוח, אינטרנט. מה שיתווסף כאן ייכנס לתחזית.'}
					</Empty>
				</Card>
			)}
			<Questions items={questions} />
			<PaymentList title="כל חודש" items={monthly} onOpen={setOpen}>
				<Split items={monthly} />
			</PaymentList>
			<PaymentList title="עסקאות בתשלומים" items={plans} onOpen={setOpen} />
			<PaymentList title="פעם בשנה" items={yearly} onOpen={setOpen} />
			{sure.length ? (
				<Button variant="quiet" onClick={() => setAdding('out')}>
					<Plus size={20} aria-hidden="true" />
					חסר תשלום? להוסיף
				</Button>
			) : null}
			<EditPayment item={open} onClose={() => setOpen(null)} />
			<AddPayment open={adding !== null} start={adding ?? 'out'} onClose={() => setAdding(null)} />
		</Frame>
	)
}
