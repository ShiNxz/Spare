'use client'

import { Plus, Search } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Button, cx, Input, Spinner } from '@/components/ui'
import { clientApi } from '@/lib/client'
import { detailOf, NAME_MAX, type Product } from './types'

const isBarcode = (text: string) => /^\d{8,14}$/.test(text)

/**
 * A field that suggests real products from the supermarkets' price files while typing. Enter takes the marked one, or
 * the text as it is (`onText`), so adding never has to wait for the suggestions.
 */
export const ProductSearch = ({
	label,
	placeholder,
	initial = '',
	onProduct,
	onText,
	inline,
}: {
	label: string
	placeholder: string
	initial?: string
	onProduct: (product: Product) => void
	onText?: (text: string) => void
	/** The suggestions push the content down instead of floating over it (inside a sheet). */
	inline?: boolean
}) => {
	const id = useId()
	const input = useRef<HTMLInputElement>(null)
	const box = useRef<HTMLDivElement>(null)
	const [text, setText] = useState(initial)
	const [found, setFound] = useState<{ q: string; list: Product[]; failed?: boolean } | null>(null)
	const [open, setOpen] = useState(!!inline)
	const [active, setActive] = useState(-1)
	const q = text.trim()

	useEffect(() => {
		if (q.length < 2) return
		let current = true
		const timer = setTimeout(async () => {
			const res = await clientApi()
				.shopping.products.get({ query: { q: q.slice(0, 60) } })
				.catch(() => null)
			if (current) setFound({ q, list: res?.data ?? [], failed: !res?.data })
		}, 180)
		return () => {
			current = false
			clearTimeout(timer)
		}
	}, [q])
	useEffect(() => {
		if (!open || inline) return
		const away = (event: PointerEvent) => !box.current?.contains(event.target as Node) && setOpen(false)
		document.addEventListener('pointerdown', away)
		return () => document.removeEventListener('pointerdown', away)
	}, [open, inline])

	const waiting = q.length >= 2 && found?.q !== q
	const list = q.length >= 2 ? (found?.list ?? []) : []
	const done = () => {
		setActive(-1)
		if (inline) return
		setText('')
		setFound(null)
		setOpen(false)
		input.current?.focus()
	}
	const take = (product: Product) => {
		onProduct(product)
		done()
	}
	const submit = () => {
		const marked = list[active]
		if (marked) return take(marked)
		if (isBarcode(q) && found?.q === q && found.list[0]) return take(found.list[0])
		if (!q || !onText) return
		onText(q.slice(0, NAME_MAX))
		done()
	}
	const shown = open && q.length >= 2

	return (
		<div ref={box} className="relative">
			<form
				onSubmit={event => {
					event.preventDefault()
					submit()
				}}
				className="flex gap-2"
			>
				<div className="relative min-w-0 flex-1">
					<Search
						size={20}
						aria-hidden="true"
						className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-mute"
					/>
					<Input
						ref={input}
						role="combobox"
						aria-label={label}
						aria-expanded={shown}
						aria-controls={`${id}-list`}
						aria-autocomplete="list"
						aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
						autoComplete="off"
						enterKeyHint="done"
						maxLength={NAME_MAX}
						placeholder={placeholder}
						value={text}
						onFocus={() => setOpen(true)}
						onChange={event => {
							setText(event.target.value)
							setActive(-1)
							setOpen(true)
						}}
						onKeyDown={event => {
							if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
								event.preventDefault()
								setOpen(true)
								const step = event.key === 'ArrowDown' ? 1 : -1
								setActive(now => Math.min(list.length - 1, Math.max(-1, now + step)))
							} else if (event.key === 'Escape' && open && !inline) {
								event.preventDefault()
								setOpen(false)
							}
						}}
						className="ps-12"
					/>
				</div>
				{onText ? (
					<Button
						type="submit"
						variant="primary"
						disabled={!q}
						aria-label="להוסיף לרשימה"
						className="min-h-[54px] w-[54px] px-0"
					>
						<Plus size={24} aria-hidden="true" />
					</Button>
				) : null}
			</form>
			{shown ? (
				<div
					className={cx(
						'overflow-hidden rounded-[22px] bg-white',
						inline
							? 'mt-2 shadow-[inset_0_0_0_1.5px_var(--color-line)]'
							: 'absolute inset-x-0 top-full z-10 mt-2 shadow-[0_12px_40px_rgb(30_26_60/.2)]',
					)}
				>
					{onText ? (
						<button
							type="button"
							onClick={() => {
								onText(q.slice(0, NAME_MAX))
								done()
							}}
							className="flex min-h-12 w-full items-center gap-3 border-b border-line px-4 text-start hover:bg-bg"
						>
							<Plus size={18} aria-hidden="true" className="shrink-0 text-act" />
							<span className="min-w-0 flex-1 truncate">
								רק <strong>{q}</strong>
							</span>
							<span className="shrink-0 text-[13.5px] text-mute">בלי מחיר</span>
						</button>
					) : null}
					<div
						id={`${id}-list`}
						role="listbox"
						aria-label="מוצרים מהסופרים"
						className={cx(
							'max-h-[min(46dvh,400px)] overflow-y-auto overscroll-contain',
							waiting && list.length > 0 && 'opacity-60',
						)}
					>
						{list.map((product, i) => (
							<div
								key={product.barcode}
								id={`${id}-${i}`}
								role="option"
								tabIndex={-1}
								aria-selected={i === active}
								ref={i === active ? el => el?.scrollIntoView({ block: 'nearest' }) : undefined}
								onPointerDown={event => event.preventDefault()}
								onClick={() => take(product)}
								onKeyDown={undefined}
								className={cx(
									'flex min-h-14 cursor-pointer flex-col justify-center px-4 py-2 hover:bg-bg',
									i === active && 'bg-act-soft',
								)}
							>
								<span className="font-medium leading-snug">{product.name}</span>
								<span className="text-[13.5px] text-mute">{detailOf(product) || product.barcode}</span>
							</div>
						))}
					</div>
					{!list.length ? (
						<p role="status" className="flex min-h-12 items-center gap-2 px-4 py-2 text-[15px] text-mute">
							{waiting ? (
								<>
									<Spinner size={16} /> מחפשים מוצרים
								</>
							) : found?.failed ? (
								'החיפוש לא זמין כרגע. אפשר לנסות שוב בעוד רגע.'
							) : (
								'לא נמצא מוצר כזה בקובצי המחירים.'
							)}
						</p>
					) : null}
				</div>
			) : null}
		</div>
	)
}
