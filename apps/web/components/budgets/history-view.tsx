'use client'

import { CATEGORIES, INCOME_KINDS, type IncomeKind, INCOME_KIND_KEYS, sumOf } from 'core'
import Link from 'next/link'
import { dayMonth, monthYear, plural } from '@/lib/format'
import { CATEGORY_ART, Disc, INCOME_ART } from '../art'
import { Card, CardHead, Empty, Money, Notice, Row, Rows, TextLink } from '../ui'
import { type Budgets, type Month, type Overview, spendHref, spentIn } from './model'
import { MonthBars } from './month-bars'

const INCOME_COLORS = { salary: 'var(--color-act)', self: 'var(--color-warn-fill)', other: 'var(--color-good-fill)' }

const Legend = ({ items }: { items: { name: string; color?: string }[] }) => (
	<ul className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-sm text-mute">
		{items.map(item => (
			<li key={item.name} className="flex items-center gap-1.5">
				{item.color ? (
					<span aria-hidden="true" className="size-[11px] rounded-[4px]" style={{ background: item.color }} />
				) : (
					<span aria-hidden="true" className="w-4 border-t-2 border-dashed border-ink/55" />
				)}
				{item.name}
			</li>
		))}
	</ul>
)

const PastMonths = ({ budgets, months }: { budgets: Budgets; months: Month[] }) => {
	const { lines } = budgets
	const past = months.slice(0, -1)
	if (lines.length === 0)
		return (
			<Card>
				<Empty art="doc" title="אין עדיין עם מה להשוות" action={<TextLink href="/budgets">לקבוע תקציבים</TextLink>}>
					אחרי שקובעים תקציבים רואים כאן איך כל חודש היה מולם.
				</Empty>
			</Card>
		)
	const total = sumOf(lines.map(line => line.amount))
	const spentOf = (month: Month) => sumOf(lines.map(line => spentIn(month, line.category)))
	const inside = past.filter(month => spentOf(month) <= total).length
	return (
		<Card className="sm:!p-6">
			<CardHead title="החודשים מול התקציב של היום" />
			<p className="-mt-2 mb-4 text-[15px] text-mute">
				{past.length === 0
					? 'זה החודש הראשון שלך כאן. ההשוואה תתמלא מהחודש הבא.'
					: inside === past.length
						? 'בכל החודשים הקודמים ההוצאות היו בתוך התקציב.'
						: `ב-${inside} מתוך ${past.length} החודשים הקודמים ההוצאות היו בתוך התקציב.`}
			</p>
			<Legend
				items={[
					{ name: 'בתוך התקציב', color: 'var(--color-act-mid)' },
					{ name: 'מעל התקציב', color: 'var(--color-bad-fill)' },
					{ name: 'התקציב' },
				]}
			/>
			<MonthBars
				months={months}
				mark={total}
				label="ההוצאות בקטגוריות עם תקציב בכל חודש, מול סך התקציבים"
				parts={month => {
					const value = spentOf(month)
					return [
						{
							name: 'spent',
							value,
							color: value > total ? 'var(--color-bad-fill)' : 'var(--color-act-mid)',
						},
					]
				}}
			/>
			{past.length ? (
				<div className="mt-5 border-t border-line pt-2">
					<Rows>
						{lines.map(line => {
							const values = past.map(month => spentIn(month, line.category))
							const average = Math.round(sumOf(values) / values.length)
							const good = values.filter(value => value <= line.amount).length
							return (
								<div key={line.category} className="flex items-center gap-3 py-3">
									<Disc name={CATEGORY_ART[line.category]} />
									<div className="min-w-0 flex-1">
										<p className="truncate font-semibold">{CATEGORIES[line.category]}</p>
										<p className="text-[13.5px] text-mute">
											בממוצע <Money value={average} className={average > line.amount ? 'text-bad' : undefined} /> מול{' '}
											<Money value={line.amount} />
										</p>
									</div>
									<ul
										className="flex shrink-0 gap-1"
										aria-label={`${good} מתוך ${plural(past.length, 'חודש אחד', 'חודשים')} בתוך התקציב`}
									>
										{past.map((month, i) => {
											const inBudget = (values[i] as number) <= line.amount
											return (
												<li key={month.cycle.start} className="flex">
													<Link
														href={spendHref(month.cycle, line.category)}
														aria-label={`${monthYear(month.cycle.start)}, ${inBudget ? 'בתוך התקציב' : 'מעל התקציב'}`}
														title={monthYear(month.cycle.start)}
														className="flex h-11 w-6 items-center justify-center rounded-lg hover:bg-bg"
													>
														<span
															className={`flex size-[18px] items-center justify-center rounded-full text-[11px] font-bold ${
																inBudget ? 'bg-good-soft text-good' : 'bg-bad-fill text-white'
															}`}
														>
															{inBudget ? '✓' : '+'}
														</span>
													</Link>
												</li>
											)
										})}
									</ul>
								</div>
							)
						})}
					</Rows>
				</div>
			) : null}
		</Card>
	)
}

const Income = ({ budgets, overview, months }: { budgets: Budgets; overview: Overview; months: Month[] }) => {
	const { income } = overview
	const planned = sumOf(budgets.lines.map(line => line.amount))
	const expected = sumOf(overview.expectedIncome.map(due => due.amount))
	const kinds = overview.incomeByKind.filter(row => row.amount > 0)
	// Pay that swings by a tenth or more is worth planning by its low month.
	const swings = income.months >= 2 && income.low < income.typical * 0.9
	if (!income.typical && !overview.received && !expected)
		return (
			<Card>
				<Empty art="case" title="עוד לא נכנסה הכנסה">
					אחרי שמשכורת או תשלום אחר ייכנסו לחשבון, התוכנית תתבסס עליהם.
				</Empty>
			</Card>
		)
	return (
		<Card className="sm:!p-6">
			<CardHead title="על איזו הכנסה מתבססים" />
			<dl className="mb-4 grid grid-cols-2 gap-3">
				<div className="rounded-[20px] bg-bg p-3.5">
					<dt className="text-sm text-mute">חודש רגיל</dt>
					<dd className="text-[24px] font-extrabold text-act">
						<Money value={income.typical} />
					</dd>
				</div>
				<div className="rounded-[20px] bg-bg p-3.5">
					<dt className="text-sm text-mute">החודש הכי נמוך</dt>
					<dd className="text-[24px] font-extrabold">
						<Money value={income.low} />
					</dd>
				</div>
			</dl>
			<Legend
				items={[
					{ name: 'משכורת', color: INCOME_COLORS.salary },
					{ name: 'עצמאי', color: INCOME_COLORS.self },
					{ name: 'קצבאות ואחר', color: INCOME_COLORS.other },
					...(income.typical ? [{ name: 'חודש רגיל' }] : []),
				]}
			/>
			<MonthBars
				months={months}
				mark={income.typical}
				height={130}
				label="ההכנסות בכל חודש לפי סוג, מול חודש רגיל"
				parts={month => [
					{ name: 'other', value: month.income - month.salary - month.selfEmployed, color: INCOME_COLORS.other },
					{ name: 'self', value: month.selfEmployed, color: INCOME_COLORS.self },
					{ name: 'salary', value: month.salary, color: INCOME_COLORS.salary },
				]}
			/>
			<div className="mt-4 flex flex-col gap-3 text-[15px] leading-relaxed">
				<p>
					{income.months > 0
						? `חודש רגיל הוא האמצע של ${plural(income.months, 'החודש האחרון', 'החודשים האחרונים')} שנכנסה בהם הכנסה, אז חודש חריג אחד לא מזיז אותו.`
						: 'עוד אין חודש מלא של הכנסות, אז מתבססים רק על החודש הזה.'}
				</p>
				<p>
					התחזית לסוף החודש זהירה יותר: היא סופרת רק מה שכבר נכנס, ותשלומים שחוזרים בזמן קבוע. הכנסה שאין לה מועד קבוע
					נספרת רק אחרי שהיא נכנסת.
				</p>
				{planned > 0 && income.typical > 0 ? (
					planned > income.low ? (
						<Notice tone="warn" art="warn">
							בחודש נמוך ההכנסה לא מכסה את התקציבים. חסרים <Money value={planned - income.low} className="font-bold" />.
						</Notice>
					) : (
						<Notice tone={swings ? 'info' : 'good'} art="pig">
							גם בחודש הכי נמוך ההכנסה מכסה את התקציבים, ונשארים{' '}
							<Money value={income.low - planned} className="font-bold" /> לשאר ההוצאות.
						</Notice>
					)
				) : null}
			</div>
			<h3 className="mt-5 mb-1 font-bold">החודש</h3>
			<Rows>
				{kinds.map(row => (
					<Row
						key={row.kind}
						start={<Disc name={INCOME_ART[row.kind as IncomeKind]} />}
						title={INCOME_KIND_KEYS.includes(row.kind) ? INCOME_KINDS[row.kind] : INCOME_KINDS.other}
						sub="כבר נכנס"
						href={`/transactions?${new URLSearchParams({
							from: budgets.cycle.start,
							to: budgets.cycle.end,
							show: 'income',
						})}`}
						end={<Money value={row.amount} sign className="font-bold text-good" />}
					/>
				))}
				{overview.expectedIncome.map(due => (
					<Row
						key={`${due.key}-${due.on}`}
						start={<Disc name="coins" />}
						title={due.name}
						sub={`צפוי ב-${dayMonth(due.on)}${due.variable ? ', סכום משתנה' : ''}`}
						end={<Money value={due.amount} sign className="font-bold text-mute" />}
					/>
				))}
			</Rows>
		</Card>
	)
}

/** How earlier months did against today's budgets, and the income the plan stands on. */
export const HistoryView = ({
	budgets,
	overview,
	months,
}: {
	budgets: Budgets
	overview: Overview
	months: Month[]
}) => (
	<div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-2 lg:gap-5">
		<PastMonths budgets={budgets} months={months} />
		<Income budgets={budgets} overview={overview} months={months} />
	</div>
)
