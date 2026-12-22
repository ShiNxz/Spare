import { CATEGORIES, type Category, sumOf } from 'core'
import { Plus } from 'lucide-react'
import Link from 'next/link'
import { Art, CATEGORY_ART, Disc } from '@/components/art'
import { ButtonLink, Card, CardHead, Money, Ring, Row, Rows, TextLink } from '@/components/ui'
import { monthName } from '@/lib/format'
import { cx } from './text'
import type { BudgetLine, Overview } from './types'

export const Budgets = ({ lines, o }: { lines: BudgetLine[]; o: Overview }) => {
	const order = { over: 0, fast: 1, ok: 2 }
	const shown = [...lines].sort((a, b) => order[a.state] - order[b.state]).slice(0, 5)
	if (!lines.length)
		return (
			<Card>
				<CardHead title="לאן הלך הכסף">
					<TextLink href="/budgets">תקציב</TextLink>
				</CardHead>
				{o.byCategory.length ? (
					<Rows>
						{o.byCategory.slice(0, 4).map(c => (
							<Row
								key={c.category}
								href={`/transactions?category=${c.category}`}
								start={<Disc name={CATEGORY_ART[c.category]} size={40} />}
								title={CATEGORIES[c.category]}
								end={<Money value={c.amount} className="text-[17px] font-bold" />}
							/>
						))}
					</Rows>
				) : (
					<p className="text-mute">עוד לא יצא כסף החודש.</p>
				)}
				<p className="mt-2 mb-3 text-[15px] text-mute">תקציב לקטגוריה מראה כמה נשאר בה, ומתריע לפני שנגמר.</p>
				<ButtonLink href="/budgets" size="sm" wide>
					לקבוע תקציב ראשון
				</ButtonLink>
			</Card>
		)
	return (
		<Card>
			<CardHead title="תקציבים">
				<span className="text-[15px] text-mute">
					<Money value={sumOf(lines.map(l => l.spent))} /> מתוך <Money value={sumOf(lines.map(l => l.limit))} />
				</span>
			</CardHead>
			<ul className="grid grid-cols-3 gap-x-1.5 gap-y-4">
				{shown.map(line => {
					const percent = line.limit > 0 ? (line.spent / line.limit) * 100 : 101
					const name = CATEGORIES[line.category]
					return (
						<li key={line.category}>
							<Link href="/budgets" className="block rounded-2xl py-1 text-center hover:bg-bg">
								<Ring
									percent={percent}
									color={line.state === 'fast' ? 'var(--color-warn-fill)' : undefined}
									label={`${name}: ${Math.round(percent)} אחוז מהתקציב`}
								>
									<Art name={CATEGORY_ART[line.category]} size={31} />
								</Ring>
								<span className="mt-1 block px-0.5 text-sm leading-tight font-semibold">{name}</span>
								<span
									className={cx(
										'block text-[13px]',
										line.state === 'over' ? 'text-bad' : line.state === 'fast' ? 'text-warn' : 'text-mute',
									)}
								>
									{line.state === 'over' ? (
										<>
											חריגה <Money value={line.spent - line.limit} />
										</>
									) : (
										<>
											{line.state === 'fast' ? 'קצב מהיר, ' : ''}נשארו <Money value={line.limit - line.spent} />
										</>
									)}
								</span>
							</Link>
						</li>
					)
				})}
				<li>
					<Link href="/budgets" className="block rounded-2xl py-1 text-center hover:bg-bg">
						<span className="mx-auto flex size-[68px] items-center justify-center rounded-full border-2 border-dashed border-act-mid text-act">
							<Plus size={26} aria-hidden="true" />
						</span>
						<span className="mt-1 block text-sm font-semibold">
							{lines.length > shown.length ? `עוד ${lines.length - shown.length}` : 'תקציב חדש'}
						</span>
					</Link>
				</li>
			</ul>
		</Card>
	)
}

/** This month against the same number of days in the last one. */
export const Changes = ({ o, previousStart }: { o: Overview; previousStart: string | undefined }) => {
	const now = -o.spent
	const before = -o.spentSamePointBefore
	if (before <= 0 || !previousStart) return null
	const was = new Map(o.byCategoryBefore.map(c => [c.category as Category, c.amount]))
	const is = new Map(o.byCategory.map(c => [c.category as Category, c.amount]))
	const changes = [...new Set([...was.keys(), ...is.keys()])]
		.map(category => ({ category, by: (is.get(category) ?? 0) - (was.get(category) ?? 0) }))
		.filter(c => Math.abs(c.by) >= 50_00)
		.sort((a, b) => Math.abs(b.by) - Math.abs(a.by))
		.slice(0, 4)
	const gap = now - before
	const top = Math.max(now, before, 1)
	const last = monthName(previousStart)
	return (
		<Card>
			<CardHead title="מה השתנה מהחודש הקודם">
				<TextLink href="/trends">למגמות</TextLink>
			</CardHead>
			<p className="mb-3">
				{Math.abs(gap) < 50_00 ? (
					'ההוצאות עד היום כמעט זהות לאותו זמן בחודש הקודם.'
				) : (
					<>
						עד היום יצאו <Money value={Math.abs(gap)} className="font-bold" /> {gap > 0 ? 'יותר' : 'פחות'} מאשר באותו
						זמן בחודש הקודם.
					</>
				)}
			</p>
			<dl className="mb-2 grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-2 text-[15px]">
				{[
					{ name: monthName(o.today), value: now, color: 'var(--color-act)' },
					{ name: last, value: before, color: 'var(--color-act-pale)' },
				].map(bar => (
					<div key={bar.name} className="contents">
						<dt>{bar.name}</dt>
						<dd aria-hidden="true" className="h-5">
							<span
								className="block h-full origin-right rounded-[6px] [animation:grow_.5s_ease-out]"
								style={{ width: `${Math.max(1, (bar.value / top) * 100)}%`, background: bar.color }}
							/>
						</dd>
						<dd className="font-bold">
							<Money value={bar.value} />
						</dd>
					</div>
				))}
			</dl>
			{changes.length ? (
				<Rows>
					{changes.map(({ category, by }) => (
						<Row
							key={category}
							href={`/transactions?category=${category}`}
							start={<Disc name={CATEGORY_ART[category]} size={40} />}
							title={CATEGORIES[category]}
							end={
								<span
									className={cx('inline-flex items-center gap-1.5 font-semibold', by > 0 ? 'text-bad' : 'text-good')}
								>
									<Money value={Math.abs(by)} /> {by > 0 ? 'יותר' : 'פחות'}
								</span>
							}
						/>
					))}
				</Rows>
			) : null}
		</Card>
	)
}
