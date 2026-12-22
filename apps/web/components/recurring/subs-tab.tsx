import { CADENCES, type Day } from 'core'
import { Art, Disc } from '@/components/art'
import { Card, CardHead, Empty, Money, StackBar } from '@/components/ui'
import { dayMonth, plural } from '@/lib/format'
import { CancelItem, SetStatus } from './actions'
import { AddItem } from './item-form'
import {
	artOf,
	dateOf,
	isActive,
	isSubscription,
	type Item,
	PER_YEAR,
	perMonthOf,
	perYearOf,
	type RecurringData,
} from './model'
import { EndAmount, ItemRow, Name } from './parts'

const COLORS = ['#4B3BD3', '#FF6B57', '#37B679', '#F5A524', '#3E8BFF', '#FF7BA5', '#9B6BFF', '#C98450']

export const SubsTab = ({ data }: { data: RecurringData }) => {
	const { today } = data
	const all = data.items.filter(isSubscription)
	const active = all
		.filter(isActive)
		.map(item => ({ item, monthly: perMonthOf([item]) }))
		.sort((a, b) => b.monthly - a.monthly)
	const items = active.map(a => a.item)
	const risen = items.filter(item => item.rise)
	const back = items.filter(item => item.cameBack)
	// The bank cannot tell whether something is used: only long-running ones nobody has spoken for are asked about.
	const unsure = items.filter(item => !item.decided && item.seen >= 6 && !item.cameBack)
	const over = all.filter(item => item.status === 'ended')
	const yearly = perYearOf(items)

	if (all.length === 0)
		return (
			<Card>
				<Empty art="tv" title="עוד לא נמצאו מנויים" action={<AddItem text="להוסיף מנוי" />}>
					סטרימינג, חדר כושר, סלולר ואינטרנט יופיעו כאן כשיתגלו בחיובים.
				</Empty>
			</Card>
		)
	return (
		<div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start">
			<div className="contents lg:flex lg:flex-col lg:gap-4">
				<Card className="order-1" label="סיכום מנויים">
					<div className="flex items-end justify-between gap-3">
						<p>
							<span className="block text-sm text-mute">{plural(items.length, 'מנוי אחד', 'מנויים')}, בחודש</span>
							<Money value={perMonthOf(items)} className="text-[32px] font-extrabold leading-tight text-act" />
						</p>
						<p className="text-end text-sm text-mute">
							בשנה
							<Money value={yearly} className="block text-base font-bold text-ink" />
						</p>
					</div>
					{active.length > 1 ? (
						<div className="mt-4">
							<StackBar
								label={`חלוקת עלות המנויים, מהיקר לזול: ${items.map(item => item.name).join(', ')}`}
								parts={active.map((a, i) => ({ value: a.monthly, color: COLORS[i % COLORS.length] as string }))}
							/>
						</div>
					) : null}
				</Card>
				{back.length ? (
					<Card className="order-2">
						<CardHead title="חזרו לחייב" />
						<ul className="flex flex-col gap-4">
							{back.map(item => (
								<li key={item.id} className="flex flex-col gap-2">
									<ItemRow
										item={item}
										today={today}
										tone="bad"
										sub={
											item.cameBack?.since
												? `חייב ב-${dayMonth(item.cameBack.on)}, אחרי הפסקה מ-${dateOf(item.cameBack.since, today)}`
												: `סומן כמבוטל, וחייב שוב ב-${dayMonth(item.cameBack?.on ?? today)}`
										}
										end={<EndAmount value={item.amount} exact />}
									/>
									<CancelItem item={{ id: item.id, name: item.name }} size="sm">
										ביטלתי, לעקוב שוב
									</CancelItem>
								</li>
							))}
						</ul>
					</Card>
				) : null}
				{risen.length ? (
					<Card className="order-3 !pb-2">
						<CardHead title="התייקרו" />
						<ul className="divide-y divide-line">
							{risen.map(item => (
								<li key={item.id}>
									<Risen item={item} today={today} />
								</li>
							))}
						</ul>
					</Card>
				) : null}
				{unsure.length ? (
					<Card className="order-5">
						<CardHead title="עוד בשימוש?" />
						<p className="mb-2 text-[15px] text-mute">
							הבנק לא יודע אם משתמשים. אלה יורדים כבר הרבה זמן, אז כדאי לעבור עליהם פעם אחת.
						</p>
						<ul className="divide-y divide-line">
							{unsure.slice(0, 4).map(item => (
								<li key={item.id} className="flex flex-col gap-2 py-3 last:pb-0">
									<div className="flex items-center gap-3">
										<Disc name={artOf(item)} size={38} />
										<p className="min-w-0 flex-1">
											<span className="block truncate font-semibold">
												<Name>{item.name}</Name>
											</span>
											<span className="block text-[13.5px] text-mute">
												{plural(item.seen, 'חיוב אחד', 'חיובים')} מאז {dateOf(item.firstOn, today)}
											</span>
										</p>
										<EndYear item={item} />
									</div>
									<div className="flex gap-2 *:flex-1">
										<SetStatus
											item={{ id: item.id, name: item.name }}
											status="confirmed"
											icon="check"
											done="נשאר ברשימה"
										>
											בשימוש
										</SetStatus>
										<CancelItem item={{ id: item.id, name: item.name }} size="sm">
											ביטלתי
										</CancelItem>
									</div>
								</li>
							))}
						</ul>
						{unsure.length > 4 ? (
							<p className="mt-3 text-sm text-mute">
								{unsure.length === 5 ? 'ועוד אחד, שיופיע' : `ועוד ${unsure.length - 4}, שיופיעו`} אחרי שעונים על אלה.
							</p>
						) : null}
					</Card>
				) : null}
			</div>
			<div className="contents lg:flex lg:flex-col lg:gap-4">
				<Card className="order-4 !pb-2">
					<CardHead title="כל המנויים" />
					{active.length ? (
						<ul className="divide-y divide-line">
							{active.map(({ item }, i) => (
								<li key={item.id} className="flex items-center gap-2.5">
									<span
										aria-hidden="true"
										className="h-9 w-1.5 shrink-0 rounded-full"
										style={{ background: COLORS[i % COLORS.length] }}
									/>
									<div className="min-w-0 flex-1">
										<ItemRow
											item={item}
											today={today}
											sub={`${item.cadence === 'monthly' ? '' : `${CADENCES[item.cadence]}, `}הבא ב-${dateOf(item.nextOn, today)}`}
											end={
												<EndAmount
													value={item.amount}
													exact
													about={item.variable}
													sub={
														item.cadence === 'yearly' ? null : (
															<>
																<Money value={-item.amount * PER_YEAR[item.cadence]} /> בשנה
															</>
														)
													}
												/>
											}
										/>
									</div>
								</li>
							))}
						</ul>
					) : (
						<p className="pb-3 text-mute">אין מנויים פעילים כרגע.</p>
					)}
				</Card>
				{over.length ? (
					<Card className="order-6 !pb-2">
						<CardHead title="בוטלו או הסתיימו" />
						<p className="mb-1 flex items-center gap-2 text-[15px] text-mute">
							<Art name="spark" size={20} />
							אם אחד מהם יחייב שוב, הוא יחזור לרשימה ותישלח התראה.
						</p>
						<ul className="divide-y divide-line">
							{over.map(item => (
								<li key={item.id}>
									<ItemRow
										item={item}
										today={today}
										sub={
											item.endsOn
												? `סומן כמבוטל ב-${dateOf(item.endsOn, today)}`
												: `חיוב אחרון ב-${dateOf(item.lastOn, today)}`
										}
										end={<EndAmount value={item.amount} exact />}
									/>
								</li>
							))}
						</ul>
					</Card>
				) : null}
			</div>
		</div>
	)
}

const EndYear = ({ item }: { item: Item }) => (
	<span className="shrink-0 text-end">
		<Money value={-item.amount * PER_YEAR[item.cadence]} className="font-bold" />
		<span className="block text-[13.5px] text-mute">בשנה</span>
	</span>
)

const Risen = ({ item, today }: { item: Item; today: Day }) => {
	if (!item.rise) return null
	const by = item.rise.from - item.rise.to
	return (
		<ItemRow
			item={item}
			today={today}
			sub={
				<>
					מ-{dayMonth(item.rise.on)}: <Money value={-item.rise.from} exact /> עלה ל-
					<Money value={-item.rise.to} exact />
				</>
			}
			end={
				<>
					<Money value={by} sign exact className="text-[17px] font-bold text-bad" />
					<span className="block text-[13.5px] text-mute">
						<Money value={by * PER_YEAR[item.cadence]} /> בשנה
					</span>
				</>
			}
		/>
	)
}
