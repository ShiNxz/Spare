'use client'

import { type Day, INCOME_KIND_KEYS, INCOME_KINDS, type IncomeKind } from 'core'
import { Disc } from '@/components/art'
import { Button, Card, CardHead, Money, TextLink } from '@/components/ui'
import { useAct } from '@/lib/client'
import { fullDay, plural } from '@/lib/format'
import { SetStatus } from './actions'
import { artOf, dateOf, type Item, type Payer } from './model'

const CADENCE_ASK = {
	weekly: 'כל שבוע',
	monthly: 'כל חודש',
	bimonthly: 'כל חודשיים',
	quarterly: 'כל שלושה חודשים',
	yearly: 'פעם בשנה',
	installments: 'כל חודש',
} as const

/** What the app is not sure about, each with what it saw. */
export const Questions = ({ items, payers, today }: { items: Item[]; payers: Payer[]; today: Day }) =>
	items.length || payers.length ? (
		<Card>
			<CardHead title="צריך רק לאשר">
				<span className="text-[15px] text-mute">{plural(items.length + payers.length, 'שאלה אחת', 'שאלות')}</span>
			</CardHead>
			<ul className="flex flex-col divide-y divide-line">
				{items.map(item => (
					<li key={item.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
						<div className="flex items-center gap-3">
							<Disc name={artOf(item)} />
							<p className="min-w-0 flex-1">
								<bdi className="block truncate font-semibold">{item.name}</bdi>
								<span className="block text-[15px]">
									{item.amount > 0 ? 'נכנס' : 'יורד'} {CADENCE_ASK[item.cadence]}?
								</span>
							</p>
							<TextLink href={`/recurring/${item.id}`}>פרטים</TextLink>
						</div>
						{item.charges.length ? (
							<div className="rounded-2xl bg-bg px-3.5 py-2.5 text-sm">
								<p className="text-mute">
									{item.charges.length === 1 ? 'מה שראינו: חיוב אחד בשנה האחרונה' : 'מה שראינו'}
								</p>
								<ul className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
									{item.charges.slice(-4).map(charge => (
										<li key={charge.id}>
											{dateOf(charge.on, today)}{' '}
											<Money value={Math.abs(charge.amount)} exact className="font-semibold" />
										</li>
									))}
								</ul>
								<p className="mt-1 text-mute">אם כן, הבא צפוי ב-{fullDay(item.nextOn)}</p>
							</div>
						) : null}
						<div className="flex gap-2 *:flex-1">
							<SetStatus item={item} status="confirmed" variant="primary" icon="check" done="נוסף לתשלומים הקבועים">
								כן, קבוע
							</SetStatus>
							<SetStatus item={item} status="dismissed" icon="x" done="הבנו, זה לא קבוע">
								לא קבוע
							</SetStatus>
						</div>
					</li>
				))}
				{payers.map(payer => (
					<PayerQuestion key={payer.merchantKey} payer={payer} today={today} />
				))}
			</ul>
		</Card>
	) : null

const PayerQuestion = ({ payer, today }: { payer: Payer; today: Day }) => {
	const { act, busy } = useAct()
	const answer = (incomeKind: IncomeKind) =>
		act(api => api.payers.post({ merchantKey: payer.merchantKey, incomeKind }), { done: 'נשמר גם לפעמים הבאות' })
	return (
		<li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
			<div className="flex items-center gap-3">
				<Disc name="coins" />
				<p className="min-w-0 flex-1">
					<bdi className="block truncate font-semibold">{payer.name}</bdi>
					<span className="block text-[15px]">מה הכסף הזה?</span>
				</p>
				<p className="text-end">
					<Money value={payer.amount} sign className="font-bold text-good" />
					<span className="block text-[13.5px] text-mute">
						{dateOf(payer.on, today)}
						{payer.count > 1 ? `, ועוד ${plural(payer.count - 1, 'פעם אחת', 'פעמים')}` : ''}
					</span>
				</p>
			</div>
			<div className="grid grid-cols-2 gap-2">
				{INCOME_KIND_KEYS.map(kind => (
					<Button key={kind} size="sm" className="min-h-11 px-2" disabled={busy} onClick={() => answer(kind)}>
						{INCOME_KINDS[kind]}
					</Button>
				))}
			</div>
		</li>
	)
}
