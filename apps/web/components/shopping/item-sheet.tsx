'use client'

import { Minus, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button, Confirm, Field, IconButton, Input, Sheet } from '@/components/ui'
import { ProductSearch } from './product-search'
import { detailOf, type Item, NAME_MAX, QTY_MAX } from './types'

export type Change = { name?: string; qty?: number; barcode?: string | null; product?: Item['product'] }

const Form = ({ item, onSave, onRemove }: { item: Item; onSave: (change: Change) => void; onRemove: () => void }) => {
	const [name, setName] = useState(item.name)
	const [qty, setQty] = useState(item.qty)
	const [picked, setPicked] = useState({ barcode: item.barcode, product: item.product })
	const [searching, setSearching] = useState(!item.barcode)
	return (
		<div className="flex flex-col gap-5">
			<Field label="שם ברשימה">
				{ids => <Input {...ids} value={name} maxLength={NAME_MAX} onChange={event => setName(event.target.value)} />}
			</Field>
			<div className="flex items-center justify-between gap-4">
				<span id="qty-label" className="font-semibold">
					כמות
				</span>
				<div role="group" aria-labelledby="qty-label" className="flex items-center gap-2">
					<IconButton
						label="אחד פחות"
						disabled={qty <= 1}
						onClick={() => setQty(q => q - 1)}
						className="bg-act-soft! hover:bg-track!"
					>
						<Minus size={20} />
					</IconButton>
					<span role="status" className="num w-10 text-center text-xl font-bold">
						{qty}
					</span>
					<IconButton
						label="אחד יותר"
						disabled={qty >= QTY_MAX}
						onClick={() => setQty(q => q + 1)}
						className="bg-act-soft! hover:bg-track!"
					>
						<Plus size={20} />
					</IconButton>
				</div>
			</div>
			<div className="flex flex-col gap-2">
				<p className="font-semibold">המוצר להשוואת מחירים</p>
				{picked.barcode && !searching ? (
					<div className="rounded-[18px] bg-bg px-4 py-3">
						<p className="font-medium">{picked.product?.name ?? picked.barcode}</p>
						<p className="text-[13.5px] text-mute">{detailOf(picked.product)}</p>
						<div className="mt-1 -mb-1 flex gap-5">
							<button
								type="button"
								onClick={() => setSearching(true)}
								className="min-h-11 text-[15px] font-semibold text-act"
							>
								להחליף
							</button>
							<button
								type="button"
								onClick={() => {
									setPicked({ barcode: null, product: null })
									setSearching(true)
								}}
								className="min-h-11 text-[15px] font-semibold text-act"
							>
								בלי מוצר
							</button>
						</div>
					</div>
				) : (
					<ProductSearch
						inline
						label="חיפוש מוצר"
						placeholder="שם או ברקוד"
						initial={item.name}
						onProduct={({ barcode, name: title, maker, size }) => {
							setPicked({ barcode, product: { name: title, maker, size } })
							setSearching(false)
						}}
					/>
				)}
			</div>
			<div className="flex gap-3">
				<Button
					variant="primary"
					className="flex-1"
					disabled={!name.trim()}
					onClick={() =>
						onSave({
							...(name.trim() !== item.name ? { name: name.trim() } : {}),
							...(qty !== item.qty ? { qty } : {}),
							...(picked.barcode !== item.barcode ? picked : {}),
						})
					}
				>
					לשמור
				</Button>
				<Button variant="dangerSoft" onClick={onRemove}>
					<Trash2 size={18} aria-hidden="true" />
					למחוק
				</Button>
			</div>
		</div>
	)
}

export const ItemSheet = ({
	item,
	onClose,
	onSave,
	onRemove,
}: {
	item: Item | null
	onClose: () => void
	onSave: (item: Item, change: Change) => void
	onRemove: (item: Item) => void
}) => {
	const [asking, setAsking] = useState<Item | null>(null)
	return (
		<>
			<Sheet open={item !== null} onClose={onClose} title="עריכת פריט">
				{item ? (
					<Form
						key={item.id}
						item={item}
						onSave={change => onSave(item, change)}
						onRemove={() => {
							setAsking(item)
							onClose()
						}}
					/>
				) : null}
			</Sheet>
			<Confirm
				open={asking !== null}
				onClose={() => setAsking(null)}
				title={`למחוק את ${asking?.name ?? ''}?`}
				yes="למחוק"
				danger
				onYes={() => {
					if (asking) onRemove(asking)
					setAsking(null)
				}}
			>
				הפריט יימחק מהרשימה.
			</Confirm>
		</>
	)
}
