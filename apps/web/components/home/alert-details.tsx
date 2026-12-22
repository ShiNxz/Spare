import {
	addDays,
	CADENCES,
	CATEGORIES,
	type Category,
	type Day,
	daysBetween,
	formatIls,
	sumOf,
	today,
	weekday,
} from 'core'
import type { ReactNode } from 'react'
import { Art, CATEGORY_ART, Disc } from '@/components/art'
import { ButtonLink, Card, Money, Ring, Row, Rows, StackBar } from '@/components/ui'
import { dayMonth, longDay, monthName, monthYear, plural, relativeDay } from '@/lib/format'
import { must, requireMe, serverApi } from '@/lib/server'
import { Fine, Letter, Opened, RecurringAnswer, RefundArrived, SetAside, WatchRefund } from './alert-actions'
import { alertArt, alertDay, asks, needsAction } from './alert-parts'
import { BalanceLine } from './balance'
import { cx, daysLeft, Say, Swatch, TIMES_A_YEAR } from './text'
import type { Alert } from './types'

const dotted = (day: Day) => `${Number(day.slice(8))}.${Number(day.slice(5, 7))}.${day.slice(0, 4)}`

/** One alert in full: what happened, the numbers behind it, and what can be done about it from here. */
export const AlertDetails = async ({ alert }: { alert: Alert }) => {
	const { visual, actions } = await contentOf(alert)
	const open = needsAction(alert)
	return (
		<article className="flex flex-col gap-4">
			{alert.read ? null : <Opened id={alert.id} />}
			<header className="text-center">
				<span className="inline-flex">
					<Disc name={alertArt(alert)} size={88} />
				</span>
				<h2 className="mt-2 text-[25px] leading-tight font-bold">{alert.title}</h2>
				<p className="mt-1 text-sm text-mute">{relativeDay(alertDay(alert))}</p>
			</header>
			{visual}
			<div className="mt-1 flex flex-col gap-2.5 [&>.bg-act-soft]:bg-track">
				{asks(alert) && !open ? (
					<p className="rounded-2xl bg-good-soft px-4 py-3 text-center font-semibold text-good">טופל</p>
				) : null}
				{actions}
			</div>
		</article>
	)
}

const Body = ({ text }: { text: string }) => (
	<p className="px-1 text-center text-[17px] leading-relaxed whitespace-pre-line">
		<Say text={text} />
	</p>
)

/** The older number and the newer one, as two bars on one scale. */
const Versus = ({ rows }: { rows: { name: string; value: number; color: string }[] }) => {
	const top = Math.max(...rows.map(r => r.value), 1)
	return (
		<Card as="div">
			<dl className="flex flex-col gap-3.5">
				{rows.map(row => (
					<div key={row.name}>
						<div className="mb-1 flex items-baseline justify-between gap-3">
							<dt className="text-mute">{row.name}</dt>
							<dd className="text-xl font-bold">
								<Money value={row.value} exact />
							</dd>
						</div>
						<span
							aria-hidden="true"
							className="block h-4 origin-right rounded-[7px] [animation:grow_.5s_ease-out]"
							style={{ width: `${Math.max(2, (row.value / top) * 100)}%`, background: row.color }}
						/>
					</div>
				))}
			</dl>
		</Card>
	)
}

type Content = { visual: ReactNode; actions: ReactNode }

const contentOf = async (alert: Alert): Promise<Content> => {
	const api = await serverApi()
	const path = `/alerts/${alert.id}`
	const open = needsAction(alert)
	const plain: Content = { visual: <Body text={alert.body} />, actions: null }

	if (alert.transactionId) {
		const res = await api.transactions({ id: alert.transactionId }).get()
		// The charge may be gone (a removed account): the alert's own words are still true.
		if (res.error || !res.data) return plain
		return aboutCharge(alert, res.data, open)
	}

	const item = alert.recurring
	if (item && alert.kind !== 'weekly') return aboutRecurring(alert, item, open)

	if (alert.kind === 'budget_pace') {
		const lines = must(await api.budgets.get(), path).lines
		const line = lines.find(l => l.category === alert.category)
		if (!line) return { ...plain, actions: <Go href="/budgets">לתקציבים</Go> }
		const percent = line.limit > 0 ? (line.spent / line.limit) * 100 : 101
		const name = CATEGORIES[line.category]
		return {
			visual: (
				<Card as="div" className="flex flex-col items-center gap-3 text-center">
					<Ring
						percent={percent}
						size={132}
						stroke={11}
						color={line.state === 'fast' ? 'var(--color-warn-fill)' : undefined}
						label={`${name}: ${Math.round(percent)} אחוז מהתקציב`}
					>
						<Art name={CATEGORY_ART[line.category]} size={60} />
					</Ring>
					<p className="text-lg">
						יצאו <Money value={line.spent} className="font-bold" /> מתוך <Money value={line.limit} />
					</p>
					<p className="text-mute">
						{line.spent > line.limit ? (
							<>
								חריגה של <Money value={line.spent - line.limit} /> החודש.
							</>
						) : (
							<>
								בקצב הזה החודש ייגמר בערך ב-
								<Money value={line.projected} />.
							</>
						)}
					</p>
				</Card>
			),
			actions: (
				<>
					<Go href={`/transactions?category=${line.category}`} primary>
						מה נקנה שם
					</Go>
					<Go href="/budgets">לשנות את התקציב</Go>
				</>
			),
		}
	}

	if (alert.kind === 'overdraft') {
		const [me, o] = [await requireMe(path), must(await api.overview.get(), path)]
		const points = [...o.history, ...o.line].map(p => ({ ...p, notes: [] }))
		const low = o.lowest
		return {
			visual: (
				<>
					{low && low.balance >= me.settings.floor ? (
						<p className="rounded-2xl bg-good-soft px-4 py-3 text-center">מאז ההתראה התחזית השתפרה.</p>
					) : (
						<Body text={alert.body} />
					)}
					{points.length > 1 ? (
						<Card as="div">
							<BalanceLine points={points} today={o.today} floor={me.settings.floor} />
						</Card>
					) : null}
					{o.expectedBills.length ? (
						<Card as="div">
							<h3 className="mb-1 font-bold">עוד יורדים החודש</h3>
							<Rows>
								{o.expectedBills.slice(0, 6).map(bill => (
									<Row
										key={bill.key + bill.on}
										start={<Disc name={CATEGORY_ART[bill.category as Category] ?? 'box'} size={40} />}
										title={<bdi>{bill.name}</bdi>}
										sub={relativeDay(bill.on)}
										end={<Money value={-bill.amount} className="font-bold" />}
									/>
								))}
							</Rows>
						</Card>
					) : null}
				</>
			),
			actions: <Go href="/recurring">לתשלומים הקבועים</Go>,
		}
	}

	if (alert.kind === 'bank_fees') {
		const day = alertDay(alert)
		const { rows } = must(
			await api.transactions.get({ query: { category: 'fees', from: addDays(day, -31), to: day } }),
			path,
		)
		return {
			visual: (
				<>
					<Body text={alert.body} />
					{rows.length ? (
						<Card as="div" className="!py-2">
							<Rows>
								{rows.slice(0, 8).map(tx => (
									<Row
										key={tx.id}
										href={`/transactions/${tx.id}`}
										start={<Disc name="bank" size={40} />}
										title={<bdi>{tx.name}</bdi>}
										sub={relativeDay(tx.on)}
										end={<Money value={-tx.amount} exact className="font-bold" />}
									/>
								))}
							</Rows>
						</Card>
					) : null}
				</>
			),
			actions: (
				<Letter
					primary
					label="להכין בקשה לפטור מעמלות"
					title="פנייה לבנק"
					text={`שלום,\n\nבחודש האחרון נגבו ממני עמלות בסך ${formatIls(-sumOf(rows.map(r => r.amount)), true)}:\n${rows
						.slice(0, 8)
						.map(r => `${r.name}, ${dotted(r.on)}, ${formatIls(-r.amount, true)}`)
						.join('\n')}\n\nאבקש פטור מעמלות עו״ש או מעבר למסלול עמלות זול יותר, וזיכוי על העמלות שנגבו.\n\nתודה`}
				/>
			),
		}
	}

	if (alert.kind === 'connection')
		return {
			visual: <Body text={alert.body} />,
			actions: (
				<>
					<Go href="/settings/accounts" primary>
						לטפל בחיבור
					</Go>
					{open ? (
						<Fine id={alert.id} done="סומן כטופל">
							כבר טופל
						</Fine>
					) : null}
				</>
			),
		}
	if (alert.kind === 'weekly') return { visual: <Week alert={alert} />, actions: <Go href="/">לתמונת החודש</Go> }
	if (alert.kind === 'month_summary')
		return { visual: <MonthSummary alert={alert} />, actions: <Go href="/trends">להשוות בין חודשים</Go> }
	if (alert.kind === 'ai')
		return {
			visual: (
				<Card as="div">
					<p className="text-[17px] leading-relaxed whitespace-pre-line">
						<Say text={alert.body} />
					</p>
				</Card>
			),
			actions: (
				<Go href="/manager" primary>
					לשאול את מנהל הכספים
				</Go>
			),
		}
	if (alert.kind === 'household')
		return {
			...plain,
			actions: (
				<Go href="/house" primary>
					למי שבבית
				</Go>
			),
		}
	if (alert.kind === 'comment')
		return {
			visual: (
				<Card as="div">
					<p className="text-[17px] leading-relaxed whitespace-pre-line">{alert.body}</p>
				</Card>
			),
			actions: alert.url.startsWith('/transactions/') ? (
				<Go href={alert.url} primary>
					לתנועה ולתשובה
				</Go>
			) : null,
		}
	return {
		...plain,
		actions: open ? (
			<Fine id={alert.id} primary done="סומן כטופל">
				הבנתי
			</Fine>
		) : null,
	}
}

const Go = ({ href, primary, children }: { href: string; primary?: boolean; children: ReactNode }) => (
	<ButtonLink href={href} wide variant={primary ? 'primary' : 'soft'}>
		{children}
	</ButtonLink>
)

type Charge = NonNullable<
	Awaited<ReturnType<ReturnType<Awaited<ReturnType<typeof serverApi>>['transactions']>['get']>>['data']
>

const ChargeRow = ({ tx, on, id }: { tx: Charge; on: Day; id: string }) => (
	<Row
		href={`/transactions/${id}`}
		start={<Disc name={CATEGORY_ART[tx.category]} size={40} />}
		title={longDay(on)}
		sub={
			<>
				<bdi>{tx.account.name}</bdi>
				{tx.account.number ? (
					<>
						{' '}
						<span className="num">{tx.account.number.slice(-4)}</span>
					</>
				) : null}
			</>
		}
		end={<Money value={-tx.amount} exact className="text-lg font-bold" />}
	/>
)

const aboutCharge = async (alert: Alert, tx: Charge, open: boolean): Promise<Content> => {
	const card = tx.account.number ? ` בכרטיס או בחשבון שמסתיים ב-${tx.account.number.slice(-4)}` : ''
	const amount = Math.abs(tx.amount)
	const place = (
		<p className="-mt-2 text-center font-semibold">
			<bdi>{tx.name}</bdi>
		</p>
	)
	const link = <Go href={`/transactions/${tx.id}`}>לפרטי החיוב</Go>
	const { visits, usual } = tx.merchant
	// Opened weeks later, newer charges are there too: only what came before this one explains it.
	const recent = tx.merchant.recent.filter(r => r.on <= tx.on)

	if (alert.kind === 'duplicate') {
		const twin = recent.find(r => r.amount === tx.amount && r.on <= tx.on && daysBetween(r.on, tx.on) <= 2)
		return {
			visual: (
				<>
					{place}
					<Card as="div" className="!py-1.5">
						<Rows>
							{twin ? <ChargeRow tx={tx} on={twin.on} id={twin.id} /> : null}
							<ChargeRow tx={tx} on={tx.on} id={tx.id} />
						</Rows>
					</Card>
					<p className="px-1 text-center leading-relaxed text-mute">
						{visits > 2
							? `היו שם ${visits} חיובים בשנה האחרונה, והשניים האלה באותו סכום ${twin?.on === tx.on ? 'ובאותו יום' : 'ובהפרש של יום או יומיים'}.`
							: 'שני חיובים באותו סכום ובאותו מקום, בלי חיובים אחרים שם בשנה האחרונה.'}
					</p>
				</>
			),
			actions: open ? (
				<>
					<Letter
						primary
						label="להכין פנייה לחברת האשראי"
						title="פנייה על חיוב כפול"
						text={`שלום,\n\nחויבתי פעמיים${card} באותו סכום:\nבית העסק: ${tx.name}\nתאריכים: ${dotted(twin?.on ?? tx.on)} וגם ${dotted(tx.on)}\nסכום כל חיוב: ${formatIls(amount, true)}\n\nביצעתי עסקה אחת בלבד. אבקש לבדוק ולבטל את החיוב הכפול.\n\nתודה`}
					/>
					<WatchRefund id={alert.id} txId={tx.id} amount={amount} />
					<Fine id={alert.id} done="סומן כתקין">
						זה תקין
					</Fine>
				</>
			) : (
				link
			),
		}
	}

	if (alert.kind === 'price_up') {
		const before = recent[0]
		const { items } = must(await (await serverApi()).recurring.get(), `/alerts/${alert.id}`)
		const item = items.find(i => i.merchantKey === tx.merchantKey && i.amount < 0 && i.status !== 'dismissed')
		const was = before ? -before.amount : null
		const yearly = was === null ? 0 : (amount - was) * TIMES_A_YEAR[item?.cadence ?? 'monthly']
		return {
			visual: (
				<>
					{place}
					{was === null ? (
						<Body text={alert.body} />
					) : (
						<Versus
							rows={[
								{ name: `המחיר הקודם, ${dayMonth(before?.on ?? tx.on)}`, value: was, color: 'var(--color-act-pale)' },
								{ name: `המחיר עכשיו, ${dayMonth(tx.on)}`, value: amount, color: 'var(--color-warn-fill)' },
							]}
						/>
					)}
					{yearly > 0 ? (
						<p className="text-center text-[17px]">
							עוד <Money value={yearly} className="font-bold" /> בשנה.
						</p>
					) : null}
				</>
			),
			actions: (
				<>
					{open ? (
						<Fine id={alert.id} primary done="סומן">
							הבנתי
						</Fine>
					) : null}
					<Go href={item ? `/recurring/${item.id}` : '/recurring'} primary={!open}>
						לפרטי התשלום הקבוע
					</Go>
				</>
			),
		}
	}

	if (alert.kind === 'refund_missing')
		return {
			visual: (
				<>
					{place}
					<Card as="div" className="!py-1.5">
						<ChargeRow tx={tx} on={tx.on} id={tx.id} />
					</Card>
					<p className="text-center text-[17px]">
						{tx.refundExpected ? (
							<>
								מחכים לזיכוי של <Money value={tx.refundExpected} exact className="font-bold" />.
							</>
						) : (
							'הזיכוי כבר לא במעקב.'
						)}
					</p>
				</>
			),
			actions: open ? (
				<>
					<RefundArrived id={alert.id} txId={tx.id} />
					<Letter
						label="להכין תזכורת לבית העסק"
						title="תזכורת על זיכוי"
						text={`שלום,\n\nעל עסקה מיום ${dotted(tx.on)} בסך ${formatIls(amount, true)} הובטח לי זיכוי של ${formatIls(tx.refundExpected ?? amount, true)}, והוא עוד לא הגיע.\nאבקש לדעת מתי הוא בוצע או יבוצע, ולקבל אישור.\n\nתודה`}
					/>
					<Fine id={alert.id} done="נמשיך לעקוב">
						לחכות עוד קצת
					</Fine>
				</>
			) : (
				link
			),
		}

	const dispute = (
		<>
			<Letter
				label="לא מזהים את החיוב?"
				title="פנייה על חיוב לא מוכר"
				text={`שלום,\n\nמופיע אצלי חיוב שלא מוכר לי${card}:\nבית העסק: ${tx.name}\nתאריך: ${dotted(tx.on)}\nסכום: ${formatIls(amount, true)}\n\nאבקש את פרטי העסקה, ואם לא בוצעה על ידי, לבטל את החיוב.\n\nתודה`}
			/>
			{link}
		</>
	)
	return {
		visual: (
			<>
				{place}
				{alert.kind === 'unusual_amount' && usual > 0 ? (
					<Versus
						rows={[
							{ name: 'בדרך כלל', value: usual, color: 'var(--color-act-pale)' },
							{ name: `הפעם, ${dayMonth(tx.on)}`, value: amount, color: 'var(--color-warn-fill)' },
						]}
					/>
				) : (
					<Card as="div" className="!py-1.5">
						<Rows>
							<ChargeRow tx={tx} on={tx.on} id={tx.id} />
							{alert.kind === 'revived' && recent[0] ? (
								<Row
									href={`/transactions/${recent[0].id}`}
									start={<Disc name="swap" size={40} />}
									title="החיוב שלפני ההפסקה"
									sub={relativeDay(recent[0].on)}
									end={<Money value={-recent[0].amount} exact className="font-bold" />}
								/>
							) : null}
						</Rows>
					</Card>
				)}
				<p className="px-1 text-center leading-relaxed text-mute">
					{alert.kind === 'unknown_merchant'
						? 'זה החיוב הראשון מהמקום הזה. השם בחיוב לא תמיד זהה לשם של החנות.'
						: alert.kind === 'revived'
							? 'המנוי הפסיק לחייב לתקופה, ועכשיו חזר. אם הוא בוטל, כדאי לפנות לבית העסק.'
							: `${plural(visits, 'חיוב אחד', 'חיובים')} שם בשנה האחרונה.`}
				</p>
			</>
		),
		actions: open ? (
			<>
				<Fine id={alert.id} primary done="סומן כתקין">
					{alert.kind === 'unknown_merchant' ? 'זה שלי' : 'זה תקין'}
				</Fine>
				{dispute}
			</>
		) : (
			link
		),
	}
}

const aboutRecurring = (alert: Alert, item: NonNullable<Alert['recurring']>, open: boolean): Content => {
	const income = item.amount > 0
	/** It was late, and since then the next one is further on. */
	const settled = alert.dueOn !== null && item.nextOn > alert.dueOn
	const visual = (
		<>
			<Card as="div" className="text-center">
				<p className="font-semibold">
					<bdi>{item.name}</bdi>
				</p>
				<p className="text-[40px] leading-tight font-extrabold text-act">
					<Money value={Math.abs(item.amount)} exact />
				</p>
				<p className="text-mute">
					{CADENCES[item.cadence]}
					{item.status === 'dismissed' || item.status === 'ended' ? null : `, הבא ${relativeDay(item.nextOn)}`}
				</p>
			</Card>
			<p className="px-1 text-center leading-relaxed text-mute">
				{alert.kind === 'new_recurring'
					? item.decided
						? item.status === 'dismissed'
							? 'סומן כלא קבוע, ולא נספר בתחזית.'
							: 'נספר בתשלומים הקבועים ובתחזית של סוף החודש.'
						: 'אם זה קבוע, הוא ייכנס לתחזית של סוף החודש. אם לא, נתעלם ממנו.'
					: alert.kind === 'yearly_soon'
						? `${daysLeft(daysBetween(today(), item.nextOn))} עד החיוב. זה זמן טוב להשוות מחירים.`
						: settled
							? `זה כבר הסתדר. הפעם הבאה צפויה ב-${dayMonth(item.nextOn)}.`
							: income
								? 'עברו כמה ימים מהמועד הרגיל, והכסף עוד לא נכנס.'
								: 'עברו כמה ימים מהמועד הרגיל, והתשלום לא ירד. אולי הוא בוטל, ואולי רק מתעכב.'}
			</p>
		</>
	)
	const details = <Go href={`/recurring/${item.id}`}>לפרטי התשלום הקבוע</Go>
	const common = { id: alert.id, recurringId: item.id }
	if (alert.kind === 'new_recurring')
		return {
			visual,
			actions: open ? (
				<>
					<RecurringAnswer {...common} status="confirmed" primary done="נוסף לתשלומים הקבועים">
						כן, זה קבוע
					</RecurringAnswer>
					<RecurringAnswer {...common} status="dismissed" done="לא נספור את זה כקבוע">
						לא, זה חד פעמי
					</RecurringAnswer>
				</>
			) : (
				details
			),
		}
	if (alert.kind === 'yearly_soon')
		return {
			visual: (
				<>
					{visual}
					<Card as="div" className="!py-1.5">
						<SetAside recurringId={item.id} on={item.setAside} />
					</Card>
				</>
			),
			actions: details,
		}
	if (alert.kind === 'missing_recurring' || alert.kind === 'income_missing')
		return {
			visual,
			actions: (
				<>
					{open ? (
						<Fine id={alert.id} primary done="נמשיך לחכות">
							{income ? 'עוד מחכה לזה' : 'הבנתי'}
						</Fine>
					) : null}
					{item.status === 'ended' || settled ? null : (
						<RecurringAnswer {...common} status="ended" done="הוסר מהתחזית">
							{income ? 'ההכנסה הזאת הסתיימה' : 'התשלום הזה הסתיים'}
						</RecurringAnswer>
					)}
					{details}
				</>
			),
		}
	return {
		visual: (
			<>
				<Body text={alert.body} />
				{visual}
			</>
		),
		actions: (
			<>
				{open ? (
					<Fine id={alert.id} primary done="סומן כתקין">
						זה תקין
					</Fine>
				) : null}
				{details}
			</>
		),
	}
}

const CategoryBars = ({ list }: { list: { category: Category; amount: number }[] }) => {
	const top = Math.max(...list.map(c => c.amount), 1)
	return (
		<ul className="flex flex-col gap-3">
			{list.map(c => (
				<li key={c.category} className="flex items-center gap-3">
					<Disc name={CATEGORY_ART[c.category]} size={36} />
					<span className="min-w-0 flex-1">
						<span className="mb-1 flex justify-between gap-2 text-[15px]">
							<span className="font-medium">{CATEGORIES[c.category]}</span>
							<Money value={c.amount} className="font-bold" />
						</span>
						<span
							aria-hidden="true"
							className="block h-2 rounded-full bg-act-mid"
							style={{ width: `${Math.max(2, (c.amount / top) * 100)}%` }}
						/>
					</span>
				</li>
			))}
		</ul>
	)
}

/** The seven days before the summary was written, worked out again from the transactions. */
const Week = async ({ alert }: { alert: Alert }) => {
	const api = await serverApi()
	const day = alertDay(alert)
	const from = addDays(day, -7)
	const rows = []
	for (let offset = 0; offset < 600; offset += 60) {
		const page = must(
			await api.transactions.get({
				query: { show: 'expense', from: addDays(day, -14), to: addDays(day, -1), offset },
			}),
			`/alerts/${alert.id}`,
		)
		rows.push(...page.rows)
		if (!page.more) break
	}
	const week = rows.filter(tx => tx.on >= from)
	const spent = -sumOf(week.map(tx => tx.amount))
	const before = -sumOf(rows.filter(tx => tx.on < from).map(tx => tx.amount))
	const days = Array.from({ length: 7 }, (_, i) => addDays(from, i)).map(on => ({
		on,
		amount: Math.max(0, -sumOf(week.filter(tx => tx.on === on).map(tx => tx.amount))),
	}))
	const top = Math.max(...days.map(d => d.amount), 1)
	const categories = new Map<Category, number>()
	for (const tx of week) categories.set(tx.category, (categories.get(tx.category) ?? 0) - tx.amount)
	const list = [...categories]
		.map(([category, amount]) => ({ category, amount }))
		.filter(c => c.amount > 0)
		.sort((a, b) => b.amount - a.amount)
		.slice(0, 4)
	const busiest = days.reduce((a, b) => (b.amount > a.amount ? b : a))
	return (
		<>
			<Card as="div">
				<p className="text-center text-mute">
					{dayMonth(from)} עד {dayMonth(addDays(day, -1))}
				</p>
				<p className="text-center text-[44px] leading-tight font-extrabold text-act">
					<Money value={spent} />
				</p>
				<p className="mb-4 text-center">
					{before > 0 && Math.abs(spent - before) >= 20_00 ? (
						<>
							<Money value={Math.abs(spent - before)} className="font-semibold" /> {spent > before ? 'יותר' : 'פחות'}{' '}
							מהשבוע שלפניו
						</>
					) : before > 0 ? (
						'כמו בשבוע שלפניו'
					) : (
						'סך ההוצאות בשבוע'
					)}
				</p>
				<div
					role="img"
					aria-label={`הוצאות לפי יום. היום עם הכי הרבה הוצאות: ${longDay(busiest.on)}`}
					className="flex h-32 items-end gap-2"
				>
					{days.map(d => (
						<div key={d.on} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5 text-[13px]">
							<span
								className={cx(
									'w-full max-w-9 rounded-[7px]',
									d.amount === 0 ? 'bg-track' : d === busiest ? 'bg-act' : 'bg-act-pale',
								)}
								style={{ height: `${Math.max(3, (d.amount / top) * 80)}%` }}
							/>
							<span className={d === busiest ? 'font-bold' : 'text-mute'}>{'אבגדהוש'[weekday(d.on)]}</span>
						</div>
					))}
				</div>
			</Card>
			{list.length ? (
				<Card as="div">
					<h3 className="mb-3 font-bold">על מה יצא</h3>
					<CategoryBars list={list} />
				</Card>
			) : null}
			<Sentences text={alert.body} />
		</>
	)
}

/** The summary's own words, one thought to a line. */
const Sentences = ({ text }: { text: string }) => (
	<Card as="div">
		<ul className="flex flex-col gap-2.5 leading-relaxed">
			{text
				.split(/\.\s+|\.$/)
				.filter(Boolean)
				.map((line, i) => (
					<li key={i} className="flex gap-2.5">
						<Swatch color="var(--color-act)" className="mt-2" />
						<Say text={line} />
					</li>
				))}
		</ul>
	</Card>
)

const MonthSummary = async ({ alert }: { alert: Alert }) => {
	const months = must(await (await serverApi()).trends.get({ query: { months: 13 } }), `/alerts/${alert.id}`)
	const at = months.findLastIndex(m => m.cycle.end < alertDay(alert))
	const month = months[at]
	if (!month) return <Sentences text={alert.body} />
	const before = months[at - 1]
	const left = month.income - month.spent
	const daily = Math.max(0, month.spent - month.fixed)
	const parts = [
		{ name: 'תשלומים קבועים', value: month.fixed, color: 'var(--color-act)' },
		{ name: 'יום יום', value: daily, color: 'var(--color-act-mid)' },
		{ name: 'נשאר', value: Math.max(0, left), color: 'var(--color-good-fill)' },
	].filter(p => p.value > 0)
	return (
		<>
			<Card as="div">
				<p className="text-center text-mute">
					ב{monthYear(month.cycle.start)} {left >= 0 ? 'נשארו' : 'חסרו'}
				</p>
				<p className={cx('text-center text-[44px] leading-tight font-extrabold', left < 0 ? 'text-bad' : 'text-act')}>
					<Money value={Math.abs(left)} />
				</p>
				<p className="mb-4 text-center">
					נכנסו <Money value={month.income} className="font-semibold" />, יצאו{' '}
					<Money value={month.spent} className="font-semibold" />
				</p>
				<StackBar parts={parts} label={`חלוקת החודש: ${parts.map(p => p.name).join(', ')}`} />
				<dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 text-[15px]">
					{parts.map(p => (
						<div key={p.name} className="flex items-baseline gap-2">
							<Swatch color={p.color} />
							<dt>{p.name}</dt>
							<dd className="font-bold">
								<Money value={p.value} />
							</dd>
						</div>
					))}
				</dl>
				{before && before.spent > 0 ? (
					<p className="mt-3 border-t border-line pt-3 text-[15px] text-mute">
						<Money value={Math.abs(month.spent - before.spent)} /> {month.spent > before.spent ? 'יותר' : 'פחות'} הוצאות
						מאשר ב{monthName(before.cycle.start)}.
					</p>
				) : null}
			</Card>
			{month.categories.length ? (
				<Card as="div">
					<h3 className="mb-3 font-bold">על מה יצא הכי הרבה</h3>
					<CategoryBars list={month.categories.slice(0, 5)} />
				</Card>
			) : null}
		</>
	)
}
