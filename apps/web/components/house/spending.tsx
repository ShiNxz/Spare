'use client'

import { type Category, CATEGORIES } from 'core'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import Link from 'next/link'
import { Avatar, CATEGORY_ART, Disc } from '@/components/art'
import { Card, cx, Empty, Money, Row, Rows, StackBar } from '@/components/ui'
import { plural, relativeDay } from '@/lib/format'
import { colorOf, cycleName, type House, type HousePage } from './types'

type Item = House['month'][number]
type View = 'category' | 'date'
const total = (rows: readonly Item[]) => -rows.reduce((sum, row) => sum + row.amount, 0)

/** What is unusual about how a purchase is split, if anything. */
const splitNote = (row: Item, members: number) => {
	if (!row.among.length) return ', מלפני הכניסה לבית ולכן לא מתחלק'
	if (row.among.length === 1 && members > 1) return ', מלפני הכניסה האחרונה של השאר לבית ולכן לא מתחלק'
	return Object.keys(row.parts ?? {}).length ? ', חלוקה מיוחדת' : ''
}

const href = (on: string | null, by: View) => {
	const query = new URLSearchParams()
	if (on) query.set('on', on)
	if (by === 'date') query.set('by', 'date')
	return query.size ? `/house?${query}` : '/house'
}
const Turn = ({ to, by, back }: { to: string | null; by: View; back?: boolean }) => {
	const Icon = back ? ChevronRight : ChevronLeft
	const style = 'flex size-11 items-center justify-center rounded-full'
	return to ? (
		<Link
			href={href(to, by)}
			scroll={false}
			aria-label={back ? 'החודש הקודם' : 'החודש הבא'}
			className={cx(style, 'bg-act-soft text-act hover:bg-track')}
		>
			<Icon size={22} />
		</Link>
	) : (
		<span aria-hidden="true" className={cx(style, 'text-act-pale')}>
			<Icon size={22} />
		</span>
	)
}

/** What was spent together in a month: how much each paid, then everything by category or by date. */
export const Spending = ({ page, house, by }: { page: HousePage; house: House; by: View }) => {
	const { month: rows, members } = house
	const here = page.next ? page.cycle.start : null
	const paid = members.map((m, i) => ({ ...m, i, value: total(rows.filter(r => r.userId === m.id)) }))
	const groups = [...new Set(rows.map(r => r.category))]
		.map(category => {
			const list = rows.filter(r => r.category === category)
			return { category, list, sum: total(list) }
		})
		.sort((a, b) => b.sum - a.sum)
	const line = (row: Item, dated = true) => {
		const i = members.findIndex(m => m.id === row.userId)
		const who = members[i]
		return (
			<Row
				key={row.id}
				href={`/transactions/${row.id}`}
				start={dated ? <Disc name={CATEGORY_ART[row.category as Category]} size={42} /> : undefined}
				title={row.name}
				sub={`${relativeDay(row.on)}${splitNote(row, members.length)}`}
				end={
					<span className="flex items-center gap-2.5">
						<Avatar name={`שולם על ידי ${who?.me ? 'אני' : (who?.name ?? '')}`} index={i} size={26} />
						<Money
							value={-row.amount}
							className={cx('min-w-[68px] text-end font-bold', row.amount > 0 && 'text-good')}
						/>
					</span>
				}
			/>
		)
	}
	return (
		<Card label="מה שילמנו יחד">
			<div className="flex items-center justify-between gap-2">
				<Turn to={page.previous} by={by} back />
				<div className="text-center">
					<h2 className="text-lg font-bold">מה שילמנו יחד</h2>
					<p className="text-[15px] text-mute">{cycleName(page.cycle)}</p>
				</div>
				<Turn to={page.next} by={by} />
			</div>
			{rows.length ? (
				<>
					<p className="my-3 text-center text-[34px] font-extrabold leading-none">
						<Money value={total(rows)} />
					</p>
					<StackBar
						label={`מי שילם: ${paid
							.map(m => `${m.name} ${Math.round((Math.max(0, m.value) / Math.max(1, total(rows))) * 100)} אחוז`)
							.join(', ')}`}
						parts={paid.map(m => ({ value: m.value, color: colorOf(m.i) }))}
					/>
					<ul className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-[15px]">
						{paid.map(m => (
							<li key={m.id} className="flex items-center gap-2">
								<span aria-hidden="true" className="size-3 rounded-full" style={{ background: colorOf(m.i) }} />
								{m.name} <Money value={m.value} className="font-semibold" />
							</li>
						))}
					</ul>
					<nav aria-label="סידור הרשימה" className="mt-4 mb-1 flex gap-1 rounded-[20px] bg-track p-[5px]">
						{(
							[
								['category', 'לפי קטגוריה'],
								['date', 'לפי תאריך'],
							] as const
						).map(([value, label]) => (
							<Link
								key={value}
								href={href(here, value)}
								scroll={false}
								aria-current={by === value ? 'true' : undefined}
								className={cx(
									'flex min-h-11 flex-1 items-center justify-center rounded-2xl text-[15px] font-semibold',
									by === value ? 'bg-act text-white' : 'hover:bg-white/60',
								)}
							>
								{label}
							</Link>
						))}
					</nav>
					{by === 'date' ? (
						<Rows>{rows.map(row => line(row))}</Rows>
					) : (
						<div className="divide-y divide-line">
							{groups.map(group => (
								<details key={group.category} className="group">
									<summary className="-mx-2 flex min-h-[68px] list-none items-center gap-3 rounded-2xl px-2 py-2 hover:bg-bg [&::-webkit-details-marker]:hidden">
										<Disc name={CATEGORY_ART[group.category as Category]} size={44} />
										<span className="min-w-0 flex-1">
											<span className="flex items-baseline justify-between gap-2">
												<span className="truncate font-semibold">{CATEGORIES[group.category as Category]}</span>
												<Money value={group.sum} className={cx('font-bold', group.sum < 0 && 'text-good')} />
											</span>
											<span className="mt-1.5 flex items-center gap-3">
												<span className="text-[13.5px] text-mute">
													{plural(group.list.length, 'הוצאה אחת', 'הוצאות')}
												</span>
												<span className="flex-1">
													<span
														className="block"
														style={{
															width: `${Math.max(4, (Math.max(0, group.sum) / Math.max(1, groups[0]?.sum ?? 1)) * 100)}%`,
														}}
													>
														<StackBar
															height={8}
															label={members
																.filter(m => group.list.some(r => r.userId === m.id))
																.map(m => m.name)
																.join(' ו')}
															parts={members.map((m, i) => ({
																value: total(group.list.filter(r => r.userId === m.id)),
																color: colorOf(i),
															}))}
														/>
													</span>
												</span>
											</span>
										</span>
										<ChevronDown
											aria-hidden="true"
											size={20}
											className="shrink-0 text-mute transition-transform group-open:rotate-180"
										/>
									</summary>
									<div className="divide-y divide-line pb-2 ps-[56px]">{group.list.map(row => line(row, false))}</div>
								</details>
							))}
						</div>
					)}
				</>
			) : (
				<Empty art="cart" title="אין הוצאות משותפות בחודש הזה">
					פותחים הוצאה בתנועות ומסמנים אותה כמשותפת, או קובעים כאן אילו עסקים תמיד משותפים.
				</Empty>
			)}
		</Card>
	)
}
