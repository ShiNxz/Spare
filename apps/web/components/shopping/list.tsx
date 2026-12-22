'use client'

import { Check, WifiOff } from 'lucide-react'
import { useState } from 'react'
import { Avatar } from '@/components/art'
import { Button, Card, Confirm, cx, Empty } from '@/components/ui'
import { plural } from '@/lib/format'
import { type Change, ItemSheet } from './item-sheet'
import { ProductSearch } from './product-search'
import { detailOf, isNew, type Item, type Product } from './types'

const Line = ({
	item,
	shared,
	onToggle,
	onOpen,
}: {
	item: Item
	shared: boolean
	onToggle: () => void
	onOpen: () => void
}) => {
	const product = item.product && item.product.name !== item.name ? item.product.name : null
	const detail = product ?? detailOf(item.product)
	return (
		<li className={cx('flex items-center gap-1', isNew(item) && 'opacity-60')}>
			<button
				type="button"
				role="checkbox"
				aria-checked={item.done}
				aria-label={item.name}
				disabled={isNew(item)}
				onClick={onToggle}
				className="-ms-2 flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-2xl px-2 py-2 text-start"
			>
				<span
					aria-hidden="true"
					className={cx(
						'flex size-8 shrink-0 items-center justify-center rounded-full border-2 transition-colors',
						item.done ? 'border-good-fill bg-good-fill text-white' : 'border-act-mid bg-white',
					)}
				>
					{item.done ? <Check size={20} strokeWidth={3} /> : null}
				</span>
				<span className="min-w-0 flex-1">
					<span
						className={cx('line-clamp-2 text-[17px] font-medium leading-snug', item.done && 'text-mute line-through')}
					>
						{item.name}
					</span>
					{item.done ? null : (
						<span className="block truncate text-[13.5px] text-mute">{item.barcode ? detail : 'בלי מוצר ומחיר'}</span>
					)}
				</span>
				{shared ? <Avatar name={item.by.name || 'מישהו'} size={26} /> : null}
			</button>
			<button
				type="button"
				disabled={isNew(item)}
				onClick={onOpen}
				aria-label={`${item.name}, כמות ${item.qty}. לעריכה`}
				className={cx(
					'num flex h-11 min-w-12 shrink-0 items-center justify-center rounded-[14px] px-2 font-bold transition-colors hover:bg-track',
					item.done ? 'text-mute' : 'bg-act-soft text-act',
				)}
			>
				×{item.qty}
			</button>
		</li>
	)
}

export const ShoppingList = ({
	items,
	shared,
	offline,
	onAddText,
	onAddProduct,
	onToggle,
	onSave,
	onRemove,
	onClear,
}: {
	items: readonly Item[]
	shared: boolean
	offline: boolean
	onAddText: (text: string) => void
	onAddProduct: (product: Product) => void
	onToggle: (item: Item) => void
	onSave: (item: Item, change: Change) => void
	onRemove: (item: Item) => void
	onClear: () => void
}) => {
	const [editing, setEditing] = useState<string | null>(null)
	const [clearing, setClearing] = useState(false)
	const todo = items.filter(i => !i.done)
	const done = items.filter(i => i.done)
	const line = (item: Item) => (
		<Line
			key={item.id}
			item={item}
			shared={shared}
			onToggle={() => onToggle(item)}
			onOpen={() => setEditing(item.id)}
		/>
	)
	return (
		<div className="flex flex-col gap-4">
			<ProductSearch label="מה לקנות" placeholder="מה לקנות" onText={onAddText} onProduct={onAddProduct} />
			{offline ? (
				<p role="status" className="flex items-center gap-2 rounded-[18px] bg-warn-soft px-4 py-3 text-[15px]">
					<WifiOff size={18} aria-hidden="true" className="shrink-0" />
					אין חיבור כרגע. הרשימה תתעדכן כשהוא יחזור.
				</p>
			) : null}
			{items.length === 0 ? (
				<Card>
					<Empty art="cart" title="הרשימה ריקה">
						כותבים למעלה מה חסר בבית. בחירת מוצר מההצעות מאפשרת להשוות מחירים בין הסופרים.
					</Empty>
				</Card>
			) : (
				<Card label="לקנות" className="py-2 sm:py-3">
					{todo.length ? (
						<ul className="divide-y divide-line">{todo.map(line)}</ul>
					) : (
						<p className="py-6 text-center font-semibold">הכול כבר בעגלה</p>
					)}
				</Card>
			)}
			{done.length ? (
				<Card label="בעגלה" className="pb-2 sm:pb-3">
					<div className="flex items-center justify-between gap-3">
						<h2 className="text-lg font-bold">
							בעגלה <span className="num font-medium text-mute">{done.length}</span>
						</h2>
						<Button size="sm" variant="quiet" className="-me-2 min-h-11" onClick={() => setClearing(true)}>
							לנקות
						</Button>
					</div>
					<ul className="divide-y divide-line">{done.map(line)}</ul>
				</Card>
			) : null}
			<ItemSheet
				item={items.find(i => i.id === editing) ?? null}
				onClose={() => setEditing(null)}
				onSave={(item, change) => {
					setEditing(null)
					onSave(item, change)
				}}
				onRemove={onRemove}
			/>
			<Confirm
				open={clearing}
				onClose={() => setClearing(false)}
				title="לנקות את מה שבעגלה?"
				yes="לנקות"
				danger
				onYes={() => {
					setClearing(false)
					onClear()
				}}
			>
				{plural(done.length, 'פריט מסומן אחד יימחק', 'פריטים מסומנים יימחקו')} מהרשימה{shared ? ', גם לשאר הבית' : ''}.
			</Confirm>
		</div>
	)
}
