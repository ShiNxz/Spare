import { addDays, addMonths, dueDays, sumOf } from 'core'
import { Card, CardHead, Empty, Money, Rows } from '@/components/ui'
import { fullDay } from '@/lib/format'
import { AsideChip } from './actions'
import { AddItem } from './item-form'
import { artOf, countdown, isActive, monthsFrom, paceFor, perYearOf, type RecurringData } from './model'
import { EndAmount, ItemRow } from './parts'
import { YearStrip } from './year-strip'

export const YearTab = ({ data }: { data: RecurringData }) => {
	const { today } = data
	const active = data.items.filter(item => item.amount < 0 && isActive(item))
	const yearly = active.filter(item => item.cadence === 'yearly')
	const seldom = active.filter(item => item.cadence === 'bimonthly' || item.cadence === 'quarterly')
	const total = -sumOf(yearly.map(item => item.amount))
	const pace = paceFor(yearly, today)
	const steady = Math.ceil(total / 12 / 100) * 100
	const all = perYearOf(active.filter(item => item.cadence !== 'installments'))
	const until = addDays(addMonths(today, 12, 1), -1)
	const lands = [...yearly, ...seldom].flatMap(item =>
		dueDays(item, today, until).map(on => ({
			itemId: item.id,
			name: item.name,
			on,
			amount: item.amount,
			art: artOf(item),
			yearly: item.cadence === 'yearly',
		})),
	)
	const months = monthsFrom(today, 12).map(month => ({
		month,
		entries: lands.filter(e => e.on.startsWith(month)).sort((a, b) => (a.on < b.on ? -1 : 1)),
	}))
	return (
		<div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start">
			<div className="flex flex-col gap-4">
				{yearly.length ? (
					<Card label="סיכום שנתי">
						<p className="text-sm text-mute">פעם בשנה, ביחד</p>
						<Money value={total} className="text-[32px] font-extrabold leading-tight text-act" />
						<p className="mt-1">
							אם שמים בצד <Money value={pace} className="font-bold" /> כל חודש מעכשיו, הכול מכוסה בזמן.
						</p>
						{pace > steady * 1.1 ? (
							<p className="mt-1 text-[15px] text-mute">
								זה יותר בהתחלה כי התשלומים הראשונים קרובים. אחרי שנה מספיקים <Money value={steady} /> בחודש.
							</p>
						) : null}
						<p className="mt-3 border-t border-line pt-3 text-[15px] text-mute">
							כל התשלומים הקבועים, גם החודשיים, עולים בערך <Money value={all} className="font-bold text-ink" /> בשנה.
						</p>
					</Card>
				) : null}
				{lands.length ? (
					<Card>
						<CardHead title="מתי זה יורד" />
						<YearStrip months={months} />
					</Card>
				) : null}
			</div>
			<div className="flex flex-col gap-4">
				<Card className={yearly.length ? '!pb-2' : ''}>
					{yearly.length ? (
						<>
							<CardHead title="תשלומים שנתיים" />
							<ul className="divide-y divide-line">
								{yearly.map(item => (
									<li key={item.id} className="py-2">
										<ItemRow
											item={item}
											today={today}
											sub={fullDay(item.nextOn)}
											end={<EndAmount value={item.amount} about={item.variable} sub={countdown(item.nextOn, today)} />}
										/>
										<div className="flex items-center justify-between gap-3 ps-14 pb-1 text-[15px]">
											<span>
												<Money value={item.perMonth ?? 0} className="font-semibold" />{' '}
												<span className="text-mute">בחודש עד אז</span>
											</span>
											<AsideChip item={{ id: item.id, name: item.name, setAside: item.setAside }} />
										</div>
									</li>
								))}
							</ul>
						</>
					) : (
						<Empty
							art="umb"
							title="עוד אין תשלומים שנתיים"
							action={<AddItem cadence="yearly" text="להוסיף תשלום שנתי" />}
						>
							ביטוח רכב, אגרת רישוי או דמי חבר יופיעו כאן אחרי שיתגלו. אפשר גם להוסיף לבד, כדי שלא יפתיעו.
						</Empty>
					)}
				</Card>
				{seldom.length ? (
					<Card className="!pb-2">
						<CardHead title="כל חודשיים או רבעון">
							<span className="text-[15px] text-mute">
								<Money value={perYearOf(seldom)} /> בשנה
							</span>
						</CardHead>
						<Rows>
							{seldom.map(item => (
								<ItemRow key={item.id} item={item} today={today} />
							))}
						</Rows>
					</Card>
				) : null}
			</div>
		</div>
	)
}
