import { CATEGORIES, sumOf } from 'core'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { type ArtName, CATEGORY_ART, Disc } from '@/components/art'
import { Card, Money, StackBar } from '@/components/ui'
import { dayMonth, monthName, plural } from '@/lib/format'
import { Legend, MonthChart } from './charts'
import {
	average,
	changesOf,
	IN_COLOR,
	incomeOf,
	incomeSeries,
	isFull,
	type Month,
	nameOf,
	net,
	point,
	share,
	topMerchants,
} from './model'
import { cx, Stat, UsualBar } from './parts'

const Chapter = ({ art, title, children }: { art: ArtName; title: string; children: ReactNode }) => (
	<Card label={title} className="lg:mb-6 lg:break-inside-avoid lg:p-6">
		<div className="mb-3 flex items-center gap-3">
			<Disc name={art} size={48} />
			<h2 className="text-lg font-bold leading-tight">{title}</h2>
		</div>
		<div className="flex flex-col gap-3 text-[16.5px] leading-relaxed">{children}</div>
	</Card>
)

export const YearView = ({ year, months, today }: { year: string; months: readonly Month[]; today: string }) => {
	const full = months.filter(m => isFull(m, today))
	const income = sumOf(months.map(m => m.income))
	const spent = sumOf(months.map(m => m.spent))
	const left = income - spent
	const running = months.some(m => m.cycle.end >= today)
	const first = months[0] as Month
	const fromStart = first.cycle.start.slice(5, 7) === '01' && isFull(first, today)

	const categories = new Map<Month['categories'][number]['category'], number>()
	for (const m of months)
		for (const c of m.categories) categories.set(c.category, (categories.get(c.category) ?? 0) + c.amount)
	const top = [...categories].sort((a, b) => b[1] - a[1]).slice(0, 6)
	const kinds = incomeSeries(months)

	const by = (pick: (m: Month) => number) => [...full].sort((a, b) => pick(b) - pick(a))
	const dearest = by(m => m.spent)[0]
	const best = by(net)[0]
	const lean = by(net).at(-1)
	const dearChange = dearest
		? changesOf(
				dearest,
				full.filter(m => m !== dearest),
				today,
			).find(c => c.diff > 0)
		: undefined

	const merchants = topMerchants(months)
	const everyday = merchants.filter(m => !m.fixed)
	const often = [...everyday].sort((a, b) => b.count - a.count)[0]
	const fixed = sumOf(months.map(m => m.fixed))
	const topFixed = merchants.find(m => m.fixed)
	const single = months
		.flatMap(m => m.merchants.filter(x => !x.fixed && x.count === 1).map(x => ({ ...x, month: m })))
		.sort((a, b) => b.amount - a.amount)[0]

	// The start of the year against its end, only when the two do not share a month.
	const early = full.slice(0, 3)
	const late = full.slice(-3)
	const moved =
		full.length >= 6
			? [...categories.keys()]
					.map(category => {
						const of = (list: readonly Month[]) =>
							average(list, m => m.categories.find(c => c.category === category)?.amount ?? 0)
						return { category, from: of(early), to: of(late), diff: of(late) - of(early) }
					})
					.sort((a, b) => b.diff - a.diff)
			: []
	const up = moved[0] && moved[0].diff >= 5000 ? moved[0] : null
	const lowest = moved.at(-1)
	const down = lowest && lowest.diff <= -5000 ? lowest : null
	const span = (list: readonly Month[]) => `${nameOf(list[0] as Month)} עד ${nameOf(list.at(-1) as Month)}`

	return (
		<div className="flex flex-col gap-4 lg:gap-6">
			<Card className="lg:p-7">
				<div className="grid gap-6 lg:grid-cols-[280px_1fr] lg:gap-10">
					<div className="flex flex-col gap-5">
						<div>
							<p className="text-mute">
								{left >= 0 ? `ב-${year} נשארו` : `ב-${year} יצאו יותר ממה שנכנס`}
								{running ? ', עד היום' : ''}
							</p>
							<p
								className={cx(
									'text-[54px] font-extrabold leading-tight tracking-tight',
									left >= 0 ? 'text-act' : 'text-bad',
								)}
							>
								<Money value={Math.abs(left)} />
							</p>
							{left > 0 ? <p className="text-[15px] text-mute">{share(left, income)}% מכל מה שנכנס</p> : null}
						</div>
						<dl className="grid grid-cols-2 gap-4 lg:grid-cols-1">
							<Stat name="נכנסו" value={income} />
							<Stat name="יצאו" value={spent} />
						</dl>
						{fromStart ? null : (
							<p className="text-sm text-mute">
								הנתונים מתחילים ב-{dayMonth(first.firstOn ?? first.cycle.start)}, אז זה סיכום של חלק מהשנה.
							</p>
						)}
					</div>
					<div className="min-w-0">
						<h2 className="mb-3 text-lg font-bold">מה נשאר בכל חודש</h2>
						<MonthChart
							points={months.map(m => point(m, today))}
							series={[{ key: 'net', name: 'נשאר', color: IN_COLOR }]}
							values={months.map(m => [net(m)])}
							mode="net"
							label={`תרשים של מה שנשאר בכל חודש ב-${year}. ${plural(months.filter(m => net(m) >= 0).length, 'חודש אחד', 'חודשים')} מתוך ${months.length} הסתיימו בפלוס`}
						/>
					</div>
				</div>
			</Card>

			<div className="flex flex-col gap-4 lg:block lg:columns-2 lg:gap-6">
				<Chapter art="case" title="מאיפה בא הכסף">
					{kinds.length ? (
						<>
							<p>
								{kinds.map((k, i) => {
									const sum = sumOf(months.map(m => incomeOf(m)[k.key]))
									return (
										<span key={k.key}>
											{i ? (i === kinds.length - 1 ? ' ועוד ' : ', ') : ''}
											<Money value={sum} className="font-bold" /> {k.name} ({share(sum, income)}%)
										</span>
									)
								})}
								.
							</p>
							<StackBar
								height={22}
								parts={kinds.map(k => ({ value: sumOf(months.map(m => incomeOf(m)[k.key])), color: k.color }))}
								label={kinds
									.map(k => `${k.name} ${share(sumOf(months.map(m => incomeOf(m)[k.key])), income)} אחוז`)
									.join(', ')}
							/>
							<Legend series={kinds} />
							{full.length > 1 ? (
								<p>
									החודש החזק היה {nameOf(by(m => m.income)[0] as Month)}, עם{' '}
									<Money value={by(m => m.income)[0]?.income ?? 0} />.
								</p>
							) : null}
						</>
					) : (
						<p className="text-mute">לא נרשמו הכנסות בשנה הזאת.</p>
					)}
				</Chapter>

				<Chapter art="cart" title="לאן הוא הלך">
					{top.length ? (
						<ul className="flex flex-col gap-1">
							{top.map(([category, amount]) => (
								<li key={category}>
									<Link
										href={`/transactions?category=${category}`}
										className="-mx-2 block rounded-2xl px-2 py-1.5 transition-colors hover:bg-bg"
									>
										<span className="flex items-baseline justify-between gap-2 text-base">
											<span className="font-semibold">{CATEGORIES[category]}</span>
											<span>
												<Money value={amount} className="font-bold" />{' '}
												<span className="num text-[13.5px] text-mute">{share(amount, spent)}%</span>
											</span>
										</span>
										<UsualBar now={amount} top={top[0]?.[1] ?? 1} />
									</Link>
								</li>
							))}
						</ul>
					) : (
						<p className="text-mute">לא נרשמו הוצאות בשנה הזאת.</p>
					)}
				</Chapter>

				{dearest && full.length > 1 ? (
					<Chapter
						art={dearChange ? CATEGORY_ART[dearChange.category] : 'warn'}
						title={`החודש היקר היה ${nameOf(dearest)}`}
					>
						<p>
							יצאו בו <Money value={dearest.spent} className="font-bold" />,{' '}
							<Money
								value={
									dearest.spent -
									average(
										full.filter(m => m !== dearest),
										m => m.spent,
									)
								}
							/>{' '}
							יותר מהממוצע של שאר החודשים.
							{dearChange && dearChange.diff >= 5000 ? (
								<>
									{' '}
									העלייה הגדולה הייתה ב{CATEGORIES[dearChange.category]}: <Money value={dearChange.diff} /> מעל הרגיל.{' '}
									{dearChange.why ? `${dearChange.why}.` : ''}
								</>
							) : null}
						</p>
					</Chapter>
				) : null}

				{best && lean && full.length > 1 ? (
					<Chapter art="pig" title={`ב${nameOf(best)} נשאר הכי הרבה`}>
						<p>
							{net(best) >= 0 ? (
								<>
									נשארו בו <Money value={net(best)} className="font-bold text-good" />.
								</>
							) : (
								<>
									גם בו יצאו <Money value={-net(best)} className="font-bold text-bad" /> יותר ממה שנכנס.
								</>
							)}{' '}
							{net(lean) >= 0 ? (
								<>
									החודש הדחוק היה {nameOf(lean)}, עם <Money value={net(lean)} /> שנשארו.
								</>
							) : (
								<>
									החודש הדחוק היה {nameOf(lean)}: יצאו <Money value={-net(lean)} /> יותר ממה שנכנס.
								</>
							)}
						</p>
					</Chapter>
				) : null}

				<Chapter art="bolt" title="מה שיורד לבד">
					<p>
						תשלומים קבועים לקחו <Money value={fixed} className="font-bold" />, {share(fixed, spent)}% מכל ההוצאות.
						{topFixed ? (
							<>
								{' '}
								הגדול שבהם: {topFixed.name}, <Money value={topFixed.amount} />.
							</>
						) : null}
					</p>
					<p>
						<Link href="/recurring" className="-my-2 inline-block py-2 font-semibold text-act hover:underline">
							לכל התשלומים הקבועים
						</Link>
					</p>
				</Chapter>

				{often && often.count > 1 ? (
					<Chapter art={CATEGORY_ART[often.category]} title="המקום שחזרנו אליו">
						<p>
							הכי הרבה קניות היו אצל {often.name}: {often.count} פעמים, בסך הכול{' '}
							<Money value={often.amount} className="font-bold" />.
							{everyday[0] && everyday[0].key !== often.key ? (
								<>
									{' '}
									הכי הרבה כסף מחוץ לקבועים יצא אצל {everyday[0].name}: <Money value={everyday[0].amount} />.
								</>
							) : null}
						</p>
						{single ? (
							<p>
								החיוב החד פעמי הכי גדול: {single.name} ב{monthName(single.month.cycle.start)},{' '}
								<Money value={single.amount} />.
							</p>
						) : null}
					</Chapter>
				) : null}

				{up || down ? (
					<Chapter art="swap" title="מה השתנה לאורך השנה">
						<p className="text-[15px] text-mute">
							בממוצע לחודש, {span(early)} מול {span(late)}.
						</p>
						{[up, down].map(m =>
							m ? (
								<p key={m.category}>
									{CATEGORIES[m.category]}: {m.diff > 0 ? 'עלייה' : 'ירידה'} מ-
									<Money value={m.from} /> ל-
									<Money value={m.to} className="font-bold" />.
								</p>
							) : null,
						)}
					</Chapter>
				) : null}
			</div>
			<p className="text-sm text-mute">
				ממוצעים והשוואות בין חודשים מחושבים רק מחודשים מלאים. העברות בין החשבונות שלנו לא נספרות כהוצאה או כהכנסה.
			</p>
		</div>
	)
}
