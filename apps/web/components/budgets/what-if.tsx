'use client'

import type { Api } from 'backend-api'
import { type Day, dayOfMonth } from 'core'
import { ArrowLeft } from 'lucide-react'
import { type FormEvent, type ReactNode, useState } from 'react'
import { useAct } from '@/lib/client'
import { dayMonth, relativeDay } from '@/lib/format'
import { Disc } from '../art'
import { AmountInput, Button, Card, CardHead, cx, Field, Input, Money, Notice, Segmented } from '../ui'
import { LineChart } from './line-chart'
import type { Overview } from './model'

type Mode = 'once' | 'monthly' | 'income'
type Result = NonNullable<Awaited<ReturnType<Api['what-if']['post']>>['data']>
interface Asked {
	mode: Mode
	signed: number
	on: Day
}

const MODES = [
	{ value: 'once', label: 'קנייה' },
	{ value: 'monthly', label: 'כל חודש' },
	{ value: 'income', label: 'הכנסה' },
] as const
const HINTS: Record<Mode, string> = {
	once: 'קנייה אחת גדולה, למשל מקרר או כרטיסי טיסה.',
	monthly: 'משהו שמתווסף או יורד כל חודש, למשל חוג, מנוי או הלוואה.',
	income: 'משכורת שעולה, פחות משמרות, לקוח שעזב.',
}

/** "היום", "מחר", else "ב-24 בדצמבר". */
const onDay = (day: Day, today: Day) => {
	const text = relativeDay(day, today)
	return /^\d/.test(text) ? `ב-${text}` : text
}

const Verdict = ({ asked, result, floor }: { asked: Asked; result: Result; floor: number }) => {
	const { left } = result.after
	const { lowest } = result.after
	if (asked.signed > 0)
		return (
			<Notice tone="good" art="coins" title="יישאר יותר">
				בשנה זה יוצא <Money value={result.yearly} className="font-bold" />.
			</Notice>
		)
	if (lowest && lowest.balance < 0)
		return (
			<Notice tone="bad" art="warn" title="החשבון יורד למינוס">
				ב-{dayMonth(lowest.on)} היתרה תהיה בערך <Money value={lowest.balance} className="font-bold" />.
			</Notice>
		)
	if (left < 0)
		return (
			<Notice tone="warn" art="warn" title="זה גדול ממה שיישאר החודש">
				חסרים בערך <Money value={-left} className="font-bold" />, והם יבואו ממה שכבר נמצא בחשבון.
			</Notice>
		)
	const usual = result.usualLeft + asked.signed
	if (asked.mode !== 'once' && usual < 0)
		return (
			<Notice tone="warn" art="warn" title="החודש זה נכנס, בחודש רגיל לא">
				בחודש רגיל יחסרו בערך <Money value={-usual} className="font-bold" />.
			</Notice>
		)
	if (floor > 0 && lowest && lowest.balance < floor)
		return (
			<Notice tone="warn" art="warn" title="נשאר פחות מהרצפה שנקבעה">
				ב-{dayMonth(lowest.on)} היתרה תרד מתחת ל-
				<Money value={floor} className="font-bold" />.
			</Notice>
		)
	return (
		<Notice tone="good" art="pig" title="זה נכנס">
			{asked.mode === 'once' ? (
				'גם אחרי הקנייה החודש נגמר בפלוס.'
			) : (
				<>
					בשנה זה יוצא <Money value={Math.abs(result.yearly)} className="font-bold" />.
				</>
			)}
		</Notice>
	)
}

const Compare = ({
	title,
	note,
	before,
	after,
}: {
	title: string
	note?: ReactNode
	before: number
	after: number | null
}) => (
	<div className="py-3.5">
		<p className="text-[15px] text-mute">{title}</p>
		<p className="flex flex-wrap items-baseline gap-x-2.5">
			{after === null ? (
				<Money value={before} className="text-[26px] font-extrabold" />
			) : (
				<>
					<Money value={before} className="text-[17px] text-mute" />
					<ArrowLeft size={18} aria-hidden="true" className="self-center text-mute" />
					<span className="sr-only">ואחרי השינוי</span>
					<Money value={after} className={cx('text-[26px] font-extrabold', after < 0 ? 'text-bad' : 'text-act')} />
				</>
			)}
		</p>
		{note ? <p className="text-[13.5px] text-mute">{note}</p> : null}
	</div>
)

/** Tries a change against this month's forecast. Nothing is saved. */
export const WhatIf = ({ overview, floor }: { overview: Overview; floor: number }) => {
	const { act, busy } = useAct()
	const { today, cycle } = overview
	const [mode, setMode] = useState<Mode>('once')
	const [amount, setAmount] = useState<number | null>(null)
	const [on, setOn] = useState<Day>(today)
	const [way, setWay] = useState<'less' | 'more'>('less')
	const [error, setError] = useState<{ amount?: string; on?: string }>({})
	const [answer, setAnswer] = useState<{ asked: Asked; result: Result } | null>(null)
	const clear = () => {
		setAnswer(null)
		setError({})
	}
	const ask = async (event: FormEvent) => {
		event.preventDefault()
		if (!amount) return setError({ amount: 'צריך לכתוב סכום גדול מאפס' })
		if (mode === 'once' && (on < today || on > cycle.end))
			return setError({ on: `אפשר לבדוק יום עד ${dayMonth(cycle.end)}, סוף החודש הזה` })
		const signed = way === 'less' || mode === 'once' ? -amount : amount
		const result = await act(api => api['what-if'].post(mode === 'once' ? { once: signed, on } : { monthly: signed }), {
			refresh: false,
		})
		if (result) setAnswer({ asked: { mode, signed, on }, result })
	}
	const before = overview.line.map(p => ({ on: p.on, value: p.balance }))
	const result = answer?.result
	return (
		<div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] lg:gap-5">
			<Card className="sm:!p-6">
				<div className="mb-4 flex items-center gap-3">
					<Disc name="spark" size={52} />
					<div>
						<h2 className="text-lg font-bold">מה יקרה אם</h2>
						<p className="text-[15px] text-mute">בודקים לפני שמחליטים. שום דבר לא נשמר.</p>
					</div>
				</div>
				<form onSubmit={ask} noValidate className="flex flex-col gap-4">
					<Segmented
						label="מה בודקים"
						value={mode}
						options={MODES}
						onChange={next => {
							setMode(next)
							clear()
						}}
					/>
					<p className="-mt-1 text-[15px] text-mute">{HINTS[mode]}</p>
					{mode === 'once' ? null : (
						<Segmented
							label="כיוון השינוי"
							value={way}
							options={
								mode === 'monthly'
									? [
											{ value: 'less', label: 'הוצאה חדשה' },
											{ value: 'more', label: 'הוצאה שיורדת' },
										]
									: [
											{ value: 'less', label: 'נכנס פחות' },
											{ value: 'more', label: 'נכנס יותר' },
										]
							}
							onChange={next => {
								setWay(next)
								clear()
							}}
						/>
					)}
					<Field label={mode === 'once' ? 'כמה זה עולה' : 'כמה בכל חודש'} error={error.amount}>
						{ids => (
							<AmountInput
								{...ids}
								value={amount}
								placeholder="0"
								onChange={value => {
									setAmount(value)
									clear()
								}}
							/>
						)}
					</Field>
					{mode === 'once' ? (
						<Field label="באיזה יום" error={error.on} hint="לפי היום שבו הכסף יוצא מהחשבון.">
							{ids => (
								<Input
									{...ids}
									type="date"
									value={on}
									min={today}
									max={cycle.end}
									onChange={event => {
										setOn(event.target.value)
										clear()
									}}
								/>
							)}
						</Field>
					) : null}
					<Button type="submit" variant="primary" busy={busy} wide>
						לבדוק
					</Button>
				</form>
			</Card>
			<div className="flex min-w-0 flex-col gap-4 lg:gap-5">
				<div aria-live="polite" className="flex flex-col gap-4 lg:gap-5">
					{answer ? <Verdict asked={answer.asked} result={answer.result} floor={floor} /> : null}
					<Card className="sm:!p-6">
						<div className="grid divide-y divide-line sm:grid-cols-2 sm:gap-x-8 sm:divide-y-0">
							<Compare title="יישאר בסוף החודש" before={overview.left} after={result ? result.after.left : null} />
							{overview.lowest ? (
								<Compare
									title="היתרה הכי נמוכה בדרך"
									before={overview.lowest.balance}
									after={result?.after.lowest ? result.after.lowest.balance : null}
									note={overview.daysLeft > 0 ? onDay((result?.after.lowest ?? overview.lowest).on, today) : null}
								/>
							) : null}
							{answer && answer.asked.mode !== 'once' ? (
								<Compare
									title="נשאר בחודש רגיל"
									before={answer.result.usualLeft}
									after={answer.result.usualLeft + answer.asked.signed}
									note="לפי ההכנסה הרגילה וההוצאות בשלושת החודשים האחרונים"
								/>
							) : null}
						</div>
					</Card>
				</div>
				<Card className="sm:!p-6">
					<CardHead title="היתרה בבנק עד סוף החודש" />
					{before.length > 1 ? (
						<LineChart
							today={today}
							label={
								result
									? 'גרף היתרה היומית בבנק עד סוף החודש, כמו עכשיו ועם השינוי'
									: 'גרף היתרה היומית בבנק עד סוף החודש'
							}
							series={[
								{
									name: 'כמו עכשיו',
									color: result ? 'var(--color-act-mid)' : 'var(--color-act)',
									dashed: Boolean(result),
									points: before,
								},
								...(result
									? [
											{
												name: 'עם השינוי',
												color: 'var(--color-act)',
												points: result.line.map(p => ({ on: p.on, value: p.balance })),
											},
										]
									: []),
							]}
						/>
					) : (
						<p className="text-mute">
							{before.length === 1
								? `היום ה-${dayOfMonth(today)} הוא היום האחרון של החודש, אז אין עוד מה לצייר.`
								: 'אין חשבון בנק עם יתרה, אז אפשר להשוות רק את מה שיישאר בסוף החודש.'}
						</p>
					)}
				</Card>
			</div>
		</div>
	)
}
