'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useMe } from '@/components/me'
import { LinkTabs } from '@/components/trends/parts'
import { cx, Money, PageHead } from '@/components/ui'
import { clientApi, errorText } from '@/lib/client'
import { plural } from '@/lib/format'
import { Compare } from './compare'
import type { Change } from './item-sheet'
import { ShoppingList } from './list'
import { PlaceSheet } from './place'
import { type Comparison, type Item, type List, NAME_MAX, type Product, QTY_MAX } from './types'

const POLL_MS = 4_000

/**
 * The list as this screen shows it. A change is drawn at once and sent after; while one is on its way the polled list is
 * older than the screen, so it is ignored, and the last change to land reads the list again.
 */
const useList = (initial: List) => {
	const [list, setList] = useState(initial)
	const [offline, setOffline] = useState(false)
	const sending = useRef(0)
	const changes = useRef(0)
	const pull = useCallback(async () => {
		if (sending.current) return
		const at = changes.current
		const res = await clientApi()
			.shopping.list.get()
			.catch(() => null)
		setOffline(!res?.data)
		if (res?.data && !sending.current && at === changes.current) setList(res.data)
	}, [])
	useEffect(() => {
		const tick = () => {
			if (document.visibilityState === 'visible') void pull()
		}
		const timer = setInterval(tick, POLL_MS)
		document.addEventListener('visibilitychange', tick)
		return () => {
			clearInterval(timer)
			document.removeEventListener('visibilitychange', tick)
		}
	}, [pull])
	const change = useCallback(
		async (draw: (items: Item[]) => Item[], send: () => Promise<{ error: unknown }>) => {
			changes.current++
			sending.current++
			setList(now => ({ ...now, items: draw(now.items) }))
			const res = await send().catch(() => null)
			sending.current--
			if (!res) toast.error('אין חיבור לשרת, אז השינוי לא נשמר')
			else if (res.error) toast.error(errorText(res.error))
			await pull()
		},
		[pull],
	)
	return { list, offline, change }
}

export const Shopping = ({ initial, view }: { initial: List; view: 'list' | 'compare' }) => {
	const { me } = useMe()
	const { list, offline, change } = useList(initial)
	const [here, setHere] = useState<{ lat: number; lon: number } | null>(null)
	const [placing, setPlacing] = useState(false)
	const [matching, setMatching] = useState(false)
	const [data, setData] = useState<Comparison | null>(null)
	const [state, setState] = useState<'loading' | 'ok' | 'failed'>('loading')
	const [again, setAgain] = useState(0)
	const { items } = list

	// What the comparison depends on: a new one runs when any of it changes, a moment after the last tap.
	const basket = items
		.filter(i => !i.done)
		.map(i => `${i.id}:${i.barcode}:${i.qty}:${i.name}`)
		.sort()
		.join('|')
	const place = here ? `${here.lat},${here.lon}` : me.home ? `${me.home.lat},${me.home.lon}` : ''
	const first = useRef(true)
	// `basket`, `place` and `again` are not read inside: they are what should start it again.
	useEffect(() => {
		let current = true
		setState('loading')
		const timer = setTimeout(
			async () => {
				const res = await clientApi()
					.shopping.compare.post(here ? { at: here } : {})
					.catch(() => null)
				if (!current) return
				if (res?.data) setData(res.data)
				setState(res?.data ? 'ok' : 'failed')
			},
			first.current ? 0 : 600,
		)
		first.current = false
		return () => {
			current = false
			clearTimeout(timer)
		}
	}, [basket, place, again])

	// Branches near a new area load in the background: look again now and then until they are in.
	const pending = !here && (data?.pendingStores ?? 0) > 0
	useEffect(() => {
		if (!pending) return
		const timer = setInterval(() => document.visibilityState === 'visible' && setAgain(n => n + 1), 60_000)
		return () => clearInterval(timer)
	}, [pending])

	const patch = (item: Item, next: Change & { done?: boolean }) => {
		if (!Object.keys(next).length) return
		const { product: _product, ...body } = next
		return change(
			all => all.map(i => (i.id === item.id ? { ...i, ...next } : i)),
			() => clientApi().shopping.list({ id: item.id }).patch(body),
		)
	}
	const add = (name: string, product: Product | null) => {
		const same = items.find(i => (product ? i.barcode === product.barcode : !i.barcode && i.name === name))
		if (same) {
			if (same.done) return void patch(same, { done: false, qty: 1 })
			toast(`${same.name} כבר ברשימה, הכמות עלתה`)
			return void patch(same, { qty: Math.min(QTY_MAX, same.qty + 1) })
		}
		const title = name.slice(0, NAME_MAX)
		void change(
			all => [
				{
					id: `new:${crypto.randomUUID()}`,
					name: title,
					qty: 1,
					done: false,
					barcode: product?.barcode ?? null,
					by: { name: me.name, me: true },
					product: product ? { name: product.name, maker: product.maker, size: product.size } : null,
				},
				...all,
			],
			() => clientApi().shopping.list.post({ name: title, barcode: product?.barcode ?? null }),
		)
	}
	const remove = (gone: Item[]) => {
		const ids = gone.map(i => i.id)
		return change(
			all => all.filter(i => !ids.includes(i.id)),
			() => clientApi().shopping.list.remove.post({ ids: ids.slice(0, 200) }),
		)
	}
	const match = async () => {
		setMatching(true)
		const free = items.filter(i => !i.done && !i.barcode)
		const found = await Promise.all(
			free.map(async item => {
				const res = await clientApi()
					.shopping.products.get({ query: { q: item.name.slice(0, 60) } })
					.catch(() => null)
				return { item, product: res?.data?.[0] ?? null }
			}),
		)
		const hits = found.filter((f): f is { item: Item; product: Product } => f.product !== null)
		await Promise.all(
			hits.map(({ item, product }) =>
				patch(item, {
					barcode: product.barcode,
					product: { name: product.name, maker: product.maker, size: product.size },
				}),
			),
		)
		setMatching(false)
		if (hits.length)
			toast.success(
				`${plural(hits.length, 'פריט אחד קיבל מוצר', 'פריטים קיבלו מוצר')}. כדאי לבדוק ברשימה שזה המוצר הנכון`,
			)
		else toast('לא נמצאו מוצרים מתאימים לפריטים האלה')
	}

	const todo = items.filter(i => !i.done).length
	const best = data?.quotes.find(q => q.storeId === data.recommended)
	return (
		<div className="flex flex-col gap-4 lg:gap-6">
			<PageHead
				title="רשימת קניות"
				sub={
					<>
						{todo ? plural(todo, 'פריט אחד לקנות', 'פריטים לקנות') : 'אין מה לקנות כרגע'}
						{list.shared ? `, משותפת עם ${me.household?.name ?? 'הבית'}` : ''}
					</>
				}
			/>
			<LinkTabs
				label="תצוגה"
				value={view}
				className="lg:hidden"
				options={[
					{ value: 'list', label: 'הרשימה', href: '/shopping' },
					{ value: 'compare', label: 'איפה הכי כדאי', href: '/shopping?view=compare' },
				]}
			/>
			<div className="grid items-start gap-4 lg:grid-cols-[1fr_1fr] lg:gap-6">
				<div className={cx('min-w-0', view === 'compare' && 'max-lg:hidden')}>
					<ShoppingList
						items={items}
						shared={list.shared}
						offline={offline}
						onAddText={text => add(text, null)}
						onAddProduct={product => add(product.name, product)}
						onToggle={item => patch(item, { done: !item.done })}
						onSave={patch}
						onRemove={item => remove([item])}
						onClear={() => remove(items.filter(i => i.done))}
					/>
					{best && todo ? (
						<Link
							href="/shopping?view=compare"
							scroll={false}
							className="mt-4 flex min-h-14 items-center justify-between gap-3 rounded-[22px] bg-act-soft px-4 lg:hidden"
						>
							<span className="min-w-0">
								<span className="block truncate font-semibold">
									הכי כדאי: {best.chain}, {best.city}
								</span>
								<span className="block text-[13.5px] text-mute">לכל הסופרים באזור</span>
							</span>
							<Money value={best.total} exact className="font-bold" />
						</Link>
					) : null}
				</div>
				<div className={cx('min-w-0', view === 'list' && 'max-lg:hidden')}>
					<Compare
						data={data}
						loading={state === 'loading'}
						failed={state === 'failed'}
						here={here !== null}
						matching={matching}
						onRetry={() => setAgain(n => n + 1)}
						onPlace={() => setPlacing(true)}
						onMatch={match}
					/>
				</div>
			</div>
			<PlaceSheet open={placing} onClose={() => setPlacing(false)} here={here !== null} onHere={setHere} />
		</div>
	)
}
