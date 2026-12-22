'use client'
import { CADENCES, INCOME_KIND_KEYS, type IncomeKind } from 'core'
import Link from 'next/link'
import { type ReactNode, useState } from 'react'
import { Disc, INCOME_ART } from '@/components/art'
import { Button, Card, Money } from '@/components/ui'
import { useAct } from '@/lib/client'
import { SameActions } from '@/components/transactions/same'
import { plural, relativeDay } from '@/lib/format'
import { artOf } from './text'
import type { RecurringItem, RecurringList, SamePayment } from './types'

const PAYER_ANSWERS: Record<IncomeKind, string> = {
	salary: 'משכורת',
	self_employed: 'עבודה כעצמאי',
	allowance: 'קצבה',
	other: 'משהו אחר',
}

/** What the app is not sure about, answered here in one tap. */
export const Questions = ({
	items,
	payers,
	same,
	sameItems,
}: {
	items: RecurringItem[]
	payers: RecurringList['payers']
	same: SamePayment[]
	sameItems: NonNullable<RecurringItem['same']>[]
}) => {
	const [all, setAll] = useState(false)
	const list = [
		...same.map(pair => ({
			id: pair.typed.id,
			node: (
				<Same
					kind="payment"
					{...pair}
					saw={
						<>
							נרשם ידנית {relativeDay(pair.typed.on)}, והגיע מ<bdi>{pair.bank.account}</bdi> {relativeDay(pair.bank.on)}
						</>
					}
				/>
			),
		})),
		...sameItems.map(pair => ({
			id: pair.typed.id,
			node: <Same kind="recurring" {...pair} saw="תשלום קבוע שנרשם ידנית, ואחד דומה שזוהה בבנק" />,
		})),
		...payers.map(payer => ({ id: payer.merchantKey, node: <Payer payer={payer} /> })),
		...items.map(item => ({ id: item.id, node: <Suggested item={item} /> })),
	]
	if (!list.length) return null
	const shown = all ? list : list.slice(0, 2)
	return (
		<Card className="border-2 border-act-pale" label="שאלות שמחכות לתשובה">
			<h2 className="mb-1 text-lg font-bold">{plural(list.length, 'שאלה אחת אליך', 'שאלות אליך')}</h2>
			<ul className="divide-y divide-line">
				{shown.map(({ id, node }) => (
					<li key={id} className="py-3.5 last:pb-0">
						{node}
					</li>
				))}
			</ul>
			{list.length > shown.length ? (
				<Button variant="quiet" size="sm" className="mt-3" onClick={() => setAll(true)}>
					{plural(list.length - shown.length, 'עוד שאלה אחת', 'שאלות נוספות')}
				</Button>
			) : null}
		</Card>
	)
}

interface Side {
	id: string
	name: string
	amount: number
}
/** Typed in by hand, and in the bank too: nothing is joined before the person says. */
const Same = ({
	kind,
	typed,
	bank,
	saw,
}: {
	kind: 'payment' | 'recurring'
	typed: Side
	bank: Side
	saw: ReactNode
}) => {
	const base = kind === 'payment' ? '/transactions' : '/recurring'
	return (
		<>
			<div className="flex items-start gap-3">
				<Disc name="doc" />
				<div className="min-w-0 flex-1">
					<p className="font-semibold">זה אותו תשלום?</p>
					<ul className="mt-0.5">
						{[typed, bank].map(one => (
							<li key={one.id} className="flex items-baseline justify-between gap-3">
								<Link
									href={`${base}/${one.id}`}
									className="-my-1 min-w-0 truncate py-1 underline-offset-2 hover:underline"
								>
									<bdi>{one.name}</bdi>
								</Link>
								<Money value={Math.abs(one.amount)} exact className="font-semibold" />
							</li>
						))}
					</ul>
					<p className="mt-0.5 text-sm text-mute">{saw}. עד שתהיה תשובה, שניהם נספרים.</p>
				</div>
			</div>
			<div className="mt-3">
				<SameActions kind={kind} typed={typed.id} bank={bank.id} />
			</div>
		</>
	)
}

const Payer = ({ payer }: { payer: RecurringList['payers'][number] }) => {
	const { act, busy } = useAct()
	return (
		<>
			<div className="flex items-center gap-3">
				<Disc name="coins" />
				<p className="min-w-0 flex-1">
					<span className="block font-semibold">
						מה הכסף מ<bdi>{payer.name}</bdi>?
					</span>
					<span className="block text-sm text-mute">
						<Money value={payer.amount} />, {relativeDay(payer.on)}
						{payer.count > 1 ? `, נכנס ${payer.count} פעמים` : ''}. התשובה תישמר גם לפעם הבאה.
					</span>
				</p>
			</div>
			<div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
				{INCOME_KIND_KEYS.map(kind => (
					<Button
						key={kind}
						size="sm"
						disabled={busy}
						className="min-h-11 justify-start !px-2.5 sm:justify-center"
						onClick={() =>
							act(api => api.payers.post({ merchantKey: payer.merchantKey, incomeKind: kind }), { done: 'נשמר' })
						}
					>
						<Disc name={INCOME_ART[kind]} size={26} />
						{PAYER_ANSWERS[kind]}
					</Button>
				))}
			</div>
		</>
	)
}

const Suggested = ({ item }: { item: RecurringItem }) => {
	const { act, busy } = useAct()
	const answer = (status: 'confirmed' | 'dismissed') =>
		act(api => api.recurring({ id: item.id }).patch({ status }), {
			done: status === 'confirmed' ? 'נוסף לתשלומים הקבועים' : 'לא נספור את זה כקבוע',
		})
	return (
		<div className="flex flex-wrap items-center gap-3">
			<Disc name={artOf(item.category)} />
			<p className="min-w-[180px] flex-1">
				<span className="block font-semibold">
					<bdi>{item.name}</bdi>: {item.amount > 0 ? 'זו הכנסה קבועה?' : 'זה תשלום קבוע?'}
				</span>
				<span className="block text-sm text-mute">
					<Money value={Math.abs(item.amount)} />, {CADENCES[item.cadence]}, הבא {relativeDay(item.nextOn)}
				</span>
			</p>
			<div className="flex w-full gap-2 sm:w-auto">
				<Button
					size="sm"
					variant="primary"
					disabled={busy}
					className="min-h-11 flex-1 sm:min-w-20"
					onClick={() => answer('confirmed')}
				>
					כן
				</Button>
				<Button size="sm" disabled={busy} className="min-h-11 flex-1 sm:min-w-20" onClick={() => answer('dismissed')}>
					לא
				</Button>
			</div>
		</div>
	)
}
