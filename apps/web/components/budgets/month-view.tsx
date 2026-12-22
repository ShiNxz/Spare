'use client'

import { CATEGORIES, type Category, daysBetween, SPEND_CATEGORIES, sumOf } from 'core'
import { Pencil, Plus } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { useAct } from '@/lib/client'
import { dayMonth, plural } from '@/lib/format'
import { Art, CATEGORY_ART, Disc } from '../art'
import { Button, Card, CardHead, Confirm, cx, Empty, IconButton, Money, Ring, Rows } from '../ui'
import { BudgetSheet, type BudgetTarget } from './budget-sheet'
import { type BudgetLine, type Budgets, type Month, paceOf, putBudget, spendHref, spentIn } from './model'

const PaceText = ({ line, budgets, today }: { line: BudgetLine; budgets: Budgets; today: string }) => {
	const pace = paceOf(line, budgets.cycle, today)
	if (pace.kind === 'over')
		return (
			<span className="font-medium text-bad">
				חריגה של <Money value={pace.by} />
			</span>
		)
	if (pace.kind === 'used') return <span className="text-warn">התקציב נגמר</span>
	if (pace.kind === 'fast')
		return <span className="font-medium text-warn">בקצב הזה נגמר ב-{dayMonth(pace.endsOn)}</span>
	if (pace.kind === 'edge') return <span className="text-mute">בקצב הזה נגמר בערך עם סוף החודש</span>
	if (today >= budgets.cycle.end) return <span className="text-good">נשאר במסגרת</span>
	return pace.spare > 0 ? (
		<span className="text-good">
			בקצב הזה יישארו <Money value={pace.spare} />
		</span>
	) : (
		<span className="text-good">במסגרת</span>
	)
}

const BudgetRow = ({
	line,
	budgets,
	today,
	onEdit,
}: {
	line: BudgetLine
	budgets: Budgets
	today: string
	onEdit: () => void
}) => {
	const name = CATEGORIES[line.category]
	const percent = line.limit > 0 ? (line.spent / line.limit) * 100 : 0
	return (
		<Card as="li" className="relative !p-3">
			<Link
				href={spendHref(budgets.cycle, line.category)}
				className="flex h-full min-w-0 items-center gap-3.5 rounded-2xl p-1 transition-colors hover:bg-bg"
			>
				<Ring
					percent={percent}
					size={72}
					stroke={7}
					color={percent <= 100 && line.state === 'fast' ? 'var(--color-warn-fill)' : undefined}
					label={`${name}: ${Math.round(percent)} אחוז מהתקציב`}
				>
					<Art name={CATEGORY_ART[line.category]} size={34} />
				</Ring>
				<span className="min-w-0 flex-1 leading-snug">
					<span className="block truncate pe-11 font-bold">{name}</span>
					<span className="block text-[15px]">
						<Money value={line.spent} className="font-bold" /> <span className="text-mute">מתוך</span>{' '}
						<Money value={line.limit} className="text-mute" />
					</span>
					<span className="block text-[13.5px]">
						<PaceText line={line} budgets={budgets} today={today} />
					</span>
					{line.carried > 0 ? (
						<span className="block text-[13.5px] text-mute">
							כולל <Money value={line.carried} /> שנשארו מהחודש שעבר
						</span>
					) : null}
				</span>
			</Link>
			<IconButton
				label={`עריכת התקציב של ${name}`}
				onClick={onEdit}
				className="absolute top-0.5 left-0.5 !size-11 !bg-transparent hover:!bg-act-soft"
			>
				<Pencil size={19} />
			</IconButton>
		</Card>
	)
}

const Dot = ({ color }: { color: string }) => (
	<span aria-hidden="true" className="size-[11px] shrink-0 rounded-[4px]" style={{ background: color }} />
)

const Glance = ({ budgets, today }: { budgets: Budgets; today: string }) => {
	const { lines, cycle } = budgets
	const limit = sumOf(lines.map(line => line.limit))
	const spent = sumOf(lines.map(line => line.spent))
	const left = limit - spent
	const daysLeft = daysBetween(today, cycle.end)
	const length = daysBetween(cycle.start, cycle.end) + 1
	const passed = Math.round(((length - daysLeft) / length) * 100)
	const used = limit > 0 ? Math.round((spent / limit) * 100) : 0
	const over = lines.filter(line => line.spent > line.limit).length
	const fast = lines.filter(line => line.state === 'fast').length
	const scale = Math.max(limit, spent)
	return (
		<Card className="sm:!p-6">
			<div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-2">
				<div>
					<p className="text-mute">{left >= 0 ? 'נשארו בתקציב' : 'חריגה מהתקציב'}</p>
					<p
						className={cx(
							'text-[54px] leading-[1.1] font-extrabold tracking-tight sm:text-[64px]',
							left >= 0 ? 'text-act' : 'text-bad',
						)}
					>
						<Money value={Math.abs(left)} />
					</p>
				</div>
				<p className="pb-2 text-[15.5px]">
					{daysLeft === 0 ? 'היום האחרון של החודש' : plural(daysLeft, 'נשאר יום אחד', 'ימים עד סוף החודש')}
					{left > 0 && daysLeft > 0 ? (
						<>
							, עד <Money value={Math.floor(left / daysLeft)} className="font-bold" /> ביום
						</>
					) : null}
					{over || fast ? (
						<span className="block text-mute">
							{[
								over ? plural(over, 'תקציב אחד בחריגה', 'תקציבים בחריגה') : '',
								fast ? plural(fast, 'אחד נגמר מהר מדי', 'נגמרים מהר מדי') : '',
							]
								.filter(Boolean)
								.join(', ')}
						</span>
					) : (
						<span className="block text-good">כל התקציבים במסגרת</span>
					)}
				</p>
			</div>
			<div className="relative mt-5 pb-6">
				<div
					role="img"
					aria-label={`${used} אחוז מהתקציב כבר יצאו, ועברו ${passed} אחוז מהחודש`}
					className="flex h-8 gap-[3px] overflow-hidden rounded-xl bg-track sm:h-10"
				>
					<span className="bg-act" style={{ flex: `${Math.min(spent, limit)} 1 0` }} />
					{left > 0 ? <span className="bg-good-fill" style={{ flex: `${left} 1 0` }} /> : null}
					{left < 0 ? <span className="bg-bad-fill" style={{ flex: `${-left} 1 0` }} /> : null}
				</div>
				{daysLeft > 0 && scale > 0 ? (
					<span
						aria-hidden="true"
						className="absolute top-[-5px] flex h-[52px] flex-col items-center sm:h-[60px]"
						style={{ right: `${(passed * limit) / scale}%` }}
					>
						<span className="w-[3px] flex-1 rounded-full bg-ink" />
						<span className="absolute top-full -mt-1 w-12 text-center text-[13px] text-mute">היום</span>
					</span>
				) : null}
			</div>
			<dl className="mt-2 grid grid-cols-3 gap-2 text-[14px]">
				<div>
					<dt className="text-mute">תוקצב</dt>
					<dd className="text-[17px] font-bold">
						<Money value={limit} />
					</dd>
				</div>
				<div>
					<dt className="flex items-center gap-1.5 text-mute">
						<Dot color="var(--color-act)" />
						יצא
					</dt>
					<dd className="text-[17px] font-bold">
						<Money value={spent} />
					</dd>
				</div>
				<div>
					<dt className="flex items-center gap-1.5 text-mute">
						<Dot color={left >= 0 ? 'var(--color-good-fill)' : 'var(--color-bad-fill)'} />
						{left >= 0 ? 'נשאר' : 'חריגה'}
					</dt>
					<dd className="text-[17px] font-bold">
						<Money value={Math.abs(left)} />
					</dd>
				</div>
			</dl>
		</Card>
	)
}

/** This month: what was set, what went out, and every category with a budget and without one. */
export const MonthView = ({
	budgets,
	months,
	today,
}: {
	budgets: Budgets
	/** Oldest first, this month last. */
	months: Month[]
	today: string
}) => {
	const { act, busy } = useAct()
	const [target, setTarget] = useState<BudgetTarget | null>(null)
	const [removing, setRemoving] = useState<BudgetLine | null>(null)
	const usual = budgets.usual as Record<string, number>
	const here = months.at(-1)
	const taken = new Set(budgets.lines.map(line => line.category))
	const free = SPEND_CATEGORIES.filter(key => !taken.has(key))
	const without = free
		.map(category => ({
			category,
			spent: here ? spentIn(here, category) : 0,
			usual: usual[category] ?? 0,
		}))
		.filter(row => row.spent > 0 || row.usual > 0)
		.sort((a, b) => Math.max(b.usual, b.spent) - Math.max(a.usual, a.spent))
	const offers = without.filter(row => row.usual > 0)
	const lines = [...budgets.lines].sort((a, b) => b.spent / (b.limit || 1) - a.spent / (a.limit || 1))
	const accept = ([first, ...rest]: { category: Category; usual: number }[]) =>
		first &&
		act(
			async api => {
				// One after the other: every save also re-checks the alerts, and two checks at once could write one twice.
				let last = await putBudget(api, first.category, first.usual)
				for (const row of rest) {
					if (last.error) break
					last = await putBudget(api, row.category, row.usual)
				}
				return last
			},
			{ done: plural(rest.length + 1, 'התקציב נוסף', 'תקציבים נוספו') },
		)
	return (
		<>
			<div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] lg:gap-5">
				<div className="flex min-w-0 flex-col gap-4 lg:gap-5">
					{lines.length ? (
						<>
							<Glance budgets={budgets} today={today} />
							<section aria-label="התקציבים שלי">
								<div className="mb-3 flex items-center justify-between px-1">
									<h2 className="text-lg font-bold">התקציבים שלי</h2>
									<Button size="sm" variant="quiet" onClick={() => setTarget({})} disabled={free.length === 0}>
										<Plus size={18} aria-hidden="true" />
										תקציב חדש
									</Button>
								</div>
								<ul className="grid gap-3 md:grid-cols-2">
									{lines.map(line => (
										<BudgetRow
											key={line.category}
											line={line}
											budgets={budgets}
											today={today}
											onEdit={() => setTarget({ line })}
										/>
									))}
								</ul>
							</section>
						</>
					) : (
						<Card>
							<Empty
								art="coins"
								title="עוד אין תקציבים"
								action={
									<div className="flex flex-wrap justify-center gap-3">
										{offers.length ? (
											<Button variant="primary" busy={busy} onClick={() => accept(offers)}>
												לקבוע לפי ההוצאות שלי
											</Button>
										) : null}
										<Button onClick={() => setTarget({})}>לבחור קטגוריה</Button>
									</div>
								}
							>
								קובעים כמה להוציא בכל תחום, ורואים כל יום כמה נשאר ואם הקצב מתאים.
							</Empty>
						</Card>
					)}
				</div>
				{without.length ? (
					<Card>
						<CardHead title="בלי תקציב">
							<span className="text-sm text-mute">
								<Money value={sumOf(without.map(row => row.spent))} /> החודש
							</span>
						</CardHead>
						{offers.length > 1 ? (
							<div className="mb-2 rounded-[20px] bg-act-soft p-4">
								<p className="mb-3 text-[15px]">
									לפי שלושת החודשים האחרונים, אפשר לקבוע כאן תקציבים של{' '}
									<Money value={sumOf(offers.map(row => row.usual))} className="font-bold" /> לחודש.
								</p>
								<Button wide variant="primary" size="sm" busy={busy} onClick={() => accept(offers)}>
									לאשר את כל {offers.length} ההצעות
								</Button>
							</div>
						) : null}
						<Rows>
							{without.map(row => (
								<div key={row.category} className="flex min-h-16 items-center gap-2 py-2">
									<Link
										href={spendHref(budgets.cycle, row.category)}
										className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl hover:bg-bg"
									>
										<Disc name={CATEGORY_ART[row.category]} />
										<span className="min-w-0">
											<span className="block truncate font-semibold">{CATEGORIES[row.category]}</span>
											<span className="block text-[13.5px] text-mute">
												{row.spent > 0 ? (
													<>
														<Money value={row.spent} /> החודש
													</>
												) : (
													'עוד לא יצא החודש'
												)}
											</span>
										</span>
									</Link>
									{row.usual > 0 ? (
										<Button
											size="sm"
											disabled={busy}
											className="min-h-11"
											onClick={() => accept([row])}
											aria-label={`לקבוע ל${CATEGORIES[row.category]} את התקציב המוצע`}
										>
											<Plus size={16} aria-hidden="true" />
											<Money value={row.usual} />
										</Button>
									) : null}
									<IconButton
										label={`סכום אחר ל${CATEGORIES[row.category]}`}
										onClick={() => setTarget({ category: row.category })}
										className="-me-2 !size-11"
									>
										<Pencil size={18} />
									</IconButton>
								</div>
							))}
						</Rows>
					</Card>
				) : null}
			</div>
			<BudgetSheet
				target={target}
				onClose={() => setTarget(null)}
				free={free}
				usual={usual}
				months={months}
				onRemove={line => {
					setTarget(null)
					setRemoving(line)
				}}
			/>
			<Confirm
				open={removing !== null}
				onClose={() => setRemoving(null)}
				title={removing ? `להסיר את התקציב של ${CATEGORIES[removing.category]}?` : ''}
				yes="להסיר"
				danger
				busy={busy}
				onYes={() =>
					removing &&
					act(api => putBudget(api, removing.category, 0), { done: 'התקציב הוסר' }).then(
						done => done && setRemoving(null),
					)
				}
			>
				התנועות נשארות. אפשר לקבוע תקציב חדש בכל רגע.
			</Confirm>
		</>
	)
}
