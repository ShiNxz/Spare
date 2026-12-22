import { type Day, dayOfMonth, sumOf } from 'core'
import { Card, CardHead, Empty, Money, Notice, Progress, Rows, TextLink } from '@/components/ui'
import { dayMonth, monthName, monthYear, plural } from '@/lib/format'
import { SetStatus } from './actions'
import { daysOf } from './days'
import { AddItem } from './item-form'
import {
	artOf,
	type CalendarData,
	countdown,
	dateOf,
	isActive,
	isLate,
	isQuestion,
	type Item,
	perMonthOf,
	planOf,
	type RecurringData,
} from './model'
import { MonthGrid } from './month-grid'
import { More } from './more'
import { EndAmount, ItemRow, Name } from './parts'
import { Questions } from './questions'
import { Disc } from '@/components/art'
import { Row } from '@/components/ui'

export const MonthTab = ({ data, month }: { data: RecurringData; month: CalendarData }) => {
	const { items, today } = data
	const byId = new Map(items.map(item => [item.id, item]))
	const due = month.due.filter(d => d.amount < 0 && !d.late).sort((a, b) => (a.on < b.on ? -1 : 1))
	const done = month.done.filter(d => d.amount < 0).sort((a, b) => (a.on > b.on ? -1 : 1))
	const late = items.filter(item => item.amount < 0 && isLate(item, today))
	const coming = -sumOf(due.map(d => d.amount)) - sumOf(late.map(item => item.amount))
	const paid = -sumOf(done.map(d => d.amount))
	const plans = items.filter(item => item.cadence === 'installments' && isActive(item))
	const income = items.filter(item => item.amount > 0 && isActive(item))
	const hidden = items.filter(item => !isActive(item))
	const name = monthName(today)

	return (
		<div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start">
			<div className="contents lg:flex lg:flex-col lg:gap-4">
				<Card className="order-1" label={`תשלומים קבועים ב${name}`}>
					<div className="mb-3.5 flex items-end justify-between gap-3">
						<p>
							<span className="block text-sm text-mute">עוד ירדו החודש</span>
							<Money value={coming} className="text-[32px] font-extrabold leading-tight text-act" />
						</p>
						<p className="text-end text-sm text-mute">
							מתוך
							<Money value={coming + paid} className="block text-base font-bold text-ink" />
						</p>
					</div>
					<MonthGrid days={daysOf(month, 'out')} today={today} label={`${name}, ימים עם תשלומים קבועים`} />
				</Card>
				<div className="order-2 empty:hidden">
					<Questions items={items.filter(isQuestion)} payers={data.payers} today={today} />
				</div>
				<div className="order-6">
					<Income items={income} today={today} />
				</div>
				{hidden.length ? (
					<div className="order-7">
						<Hidden items={hidden} today={today} />
					</div>
				) : null}
			</div>
			<div className="contents lg:flex lg:flex-col lg:gap-4">
				{late.length ? (
					<Card className="order-3 !pb-2">
						<CardHead title="היו אמורים לרדת" />
						<Rows>
							{late.map(item => (
								<ItemRow
									key={item.id}
									item={item}
									today={today}
									tone="bad"
									sub={countdown(item.nextOn, today)}
									end={<EndAmount value={item.amount} about={item.variable} sub={`צפוי ב-${dayMonth(item.nextOn)}`} />}
								/>
							))}
						</Rows>
					</Card>
				) : null}
				<Card className="order-4 !pb-2">
					<CardHead title="עוד לא ירדו">
						{due.length ? (
							<span className="text-[15px] text-mute">{plural(due.length, 'תשלום אחד', 'תשלומים')}</span>
						) : null}
					</CardHead>
					{due.length ? (
						<Rows>
							{due.map(d => (
								<Row
									key={`${d.id}:${d.on}`}
									href={`/recurring/${d.itemId}`}
									start={<Disc name={artOf(d)} />}
									title={<Name>{d.name}</Name>}
									sub={byId.get(d.itemId)?.account ?? 'נרשם ידנית'}
									end={
										<EndAmount
											value={d.amount}
											about={d.variable}
											sub={d.on === today ? 'יורד היום' : `יורד ב-${dayOfMonth(d.on)}`}
										/>
									}
								/>
							))}
						</Rows>
					) : (
						<p className="pb-3 text-mute">כל התשלומים הקבועים של {name} כבר ירדו.</p>
					)}
				</Card>
				<Card className="order-5 !pb-2">
					<CardHead title="כבר ירדו">
						{done.length ? <Money value={paid} className="text-[15px] text-mute" /> : null}
					</CardHead>
					{done.length ? (
						<More first={6}>
							{done.map(d => {
								const item = byId.get(d.itemId)
								const rise = item?.rise && item.rise.on.slice(0, 7) === today.slice(0, 7) ? item.rise : null
								return (
									<Row
										key={d.id}
										href={`/recurring/${d.itemId}`}
										start={<Disc name={artOf(d)} />}
										title={<Name>{d.name}</Name>}
										tone={rise ? 'bad' : undefined}
										sub={
											rise ? (
												<>
													התייקר ב-
													<Money value={rise.from - rise.to} exact />
												</>
											) : d.assumed ? (
												'לפי הרישום הידני'
											) : (
												item?.account
											)
										}
										end={<EndAmount value={d.amount} sub={`ירד ב-${dayOfMonth(d.on)}`} />}
									/>
								)
							})}
						</More>
					) : (
						<p className="pb-3 text-mute">החודש עוד לא ירד שום תשלום קבוע.</p>
					)}
				</Card>
				{plans.length ? (
					<div className="order-5">
						<Plans items={plans} today={today} />
					</div>
				) : null}
			</div>
		</div>
	)
}

/** Purchases paid in parts: how far along, when each ends, and what opens up in the month after. */
const Plans = ({ items, today }: { items: Item[]; today: Day }) => {
	const plans = items
		.map(item => ({ item, plan: planOf(item, today) }))
		.sort((a, b) => (a.plan.endsOn < b.plan.endsOn ? -1 : 1))
	const monthly = perMonthOf(items)
	return (
		<Card>
			<CardHead title="קניות בתשלומים">
				<span className="text-[15px] text-mute">
					<Money value={monthly} /> בחודש
				</span>
			</CardHead>
			<ul className="flex flex-col gap-5">
				{plans.map(({ item, plan }) => (
					<li key={item.id} className="flex flex-col gap-2">
						<Row
							href={`/recurring/${item.id}`}
							start={<Disc name={artOf(item)} />}
							title={<Name>{item.name}</Name>}
							sub={`${plan.paid} מתוך ${plan.total} שולמו`}
							end={
								<EndAmount
									value={item.amount}
									sub={
										<>
											נשארו <Money value={plan.rest} />
										</>
									}
								/>
							}
						/>
						<Progress
							percent={(plan.paid / plan.total) * 100}
							label={`${item.name}: ${plan.paid} מתוך ${plan.total} תשלומים שולמו`}
						/>
						<p className="text-[15px]">
							נגמר ב{monthYear(plan.endsOn)}, ואז מתפנים <Money value={-item.amount} className="font-bold" /> בחודש
						</p>
					</li>
				))}
			</ul>
			{plans.length > 1 ? (
				<p className="mt-4 border-t border-line pt-3 text-[15px] text-mute">
					כשכולם נגמרים, ב{monthYear(plans.at(-1)?.plan.endsOn ?? today)}, מתפנים{' '}
					<Money value={monthly} className="font-bold text-ink" /> בחודש.
				</p>
			) : null}
		</Card>
	)
}

const Income = ({ items, today }: { items: Item[]; today: Day }) => (
	<Card className="!pb-2">
		<CardHead title="הכנסות קבועות">
			{items.length ? (
				<span className="text-[15px] text-mute">
					בערך <Money value={-perMonthOf(items)} /> בחודש
				</span>
			) : null}
		</CardHead>
		{items.length ? (
			<Rows>
				{items.map(item => (
					<ItemRow
						key={item.id}
						item={item}
						today={today}
						sub={
							item.nextOn < today && !item.typed
								? `היה צפוי ב-${dayMonth(item.nextOn)}`
								: `צפוי ב-${dateOf(item.nextOn, today)}`
						}
						tone={item.nextOn < today && !item.typed ? 'bad' : undefined}
						end={
							<EndAmount
								value={item.amount}
								about={item.variable}
								sub={
									item.variable ? (
										<>
											<Money value={item.minAmount} /> עד <Money value={item.maxAmount} />
										</>
									) : null
								}
							/>
						}
					/>
				))}
			</Rows>
		) : (
			<p className="pb-3 text-mute">עוד לא זוהתה הכנסה שחוזרת על עצמה. משכורת מזוהה אחרי שתי כניסות.</p>
		)}
	</Card>
)

const Hidden = ({ items, today }: { items: Item[]; today: Day }) => (
	<details className="card group p-4 sm:p-5">
		<summary className="flex min-h-11 list-none items-center justify-between gap-3 font-bold [&::-webkit-details-marker]:hidden">
			הסתיימו או לא קבועים
			<span className="text-[15px] font-semibold text-act">
				<span className="group-open:hidden">להציג {items.length}</span>
				<span className="hidden group-open:inline">להסתיר</span>
			</span>
		</summary>
		<ul className="mt-2 divide-y divide-line">
			{items.map(item => (
				<li key={item.id} className="flex items-center gap-2">
					<div className="min-w-0 flex-1">
						<ItemRow
							item={item}
							today={today}
							sub={
								item.status === 'dismissed'
									? 'סומן כלא קבוע'
									: item.endsOn
										? `הסתיים ב-${dateOf(item.endsOn, today)}`
										: `חיוב אחרון ב-${dateOf(item.lastOn, today)}`
							}
							end={<EndAmount value={item.amount} />}
						/>
					</div>
					{item.status === 'dismissed' ? (
						<SetStatus item={item} status="confirmed" variant="quiet" done="חזר לתשלומים הקבועים">
							להחזיר
						</SetStatus>
					) : null}
				</li>
			))}
		</ul>
	</details>
)

/** Nothing found yet: either no bank, or a bank with too little history. */
export const NoItems = ({ connected }: { connected: boolean }) => (
	<Card>
		<Empty art="spark" title="עוד לא נמצאו תשלומים קבועים" action={<AddItem text="להוסיף ידנית" />}>
			{connected ? (
				'תשלום מזוהה אחרי שהוא חוזר פעמיים או שלוש. בינתיים אפשר להוסיף לבד, למשל שכר דירה במזומן.'
			) : (
				<>
					כשמחברים בנק או כרטיס אשראי, האפליקציה מוצאת לבד מה יורד כל חודש וכל שנה.{' '}
					<TextLink href="/settings">לחבר חשבון</TextLink>
				</>
			)}
		</Empty>
	</Card>
)
export const PartialHistory = () => (
	<Notice art="spark" title="יש עוד מה ללמוד">
		בינתיים יש מעט היסטוריה. תשלומים שיורדים פעם בחודשיים או פעם בשנה יתגלו בהמשך, ואפשר להוסיף אותם ידנית כבר עכשיו.
	</Notice>
)
