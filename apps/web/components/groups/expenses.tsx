'use client'

import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Avatar, Disc } from '@/components/art'
import { nameOf } from '@/components/house/types'
import { Button, Card, CardHead, Confirm, Empty, Money, Row, Rows, Sheet } from '@/components/ui'
import { useAct } from '@/lib/client'
import { longDay, plural, relativeDay } from '@/lib/format'
import { ExpenseSheet } from './expense-form'
import { artFor } from './expenses-art'
import type { Expense, Group } from './types'

const Details = ({
	group,
	expense,
	close,
	edit,
}: {
	group: Group
	expense: Expense
	close: () => void
	edit: () => void
}) => {
	const { act, busy } = useAct()
	const [asking, setAsking] = useState(false)
	const { members } = group
	const payer = members.find(m => m.id === expense.payerId)
	const extra = expense.items ? expense.amount - expense.items.reduce((sum, i) => sum + i.price, 0) : 0
	return (
		<div className="flex flex-col gap-5">
			<div className="flex items-center gap-4">
				<Disc name={artFor(expense.name)} size={60} />
				<div>
					<Money value={expense.amount} exact className="text-3xl font-extrabold" />
					<p className="text-[15px] text-mute">
						{longDay(expense.on)}, {payer?.me ? 'שילמתי אני' : `מהכיס של ${nameOf(members, expense.payerId)}`}
					</p>
				</div>
			</div>
			<section>
				<h3 className="font-bold">החלק של כל אחד</h3>
				<Rows>
					{members
						.filter(m => expense.parts[m.id])
						.map(m => (
							<div key={m.id} className="flex min-h-13 items-center gap-3 py-1.5">
								<Avatar name={m.name} size={32} />
								<span className="flex-1">{m.me ? 'אני' : m.name}</span>
								<Money value={expense.parts[m.id] ?? 0} exact className="font-semibold" />
							</div>
						))}
				</Rows>
			</section>
			{expense.items ? (
				<section>
					<h3 className="font-bold">מה היה בחשבונית</h3>
					<Rows>
						{expense.items.map((item, i) => (
							<div key={i} className="flex items-center gap-3 py-2.5">
								<span className="min-w-0 flex-1">
									<span className="block font-medium">{item.name}</span>
									<span className="block text-sm text-mute">
										{item.who.length === members.length ? 'כולם' : item.who.map(id => nameOf(members, id)).join(', ')}
									</span>
								</span>
								<Money value={item.price} exact />
							</div>
						))}
						{extra ? (
							<div className="flex items-center justify-between gap-3 py-2.5">
								<span>{extra > 0 ? 'טיפ, שירות ומיסים' : 'הנחה'}</span>
								<Money value={Math.abs(extra)} exact />
							</div>
						) : null}
					</Rows>
				</section>
			) : null}
			<div className="flex gap-3">
				<Button variant="primary" className="flex-1" onClick={edit}>
					<Pencil size={18} aria-hidden="true" />
					לערוך
				</Button>
				<Button variant="dangerSoft" className="flex-1" onClick={() => setAsking(true)}>
					<Trash2 size={18} aria-hidden="true" />
					למחוק
				</Button>
			</div>
			<Confirm
				open={asking}
				onClose={() => setAsking(false)}
				title={`למחוק את ${expense.name}`}
				yes="למחוק"
				danger
				busy={busy}
				onYes={async () => {
					const gone = await act(api => api.groups({ id: group.id }).expenses({ expenseId: expense.id }).delete(), {
						done: 'ההוצאה נמחקה',
					})
					if (gone) close()
				}}
			>
				ההוצאה תימחק אצל כולם, והחשבון יחושב מחדש. אי אפשר לשחזר.
			</Confirm>
		</div>
	)
}

/** A group's expenses, newest first, with what each one means for me. */
export const Expenses = ({ group }: { group: Group }) => {
	const [open, setOpen] = useState<{ kind: 'new' } | { kind: 'view' | 'edit'; id: string } | null>(null)
	// A sheet that gives way to another still reports its own closing, which must not close the other.
	const close = (kind: 'new' | 'view' | 'edit') => setOpen(now => (now?.kind === kind ? null : now))
	const me = group.members.find(m => m.me)?.id ?? ''
	const picked = open && open.kind !== 'new' ? group.expenses.find(e => e.id === open.id) : undefined
	return (
		<Card>
			<CardHead title="ההוצאות">
				{group.expenses.length ? (
					<span className="text-[15px] text-mute">
						{plural(group.expenses.length, 'הוצאה אחת', 'הוצאות')},{' '}
						<Money value={group.total} className="font-bold text-ink" />
					</span>
				) : null}
			</CardHead>
			<Button variant="primary" wide onClick={() => setOpen({ kind: 'new' })}>
				<Plus size={20} aria-hidden="true" />
				הוצאה חדשה
			</Button>
			{group.expenses.length ? (
				<Rows className="mt-2">
					{group.expenses.map(e => {
						const effect = (e.payerId === me ? e.amount : 0) - (e.parts[me] ?? 0)
						return (
							<Row
								key={e.id}
								onClick={() => setOpen({ kind: 'view', id: e.id })}
								start={<Disc name={artFor(e.name)} />}
								title={e.name}
								sub={`${relativeDay(e.on)}, ${e.payerId === me ? 'שילמתי' : `מהכיס של ${nameOf(group.members, e.payerId)}`}`}
								end={
									<>
										<span className="block">
											<Money value={e.amount} exact className="font-bold" />
										</span>
										<span className={`block text-[13px] ${effect > 0 ? 'text-good' : 'text-mute'}`}>
											{effect > 0 ? 'מגיע לי ' : effect < 0 ? 'החלק שלי ' : 'לא עליי'}
											{effect ? <Money value={Math.abs(effect)} exact /> : null}
										</span>
									</>
								}
							/>
						)
					})}
				</Rows>
			) : (
				<Empty art="food" title="עוד אין הוצאות">
					רושמים מי שילם ועל מה, והחשבון בין כולם מתעדכן לבד.
				</Empty>
			)}
			<ExpenseSheet open={open?.kind === 'new'} onClose={() => close('new')} group={group} />
			<ExpenseSheet
				open={open?.kind === 'edit' && !!picked}
				onClose={() => close('edit')}
				group={group}
				expense={picked ?? null}
			/>
			<Sheet open={open?.kind === 'view' && !!picked} onClose={() => close('view')} title={picked?.name ?? ''}>
				{picked ? (
					<Details
						group={group}
						expense={picked}
						close={() => close('view')}
						edit={() => setOpen({ kind: 'edit', id: picked.id })}
					/>
				) : null}
			</Sheet>
		</Card>
	)
}
