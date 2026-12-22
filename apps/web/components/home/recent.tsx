import { CATEGORIES } from 'core'
import Link from 'next/link'
import { CATEGORY_ART, Disc, INCOME_ART } from '@/components/art'
import { Original } from '@/components/transactions/parts'
import { Money, Row } from '@/components/ui'
import { isUnpriced, relativeDay } from '@/lib/format'
import type { Transaction } from './types'

const about = (tx: Transaction) =>
	tx.kind === 'transfer'
		? 'העברה בין חשבונות'
		: tx.kind === 'card_payment'
			? 'תשלום לכרטיס אשראי'
			: tx.kind === 'refund'
				? 'זיכוי'
				: CATEGORIES[tx.category]

/** The end of the page: an indigo floor on a phone (as in the design), a quiet card on a computer. */
export const Recent = ({ rows, today }: { rows: Transaction[]; today: string }) => (
	<section
		aria-label="הפעולות האחרונות"
		className="-mx-[18px] mt-1 -mb-32 rounded-t-[34px] bg-act px-[18px] pt-5 pb-32 lg:card lg:m-0 lg:px-5 lg:pt-5 lg:pb-3"
	>
		<div className="mb-3 flex items-baseline justify-between text-white lg:mb-1 lg:text-ink">
			<h2 className="text-lg font-bold">הפעולות האחרונות</h2>
			<Link
				href="/transactions"
				className="-my-3 rounded-lg py-3 text-[15px] font-semibold hover:underline focus-visible:outline-current lg:text-act"
			>
				לכל התנועות
			</Link>
		</div>
		<ul className="divide-y divide-line rounded-3xl bg-white px-4 py-1 lg:grid lg:grid-cols-2 lg:gap-x-10 lg:divide-y-0 lg:p-0">
			{rows.length ? (
				rows.map(tx => {
					const income = tx.kind === 'income'
					const moved = tx.kind === 'transfer' || tx.kind === 'card_payment'
					return (
						<li key={tx.id}>
							<Row
								href={`/transactions/${tx.id}`}
								start={
									<Disc
										name={moved ? 'swap' : income ? INCOME_ART[tx.incomeKind ?? 'other'] : CATEGORY_ART[tx.category]}
									/>
								}
								title={<bdi>{tx.name}</bdi>}
								sub={[
									relativeDay(tx.on, today),
									about(tx),
									tx.installment ? `תשלום ${tx.installment.number} מתוך ${tx.installment.total}` : null,
									tx.pending ? 'עוד לא סופי' : null,
									isUnpriced(tx) ? 'עוד לא נספר' : null,
								]
									.filter(Boolean)
									.join(', ')}
								end={
									tx.original && isUnpriced(tx) ? (
										<span className="text-[17px] font-bold">
											<Original {...tx.original} />
										</span>
									) : income || tx.kind === 'refund' ? (
										<Money value={tx.amount} sign className="text-[17px] font-bold text-good" />
									) : (
										<Money value={Math.abs(tx.amount)} className="text-[17px] font-bold" />
									)
								}
							/>
						</li>
					)
				})
			) : (
				<li className="py-5 text-center text-mute">עוד אין תנועות.</li>
			)}
		</ul>
	</section>
)
