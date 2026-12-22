'use client'

import { type Category, CATEGORIES, type IncomeKind, INCOME_KINDS, type TxKind, UNKNOWN_CURRENCY } from 'core'
import Link from 'next/link'
import { type ArtName, CATEGORY_ART, Disc, INCOME_ART } from '@/components/art'
import { cx, Money } from '@/components/ui'
import { isUnpriced } from '@/lib/format'
import { CATEGORY_COLOR } from './filter'

export interface TxLine {
	id: string
	on: string
	countsOn: string
	name: string
	amount: number
	category: Category
	kind: TxKind
	incomeKind: IncomeKind | null
	pending: boolean
	shared: boolean
	source: string
	note: string | null
	installment: { number: number; total: number } | null
	original: { amount: number; currency: string } | null
	account: { name: string; kind: string; number: string | null }
}

export const isMove = (kind: TxKind) => kind === 'transfer' || kind === 'card_payment'

export const artOf = (tx: { kind: TxKind; category: Category; incomeKind: IncomeKind | null }): ArtName =>
	tx.kind === 'income'
		? INCOME_ART[tx.incomeKind ?? 'other']
		: tx.kind === 'transfer'
			? 'swap'
			: tx.kind === 'card_payment'
				? 'card'
				: CATEGORY_ART[tx.category]

export const labelOf = (tx: { kind: TxKind; category: Category; incomeKind: IncomeKind | null }): string =>
	tx.kind === 'income'
		? tx.incomeKind
			? INCOME_KINDS[tx.incomeKind]
			: 'הכנסה, עוד לא סווגה'
		: tx.kind === 'transfer'
			? 'העברה בין החשבונות שלי'
			: tx.kind === 'card_payment'
				? 'חיוב כרטיס אשראי'
				: tx.kind === 'refund'
					? `זיכוי, ${CATEGORIES[tx.category]}`
					: CATEGORIES[tx.category]

/** The amount in the currency it was charged in. Hidden together with every other amount. */
export const Original = ({ amount, currency }: { amount: number; currency: string }) => {
	let text = `${(Math.abs(amount) / 100).toFixed(2)} ${currency}`
	if (currency === UNKNOWN_CURRENCY)
		return (
			<span className="amount">
				<span className="num">{(Math.abs(amount) / 100).toFixed(2)}</span> במטבע זר
			</span>
		)
	try {
		text = new Intl.NumberFormat('en-US', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).format(
			Math.abs(amount) / 100,
		)
	} catch {}
	return <span className="num amount">{text}</span>
}

/** Money of one transaction: spending without a sign, money in with a green plus, what is not counted in grey. */
export const TxMoney = ({
	tx,
	exact,
	className,
}: {
	tx: { amount: number; kind: TxKind }
	exact?: boolean
	className?: string
}) =>
	isMove(tx.kind) ? (
		<Money value={Math.abs(tx.amount)} exact={exact} className={cx('text-mute', className)} />
	) : tx.amount > 0 ? (
		<Money value={tx.amount} exact={exact} sign className={cx('text-good', className)} />
	) : (
		<Money value={-tx.amount} exact={exact} className={className} />
	)

export const Tag = ({ children, tone = 'act' }: { children: string; tone?: 'act' | 'warn' | 'mute' }) => (
	<span
		className={cx(
			'inline-flex items-center rounded-full px-2 py-0.5 text-[12.5px] font-medium',
			tone === 'act' ? 'bg-act-soft text-act' : tone === 'warn' ? 'bg-warn-soft text-warn' : 'bg-track text-mute',
		)}
	>
		{children}
	</span>
)

export const TxRow = ({ tx }: { tx: TxLine }) => {
	const bits = [
		labelOf(tx),
		tx.source === 'apple_pay' ? 'Apple Pay' : null,
		tx.installment ? `תשלום ${tx.installment.number} מתוך ${tx.installment.total}` : null,
	].filter(Boolean)
	return (
		<Link
			href={`/transactions/${tx.id}`}
			className="-mx-2 flex min-h-[66px] items-center gap-3 rounded-2xl px-2 py-2 transition-colors hover:bg-bg"
		>
			<Disc name={artOf(tx)} />
			<span className="min-w-0 flex-1">
				<span className="block truncate font-semibold">
					<bdi>{tx.name}</bdi>
				</span>
				<span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13.5px] text-mute">
					<span>{bits.join(', ')}</span>
					{isMove(tx.kind) ? <Tag tone="mute">לא נספר</Tag> : null}
					{isUnpriced(tx) ? <Tag tone="warn">עוד לא נספר</Tag> : null}
					{tx.pending ? <Tag tone="warn">עוד לא סופי</Tag> : null}
					{tx.shared ? <Tag>משותף</Tag> : null}
				</span>
				{tx.note ? (
					<span className="block truncate text-[13.5px] text-mute">
						<bdi>{tx.note}</bdi>
					</span>
				) : null}
			</span>
			<span className="shrink-0 text-end">
				{tx.original && isUnpriced(tx) ? (
					<span className="block text-[17px] font-bold">
						<Original {...tx.original} />
					</span>
				) : (
					<>
						<TxMoney tx={tx} className="block text-[17px] font-bold" />
						{tx.original ? (
							<span className="block text-[13px] text-mute">
								<Original {...tx.original} />
							</span>
						) : null}
					</>
				)}
			</span>
		</Link>
	)
}

/** Categories as a grid of drawings. */
export const CategoryGrid = ({
	value,
	onChange,
	options,
	label,
}: {
	value: Category | null
	onChange: (category: Category) => void
	options: readonly Category[]
	label: string
}) => (
	<div role="group" aria-label={label} className="grid grid-cols-4 gap-x-1 gap-y-1.5 sm:grid-cols-5">
		{options.map(category => (
			<button
				key={category}
				type="button"
				aria-pressed={value === category}
				onClick={() => onChange(category)}
				className={cx(
					'flex min-h-[86px] flex-col items-center gap-1 rounded-2xl px-0.5 py-2 text-[13px] leading-tight transition-colors',
					value === category
						? 'bg-act-soft font-bold text-act shadow-[inset_0_0_0_2px_var(--color-act)]'
						: 'hover:bg-bg',
				)}
			>
				<Disc name={CATEGORY_ART[category]} size={44} />
				{CATEGORIES[category]}
			</button>
		))}
	</div>
)

export const ColorDot = ({ category }: { category: Category }) => (
	<span
		aria-hidden="true"
		className="size-2.5 shrink-0 rounded-full"
		style={{ background: CATEGORY_COLOR[category] }}
	/>
)
