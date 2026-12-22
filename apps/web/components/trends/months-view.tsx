import { CATEGORIES, daysBetween, INCOME_KINDS, sumOf } from 'core'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import Link from 'next/link'
import { CATEGORY_ART, Disc, INCOME_ART } from '@/components/art'
import { Card, CardHead, Money, Notice, Row, Rows, TextLink } from '@/components/ui'
import { dayMonth, monthYear, plural } from '@/lib/format'
import { MonthChart } from './charts'
import {
	average,
	changesOf,
	EVERYDAY_COLOR,
	FIXED_COLOR,
	IN_COLOR,
	incomeOf,
	incomeSeries,
	isFull,
	keyOf,
	type Month,
	nameOf,
	net,
	OTHER_COLOR,
	OUT_COLOR,
	point,
	share,
	slotsOf,
	slotValues,
	topMerchants,
} from './model'
import { cx, Line, Stat, UsualBar } from './parts'
import { type FlowNode, Sankey } from './sankey'

const more = (diff: number, up: string, down: string) => (diff > 0 ? up : down)
/** One colour for all: next to the categories' colours, a second set of meanings would only confuse. */
const SOURCE_COLOR = '#a9a4cf'
/** Close enough to say "like usual": within 5%. */
const near = (now: number, usual: number) => Math.abs(now - usual) <= Math.abs(usual) * 0.05

export const MonthsView = ({
	all,
	months,
	picked,
	today,
	hrefOf,
}: {
	/** Everything known, for colours that do not change with the range. */
	all: readonly Month[]
	months: readonly Month[]
	picked: Month
	today: string
	hrefOf: (month: Month) => string
}) => {
	const full = months.filter(m => isFull(m, today))
	const others = full.filter(m => m !== picked)
	const open = picked.cycle.end >= today
	const daysLeft = open ? daysBetween(today, picked.cycle.end) : 0
	const slots = slotsOf(all).filter(slot => months.some(m => m.categories.some(c => c.category === slot.key)))
	const points = months.map(m => ({ ...point(m, today), href: hrefOf(m) }))
	const plain = points.map(({ href: _href, ...p }) => p)
	const averageNet = average(full, net)
	const changes = changesOf(picked, others, today)
	const usualIn = average(others, m => m.income)
	const usualOut = average(others, m => m.spent)
	const left = net(picked)
	const name = nameOf(picked)
	const at = months.indexOf(picked)
	const before = months[at - 1]
	const after = months[at + 1]
	const biggest = changes.filter(c => Math.abs(c.diff) >= 5000).slice(0, 5)
	const incomes = incomeSeries(months)
	const merchants = topMerchants(months).slice(0, 10)
	const topMerchant = merchants[0]?.amount ?? 1
	const range = `month=${keyOf(picked)}`

	const values = slotValues(picked, slots)
	const usualOf = (key: string) => changes.find(c => c.category === key)
	const targets: FlowNode[] = [
		...slots.map((slot, i) => {
			const change = usualOf(slot.key)
			return {
				key: slot.key as string,
				name: slot.name as string,
				color: slot.color,
				value: values[i] ?? 0,
				art: CATEGORY_ART[slot.key],
				...(change && change.usual > 0
					? {
							note: near(change.now, change.usual)
								? 'בערך כמו בחודש רגיל'
								: more(change.diff, 'יותר מבחודש רגיל', 'פחות מבחודש רגיל'),
						}
					: {}),
			}
		}),
		{ key: 'rest', name: 'כל השאר', color: OTHER_COLOR, value: values.at(-1) ?? 0, art: 'box' as const },
		{ key: 'left', name: open ? 'נשאר עד עכשיו' : 'נשאר', color: IN_COLOR, value: left, art: 'pig' as const },
	].filter(t => t.value > 0)
	const income = incomeOf(picked)
	const refunds = sumOf(picked.categories.map(c => c.amount)) - picked.spent
	const sources: FlowNode[] = [
		...(Object.keys(income) as (keyof typeof income)[]).map(kind => ({
			key: kind as string,
			name: INCOME_KINDS[kind] as string,
			color: SOURCE_COLOR,
			value: income[kind],
			note: picked.payers
				.filter(p => (p.kind ?? 'other') === kind)
				.map(p => p.name)
				.slice(0, 3)
				.join(', '),
		})),
		{ key: 'refunds', name: 'זיכויים', color: SOURCE_COLOR, value: refunds },
		{ key: 'savings', name: 'ממה שהיה בחשבון', color: SOURCE_COLOR, value: -left },
	].filter(s => s.value > 0)

	return (
		<div className="flex flex-col gap-4 lg:gap-6">
			<Card className="lg:p-7">
				<div className="grid gap-6 lg:grid-cols-[280px_1fr] lg:gap-10">
					<div className="flex flex-col gap-5">
						{full.length ? (
							<>
								<div>
									<p className="text-mute">{averageNet >= 0 ? 'נשאר בממוצע בחודש' : 'חסר בממוצע בחודש'}</p>
									<p
										className={cx(
											'text-[54px] font-extrabold leading-tight tracking-tight',
											averageNet >= 0 ? 'text-act' : 'text-bad',
										)}
									>
										<Money value={Math.abs(averageNet)} />
									</p>
									<p className="text-[15px] text-mute">
										לפי {plural(full.length, 'חודש מלא אחד', 'חודשים מלאים')}
										{averageNet > 0
											? `, ${share(
													averageNet,
													average(full, m => m.income),
												)}% ממה שנכנס`
											: ''}
									</p>
								</div>
								<dl className="grid grid-cols-2 gap-4 lg:grid-cols-1">
									<Stat name="נכנס בממוצע" value={average(full, m => m.income)} />
									<Stat name="יצא בממוצע" value={average(full, m => m.spent)} />
								</dl>
							</>
						) : (
							<div>
								<p className="text-lg font-bold">החודש המלא הראשון עוד לא נגמר</p>
								<p className="mt-1 text-mute">ממוצעים והשוואות יופיעו כאן אחרי חודש מלא אחד.</p>
							</div>
						)}
					</div>
					<div className="min-w-0">
						<h2 className="mb-3 text-lg font-bold">מה נכנס ומה יצא</h2>
						<MonthChart
							points={points}
							series={[
								{ key: 'in', name: 'נכנס', color: IN_COLOR },
								{ key: 'out', name: 'יצא', color: OUT_COLOR },
							]}
							values={months.map(m => [m.income, m.spent])}
							mode="group"
							selected={keyOf(picked)}
							extra={{ name: 'נשאר', values: months.map(net) }}
							label={`תרשים של ${months.length} חודשים: מה נכנס ומה יצא. ב-${months.filter(m => net(m) >= 0).length} מהם נכנס יותר ממה שיצא`}
						/>
					</div>
				</div>
			</Card>

			<section aria-labelledby="month-title" className="flex flex-col gap-4 lg:gap-6">
				<div className="mt-3 flex items-center gap-2">
					<div className="min-w-0 flex-1">
						<h2 id="month-title" className="text-[23px] font-bold leading-tight">
							{monthYear(picked.cycle.start)}
						</h2>
						<p className="text-[15px] text-mute">
							{picked.cycle.start.endsWith('-01')
								? ''
								: `${dayMonth(picked.cycle.start)} עד ${dayMonth(picked.cycle.end)}${open ? '. ' : ''}`}
							{open
								? daysLeft === 0
									? 'היום האחרון של החודש'
									: `המספרים עד היום, ${daysLeft === 1 ? 'נשאר עוד יום אחד' : `נשארו עוד ${daysLeft} ימים`}`
								: ''}
						</p>
					</div>
					<Step month={before} href={before && hrefOf(before)} back />
					<Step month={after} href={after && hrefOf(after)} />
				</div>

				<div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-6">
					<div className="flex min-w-0 flex-col gap-4 lg:gap-6">
						{' '}
						<Card label={`${name} במילים`}>
							<h3 className="text-lg font-bold">{name} במילים</h3>
							<ul className="divide-y divide-line">
								<Line art="coins">
									נכנסו <Money value={picked.income} className="font-bold" />
									{others.length ? (
										near(picked.income, usualIn) ? (
											', בערך כמו בחודש רגיל.'
										) : (
											<>
												, <Money value={Math.abs(picked.income - usualIn)} />{' '}
												{more(picked.income - usualIn, 'יותר', 'פחות')} מבחודש רגיל.
											</>
										)
									) : (
										'.'
									)}
								</Line>
								<Line art="card">
									יצאו <Money value={picked.spent} className="font-bold" />
									{others.length ? (
										near(picked.spent, usualOut) ? (
											open ? (
												', וזה כבר בערך כמו חודש רגיל שלם.'
											) : (
												', בערך כמו בחודש רגיל.'
											)
										) : (
											<>
												, <Money value={Math.abs(picked.spent - usualOut)} />{' '}
												{more(picked.spent - usualOut, 'יותר', 'פחות')} {open ? 'מבחודש רגיל שלם' : 'מבחודש רגיל'}.
											</>
										)
									) : (
										'.'
									)}
									{picked.spent > 0 ? ` ${share(picked.fixed, picked.spent)}% מזה תשלומים קבועים.` : ''}
								</Line>
								<Line art="pig">
									{left >= 0 ? (
										<>
											{open ? 'עד עכשיו נשארו ' : 'נשארו '}
											<Money value={left} className="font-bold text-good" />
											{picked.income > 0 ? `, ${share(left, picked.income)}% ממה שנכנס.` : '.'}
										</>
									) : (
										<>
											יצאו <Money value={-left} className="font-bold text-bad" /> יותר ממה שנכנס
											{open ? ' עד עכשיו.' : '.'}
										</>
									)}
								</Line>
								{biggest[0] ? (
									<Line art={CATEGORY_ART[biggest[0].category]}>
										השינוי הכי גדול: {CATEGORIES[biggest[0].category]},{' '}
										<Money value={Math.abs(biggest[0].diff)} className="font-bold" />{' '}
										{more(biggest[0].diff, 'מעל', 'מתחת')} הרגיל. {biggest[0].why ? `${biggest[0].why}.` : ''}
									</Line>
								) : null}
							</ul>
						</Card>
						<Card label="מה השתנה הכי הרבה">
							<h3 className="text-lg font-bold">מה השתנה הכי הרבה, ולמה</h3>
							{biggest.length ? (
								<Rows>
									{biggest.map(c => (
										<Link
											key={c.category}
											href={`/transactions?category=${c.category}&${range}`}
											className="-mx-2 flex items-center gap-3 rounded-2xl px-2 py-3 transition-colors hover:bg-bg"
										>
											<Disc name={CATEGORY_ART[c.category]} size={44} />
											<span className="min-w-0 flex-1">
												<span className="block font-semibold">{CATEGORIES[c.category]}</span>
												{c.why ? <span className="block text-[14px] text-mute">{c.why}</span> : null}
											</span>
											<span className="shrink-0 text-end">
												<Money value={Math.abs(c.diff)} className="block text-[17px] font-bold" />
												<span className="text-[13.5px] text-mute">{more(c.diff, 'מעל הרגיל', 'מתחת לרגיל')}</span>
											</span>
										</Link>
									))}
								</Rows>
							) : (
								<p className="mt-2 text-mute">
									{others.length
										? 'שום קטגוריה לא זזה ביותר מ-50 שקלים מהרגיל.'
										: 'אחרי חודש מלא נוסף יהיה למה להשוות.'}
								</p>
							)}
							{open && biggest.some(c => c.diff < 0) ? (
								<p className="mt-2 text-sm text-mute">החודש עוד לא נגמר, אז חלק ממה שנמוך מהרגיל עשוי עוד להשתנות.</p>
							) : null}
						</Card>
					</div>
					<div className="flex min-w-0 flex-col gap-4 lg:gap-6">
						{' '}
						<Card label="מאיפה הכסף בא ולאן הוא הלך">
							<h3 className="mb-4 text-lg font-bold">מאיפה הכסף בא ולאן הוא הלך</h3>
							{sources.length && targets.length ? (
								<Sankey
									sources={sources}
									targets={targets}
									month={name}
									label={`זרימת הכסף ב${name}, מ${sources.map(s => s.name).join(', ')} אל ${targets.map(t => t.name).join(', ')}`}
								/>
							) : (
								<p className="text-mute">בחודש הזה אין עדיין תנועות.</p>
							)}
						</Card>
						<Card label="החודש מול חודש רגיל">
							<div className="mb-1">
								<h3 className="text-lg font-bold">{name} מול חודש רגיל</h3>
								{others.length ? (
									<p className="text-sm text-mute">
										הפס הוא {name}, הקו השחור הוא הממוצע של{' '}
										{plural(others.length, 'חודש מלא אחד אחר', 'החודשים המלאים האחרים')} בטווח.
									</p>
								) : null}
							</div>
							{others.length ? (
								<Rows>
									{[...changes]
										.sort((a, b) => Math.max(b.now, b.usual) - Math.max(a.now, a.usual))
										.slice(0, 9)
										.map((c, _i, list) => {
											const top = Math.max(...list.map(x => Math.max(x.now, x.usual)), 1)
											return (
												<Link
													key={c.category}
													href={`/transactions?category=${c.category}&${range}`}
													className="-mx-2 flex items-center gap-3 rounded-2xl px-2 py-2.5 transition-colors hover:bg-bg"
												>
													<Disc name={CATEGORY_ART[c.category]} size={40} />
													<span className="min-w-0 flex-1">
														<span className="flex items-baseline justify-between gap-2">
															<span className="truncate font-semibold">{CATEGORIES[c.category]}</span>
															<span className="shrink-0">
																<Money value={c.now} className="font-bold" />
																<span className="text-[13.5px] text-mute">
																	{' '}
																	רגיל <Money value={c.usual} />
																</span>
															</span>
														</span>
														<UsualBar now={c.now} usual={c.usual} top={top} />
													</span>
												</Link>
											)
										})}
								</Rows>
							) : (
								<p className="mt-2 text-mute">אין עוד חודש מלא להשוות אליו בטווח הזה. אפשר לבחור טווח ארוך יותר.</p>
							)}
						</Card>
					</div>
				</div>
			</section>

			<section aria-labelledby="range-title" className="flex flex-col gap-4 lg:gap-6">
				<h2 id="range-title" className="mt-3 text-[23px] font-bold leading-tight">
					לאורך {plural(months.length, 'חודש אחד', 'חודשים')}
				</h2>
				<div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-6">
					<div className="flex min-w-0 flex-col gap-4 lg:gap-6">
						{' '}
						<Card label="הוצאות לפי קטגוריה">
							<CardHead title="הוצאות לפי קטגוריה" />
							<MonthChart
								points={plain}
								series={[...slots, { key: 'rest', name: 'כל השאר', color: OTHER_COLOR }]}
								values={months.map(m => slotValues(m, slots))}
								mode="stack"
								totalName="סך הכול"
								label={`תרשים של ההוצאות לפי קטגוריה, חודש אחרי חודש. הגדולות: ${slots.map(s => s.name).join(', ')}`}
							/>
						</Card>
						<Card label="הכנסות לפי סוג">
							<CardHead title="הכנסות לפי סוג">
								<TextLink href="/transactions?show=income">לכל ההכנסות</TextLink>
							</CardHead>
							{incomes.length ? (
								<>
									<MonthChart
										points={plain}
										series={incomes}
										values={months.map(m => incomes.map(s => incomeOf(m)[s.key]))}
										mode="stack"
										totalName="סך הכול"
										label={`תרשים של ההכנסות לפי סוג: ${incomes.map(s => s.name).join(', ')}`}
									/>
									<Rows className="mt-3 border-t border-line">
										{incomes.map(s => {
											const list = full.map(m => incomeOf(m)[s.key])
											const lowest = Math.min(...list)
											const highest = Math.max(...list)
											return (
												<Row
													key={s.key}
													start={<Disc name={INCOME_ART[s.key]} size={40} />}
													title={s.name}
													sub={
														list.length < 2 ? undefined : near(lowest, highest) ? (
															'אותו סכום כל חודש'
														) : (
															<>
																בין <Money value={lowest} /> ל-
																<Money value={highest} /> בחודש
															</>
														)
													}
													end={
														list.length ? (
															<>
																<Money value={average(full, m => incomeOf(m)[s.key])} className="block font-bold" />
																<span className="text-[13.5px] text-mute">בממוצע</span>
															</>
														) : null
													}
												/>
											)
										})}
									</Rows>
								</>
							) : (
								<p className="text-mute">לא נכנס כסף בטווח הזה.</p>
							)}
						</Card>
					</div>
					<div className="flex min-w-0 flex-col gap-4 lg:gap-6">
						{' '}
						<Card label="העסקים הגדולים">
							<CardHead title="איפה יצא הכי הרבה כסף" />
							{merchants.length ? (
								<Rows className="-mt-2">
									{merchants.map(m => (
										<Link
											key={m.key}
											href={`/transactions?merchant=${encodeURIComponent(m.key)}`}
											className="-mx-2 flex items-center gap-3 rounded-2xl px-2 py-2.5 transition-colors hover:bg-bg"
										>
											<Disc name={CATEGORY_ART[m.category]} size={40} />
											<span className="min-w-0 flex-1">
												<span className="flex items-baseline justify-between gap-2">
													<span className="truncate font-semibold">{m.name}</span>
													<Money value={m.amount} className="shrink-0 font-bold" />
												</span>
												<UsualBar now={m.amount} top={topMerchant} />
												<span className="mt-1 block text-[13.5px] text-mute">
													{plural(m.count, 'פעם אחת', 'פעמים')}
													{m.count > 1 ? (
														<>
															, בממוצע <Money value={Math.round(m.amount / m.count)} />
														</>
													) : null}
													{m.fixed ? ', קבוע' : ''}
												</span>
											</span>
										</Link>
									))}
								</Rows>
							) : (
								<p className="text-mute">אין עדיין הוצאות בטווח הזה.</p>
							)}
						</Card>
						<Card label="קבוע מול יום יום">
							<CardHead title="קבוע מול יום יום">
								<TextLink href="/recurring">לקבועים</TextLink>
							</CardHead>
							{full.length ? (
								<p className="mb-4 -mt-1 text-[15px] text-mute">
									{share(
										average(full, m => m.fixed),
										average(full, m => m.spent),
									)}
									% מההוצאות קבועות מראש, בממוצע <Money value={average(full, m => m.fixed)} /> בחודש. על השאר אפשר
									להשפיע תוך כדי החודש.
								</p>
							) : null}
							<MonthChart
								points={plain}
								series={[
									{ key: 'fixed', name: 'קבוע', color: FIXED_COLOR },
									{ key: 'everyday', name: 'יום יום', color: EVERYDAY_COLOR },
								]}
								values={months.map(m => [m.fixed, m.spent - m.fixed])}
								mode="stack"
								totalName="סך הכול"
								label={`תרשים של תשלומים קבועים מול הוצאות יום יום. הקבועים הם ${share(sumOf(months.map(m => m.fixed)), sumOf(months.map(m => m.spent)))} אחוז`}
							/>
						</Card>
					</div>
				</div>
			</section>
			{full.length && full.length < months.length - 1 ? (
				<Notice tone="info">
					ממוצעים מחושבים רק מחודשים שהסתיימו ושיש להם נתונים מההתחלה, כדי שחודש חלקי לא יטה אותם.
				</Notice>
			) : null}
		</div>
	)
}

const Step = ({ month, href, back }: { month?: Month; href?: string; back?: boolean }) => {
	const Icon = back ? ChevronRight : ChevronLeft
	const style = 'flex size-[46px] shrink-0 items-center justify-center rounded-full bg-white text-act'
	return month && href ? (
		<Link
			href={href}
			scroll={false}
			aria-label={`${back ? 'לחודש הקודם' : 'לחודש הבא'}, ${nameOf(month)}`}
			className={cx(style, 'transition-colors hover:bg-act-soft')}
		>
			<Icon size={22} aria-hidden="true" />
		</Link>
	) : (
		<span aria-hidden="true" className={cx(style, 'opacity-40')}>
			<Icon size={22} />
		</span>
	)
}
