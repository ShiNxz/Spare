'use client'
import { addDays, type Category, dayOfMonth, type Day, sumOf, weekday } from 'core'
import { useState } from 'react'
import { Art, CATEGORY_ART, Disc } from '@/components/art'
import { Card, cx, Money, Row, Rows, TextLink } from '@/components/ui'
import { dayMonth, monthName, plural, relativeDay } from '@/lib/format'
import { artOf } from './text'
import type { Calendar, RecurringItem } from './types'

const TINT: Partial<Record<Category, string>> = {
	home: '#FFF1D9',
	groceries: '#DDF5E8',
	eating: '#FFEBD6',
	transport: '#DFEBFF',
	bills: '#FFF6D2',
	communication: '#E3F3FB',
	insurance: '#EFE8FF',
	health: '#FFE6E9',
	kids: '#FBEBDD',
	shopping: '#FFE8F1',
	leisure: '#FFE9E2',
	subscriptions: '#FFE6E2',
	travel: '#DFEBFF',
	loans: '#FFF6D2',
	taxes: '#E2F3EB',
	donations: '#FFE8F1',
}

/** What leaves by itself: the month as a calendar on a computer, and the next ones in line. */
export const Automatic = ({ calendar, next, today }: { calendar: Calendar; next: RecurringItem[]; today: Day }) => {
	const out = [
		...calendar.done.filter(d => d.amount < 0).map(d => ({ ...d, paid: true })),
		...calendar.due.filter(d => d.amount < 0).map(d => ({ ...d, paid: false })),
	]
	const all = -sumOf(out.map(d => d.amount))
	const left = -sumOf(out.filter(d => !d.paid).map(d => d.amount))
	return (
		<Card className="!pb-2" label="תשלומים קבועים">
			<div className="mb-3 flex items-baseline justify-between gap-3">
				<h2 className="text-lg font-bold">
					<span className="lg:hidden">הקבועים הבאים</span>
					<span className="hidden lg:inline">מה יורד לבד ב{monthName(calendar.from)}</span>
				</h2>
				<span className="hidden text-[15px] text-mute lg:inline">
					{left > 0 ? (
						<>
							עוד <Money value={left} /> מתוך <Money value={all} />
						</>
					) : all > 0 ? (
						<>
							ירדו <Money value={all} />, ואין עוד החודש
						</>
					) : null}
				</span>
				<TextLink href="/recurring" className="lg:hidden">
					לכולם
				</TextLink>
			</div>
			<div className="hidden lg:block">
				<MonthGrid from={calendar.from} to={calendar.to} today={today} items={out} />
				<div className="mt-5 mb-1 flex items-baseline justify-between border-t border-line pt-4">
					<h3 className="font-bold">הבאים בתור</h3>
					<TextLink href="/recurring">לכולם</TextLink>
				</div>
			</div>
			{next.length ? (
				<Rows>
					{next.map(item => (
						<Row
							key={item.id}
							href={`/recurring/${item.id}`}
							start={<Disc name={artOf(item.category)} />}
							title={<bdi>{item.name}</bdi>}
							sub={item.account ?? 'נוסף ידנית'}
							end={
								<>
									<span className="block text-[17px] font-bold">
										{item.variable ? <span className="text-sm font-normal text-mute">בערך </span> : null}
										<Money value={Math.abs(item.amount)} />
									</span>
									<span className="block text-[13.5px] text-mute">{relativeDay(item.nextOn, today)}</span>
								</>
							}
						/>
					))}
				</Rows>
			) : (
				<p className="pb-3 text-mute">עוד לא זוהו תשלומים קבועים. הם יופיעו כאן אחרי חודשיים של תנועות.</p>
			)}
		</Card>
	)
}

const MonthGrid = ({
	from,
	to,
	today,
	items,
}: {
	from: Day
	to: Day
	today: Day
	items: { on: Day; name: string; amount: number; category: string; paid: boolean }[]
}) => {
	const [picked, setPicked] = useState<Day | null>(null)
	const days: Day[] = []
	for (let day = from; day <= to; day = addDays(day, 1)) days.push(day)
	const on = (day: Day) => items.filter(item => item.on === day)
	const chosen = picked ? on(picked) : []
	return (
		<>
			<div className="grid grid-cols-7 gap-1.5 text-center text-[15px]">
				{['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'].map(name => (
					<span key={name} aria-hidden="true" className="text-[13px] text-mute">
						{name}
					</span>
				))}
				{Array.from({ length: weekday(from) }, (_, i) => (
					<span key={i} />
				))}
				{days.map(day => {
					const here = on(day)
					const first = here[0]
					const now = day === today
					const base = 'relative flex h-[56px] flex-col items-center justify-center gap-px rounded-[14px]'
					if (!first)
						return (
							<span
								key={day}
								aria-current={now ? 'date' : undefined}
								className={cx(base, now ? 'bg-act font-bold text-white' : day < today ? 'text-mute' : 'text-ink')}
							>
								{dayOfMonth(day)}
							</span>
						)
					return (
						<button
							key={day}
							type="button"
							aria-pressed={picked === day}
							aria-label={`${dayMonth(day)}: ${here.map(item => item.name).join(', ')}${first.paid ? ', ירד' : ''}`}
							onClick={() => setPicked(picked === day ? null : day)}
							onMouseEnter={() => setPicked(day)}
							className={cx(
								base,
								'font-bold',
								picked === day
									? 'shadow-[inset_0_0_0_2px_var(--color-act)]'
									: now && 'shadow-[inset_0_0_0_2px_var(--color-ink)]',
							)}
							style={{ background: TINT[first.category as Category] ?? 'var(--color-act-soft)' }}
						>
							<span className={first.paid && !now ? 'opacity-55' : ''}>
								<Art name={CATEGORY_ART[first.category as Category] ?? 'box'} size={23} />
							</span>
							<span className="text-[12.5px] leading-none">{dayOfMonth(day)}</span>
							{here.length > 1 ? (
								<span className="absolute top-1 left-1 flex size-[18px] items-center justify-center rounded-full bg-white text-[11px]">
									{here.length}
								</span>
							) : null}
						</button>
					)
				})}
			</div>
			<p aria-live="polite" className="mt-3 min-h-6 text-[15px]">
				{picked && chosen.length ? (
					<>
						<strong>{dayMonth(picked)}:</strong>{' '}
						{chosen.map((item, i) => (
							<span key={i}>
								{i ? ', ' : ''}
								<bdi>{item.name}</bdi> <Money value={-item.amount} />
							</span>
						))}
					</>
				) : (
					<span className="text-mute">
						{items.length
							? `${plural(items.length, 'תשלום אחד', 'תשלומים')} החודש. מעבר על יום מראה מה ירד בו.`
							: 'אין תשלומים קבועים החודש.'}
					</span>
				)}
			</p>
		</>
	)
}
