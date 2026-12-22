import { INCOME_KINDS, sumOf } from 'core'
import { Disc, INCOME_ART } from '@/components/art'
import { Card, CardHead, Money, Row, Rows, TextLink } from '@/components/ui'
import { monthName, relativeDay } from '@/lib/format'
import { Swatch } from './text'
import type { Month, Overview } from './types'

const PARTS = [
	{ key: 'salary', name: 'משכורת', color: 'var(--color-act)' },
	{ key: 'selfEmployed', name: 'כעצמאי', color: 'var(--color-warn-fill)' },
	{ key: 'rest', name: 'אחר', color: 'var(--color-act-pale)' },
] as const

export const Income = ({ o, months }: { o: Overview; months: Month[] }) => {
	const kinds = o.incomeByKind.filter(k => k.amount > 0)
	const past = months
		.filter(m => m.income > 0)
		.map(m => ({
			start: m.cycle.start,
			income: m.income,
			salary: m.salary,
			selfEmployed: m.selfEmployed,
			rest: Math.max(0, m.income - m.salary - m.selfEmployed),
		}))
	const top = past.reduce((max, m) => Math.max(max, m.income), 1)
	const used = PARTS.filter(part => past.some(m => m[part.key] > 0))
	const irregular = o.income.months >= 3 && o.income.low < o.income.typical * 0.8
	return (
		<Card>
			<CardHead title="הכנסות החודש">
				<Money value={o.received} sign className={`text-lg font-bold ${o.received > 0 ? 'text-good' : 'text-mute'}`} />
			</CardHead>
			{kinds.length || o.expectedIncome.length ? (
				<Rows>
					{kinds.map(k => (
						<Row
							key={k.kind}
							href={`/transactions?show=income&incomeKind=${k.kind}`}
							start={<Disc name={INCOME_ART[k.kind]} size={40} />}
							title={INCOME_KINDS[k.kind]}
							end={<Money value={k.amount} sign className="font-bold text-good" />}
						/>
					))}
					{o.expectedIncome.map(i => (
						<Row
							key={i.key + i.on}
							href="/recurring"
							start={<Disc name="coins" size={40} />}
							title={<bdi>{i.name}</bdi>}
							sub={`עוד לא נכנס, צפוי ${relativeDay(i.on, o.today)}`}
							end={<Money value={i.amount} className="font-bold text-mute" />}
						/>
					))}
				</Rows>
			) : (
				<p className="text-mute">
					עוד לא נכנס כסף החודש.{' '}
					{o.income.typical > 0 ? (
						<>
							בדרך כלל נכנסים בערך <Money value={o.income.typical} />.
						</>
					) : (
						'אם יש משכורת בבנק אחר, כדאי לחבר גם אותו.'
					)}
				</p>
			)}
			{!kinds.length && o.income.typical === 0 ? (
				<TextLink href="/settings/accounts" className="mt-2 inline-block">
					לחבר חשבון
				</TextLink>
			) : null}
			{past.length > 1 ? (
				<div className="mt-3 border-t border-line pt-4">
					<div
						role="img"
						aria-label={`הכנסות ב-${past.length} החודשים האחרונים, מתוכן ${used.map(u => u.name).join(', ')}`}
						className="flex h-24 items-end gap-2"
					>
						{past.map(m => (
							<div key={m.start} className="flex h-full min-w-0 flex-1 flex-col justify-end gap-1 text-center">
								<div
									className="mx-auto flex w-full max-w-9 flex-col-reverse gap-0.5"
									style={{ height: `${(m.income / top) * 76}%` }}
								>
									{PARTS.filter(part => m[part.key] > 0).map(part => (
										<span
											key={part.key}
											className="min-h-[3px] rounded-[5px]"
											style={{ flex: `${m[part.key]} 1 0`, background: part.color }}
										/>
									))}
								</div>
								<span className="truncate text-xs text-mute">{monthName(m.start).slice(0, 3)}</span>
							</div>
						))}
					</div>
					{used.length > 1 ? (
						<p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13.5px] text-mute">
							{used.map(u => (
								<span key={u.key} className="inline-flex items-center gap-1.5">
									<Swatch color={u.color} />
									{u.name}
								</span>
							))}
						</p>
					) : null}
				</div>
			) : null}
			{irregular ? (
				<p className="mt-3 rounded-2xl bg-warn-soft px-3.5 py-3 text-[15px]">
					ההכנסה משתנה מחודש לחודש: בדרך כלל <Money value={o.income.typical} />, ובחודש הנמוך{' '}
					<Money value={o.income.low} />. בטוח יותר לתכנן לפי הנמוך.
				</p>
			) : sumOf(kinds.map(k => k.amount)) > 0 && o.income.months >= 3 ? (
				<p className="mt-3 text-[15px] text-mute">
					בחודש רגיל נכנסים בערך <Money value={o.income.typical} />.
				</p>
			) : null}
		</Card>
	)
}
