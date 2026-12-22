'use client'

import { type Category, today } from 'core'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useOptimistic, useRef, useState, useTransition } from 'react'
import { AddTransaction } from '@/components/add-transaction'
import { useMe } from '@/components/me'
import {
	Button,
	Card,
	CardHead,
	Chip,
	cx,
	Empty,
	Input,
	Money,
	Notice,
	Segmented,
	Sheet,
	StackBar,
} from '@/components/ui'
import { clientApi } from '@/lib/client'
import { dayMonth, longDay, monthYear, plural, relativeDay } from '@/lib/format'
import {
	CATEGORY_COLOR,
	categoryName,
	type Filter,
	filterCount,
	filterUrl,
	isFiltered,
	NO_FILTER,
	SHOWS,
	type Spend,
	toQuery,
} from './filter'
import { type AccountOption, accountLabel, FilterFields } from './filters'
import { ColorDot, Tag, type TxLine, TxRow } from './parts'

export interface Page {
	more: boolean
	rows: TxLine[]
	days: Record<string, { out: number; in: number }>
}
export interface Sums {
	count: number
	out: number
	in: number
	skipped: number
	/** Foreign notes whose shekels are not known yet. */
	unpriced: number
	categories: { category: Category; amount: number }[]
}

const counted = (n: number) => plural(n, 'תנועה אחת', 'תנועות')

/** Pages already loaded, so coming back from a transaction lands on the same spot. Memory only. */
let kept: { key: string; pages: Page[]; top: number } | null = null
/** When Back was last used. The browser puts the page back in place before this list is drawn, so it is done here. */
let wentBack = Number.NEGATIVE_INFINITY
if (typeof window !== 'undefined')
	window.addEventListener('popstate', () => {
		wentBack = performance.now()
	})

const Days = ({ first, filter, startDay }: { first: Page; filter: Filter; startDay: number }) => {
	const { me } = useMe()
	const key = `${me.id} ${filterUrl(filter)}`
	const [pages, setPages] = useState<Page[]>(() => (kept?.key === key ? kept.pages : []))
	const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle')
	const end = useRef<HTMLDivElement>(null)
	const run = useRef(0)
	const seen = useRef<Page | null>(null)

	const read = useCallback(
		async (offset: number): Promise<Page | null> => {
			try {
				const res = await clientApi().transactions.get({ query: toQuery(filter, startDay, offset) })
				return res.error ? null : (res.data as Page)
			} catch {
				return null
			}
		},
		[filter, startDay],
	)
	useEffect(() => {
		kept = { key, pages, top: kept?.key === key ? kept.top : 0 }
	}, [key, pages])
	useEffect(() => {
		if (!kept?.top || performance.now() - wentBack > 4000) return
		const { top } = kept
		const frame = requestAnimationFrame(() => window.scrollTo({ top, behavior: 'instant' }))
		return () => cancelAnimationFrame(frame)
	}, [])

	// The first page came fresh from the server (a change was saved, or the person came back): the rest is read again.
	useEffect(() => {
		if (seen.current === first) return
		seen.current = first
		if (!pages.length) return
		const mine = ++run.current
		setState('idle')
		void Promise.all(pages.map((_, i) => read((i + 1) * first.rows.length))).then(fresh => {
			if (mine === run.current && fresh.every(page => page !== null)) setPages(fresh)
		})
	}, [first, pages, read])

	const all = [first, ...pages]
	const more = all.at(-1)?.more ?? false
	const offset = all.reduce((n, page) => n + page.rows.length, 0)
	const load = useCallback(async () => {
		const mine = ++run.current
		setState('loading')
		const page = await read(offset)
		if (mine !== run.current) return
		if (page) setPages(now => [...now, page])
		setState(page ? 'idle' : 'failed')
	}, [read, offset])
	useEffect(() => {
		const node = end.current
		if (!node || !more || state !== 'idle') return
		const watch = new IntersectionObserver(([entry]) => entry?.isIntersecting && void load(), { rootMargin: '600px' })
		watch.observe(node)
		return () => watch.disconnect()
	}, [more, state, load])

	const totals: Page['days'] = Object.assign({}, ...all.map(page => page.days))
	const groups = new Map<string, Map<string, TxLine>>()
	for (const page of all)
		for (const tx of page.rows) {
			const group = groups.get(tx.countsOn) ?? new Map<string, TxLine>()
			group.set(tx.id, tx)
			groups.set(tx.countsOn, group)
		}
	const now = today()
	return (
		<>
			{[...groups].map(([day, rows]) => {
				const near = relativeDay(day, now)
				const total = totals[day]
				return (
					<Card key={day} className="!px-4 !pt-3.5 !pb-1.5 sm:!px-5">
						<div className="flex items-baseline justify-between gap-3">
							<h2 className="flex items-center gap-2 text-base font-bold">
								{['היום', 'אתמול', 'מחר'].includes(near)
									? near
									: day.slice(0, 4) === now.slice(0, 4)
										? longDay(day)
										: near}
								{day > now ? <Tag>עוד לא ירד</Tag> : null}
							</h2>
							{total ? (
								<span className="flex gap-3 text-[15px] text-mute">
									{total.in ? <Money value={total.in} sign className="text-good" /> : null}
									{total.out > 0 ? (
										<Money value={total.out} />
									) : total.out < 0 ? (
										<Money value={-total.out} sign className="text-good" />
									) : null}
								</span>
							) : null}
						</div>
						<ul className="divide-y divide-line">
							{[...rows.values()].map(tx => (
								<li
									key={tx.id}
									onClickCapture={() => {
										if (kept) kept.top = window.scrollY
									}}
								>
									<TxRow tx={tx} />
								</li>
							))}
						</ul>
					</Card>
				)
			})}
			{more ? (
				<div ref={end} className="flex flex-col items-center gap-2 py-2">
					{state === 'failed' ? <p className="text-mute">לא הצלחנו לטעון עוד תנועות</p> : null}
					<Button onClick={load} busy={state === 'loading'}>
						{state === 'failed' ? 'לנסות שוב' : 'עוד תנועות'}
					</Button>
				</div>
			) : offset > 20 ? (
				<p className="py-2 text-center text-sm text-mute">אלה כל התנועות</p>
			) : null}
		</>
	)
}

const Summary = ({
	title,
	sums,
	show,
	onCategory,
	compact,
}: {
	title: string
	sums: Sums
	show: Filter['show']
	onCategory: (category: Spend) => void
	/** On a phone the list matters more: the categories open on a tap. */
	compact?: boolean
}) => {
	const [open, setOpen] = useState(false)
	const incomeOnly = sums.in > 0 && sums.out === 0
	const total = sums.categories.reduce((n, c) => n + c.amount, 0)
	const short = compact ? 0 : 4
	const rows = open ? sums.categories : sums.categories.slice(0, short)
	if (show === 'moves')
		return (
			<Card>
				<CardHead title={title} />
				<p className="font-semibold">{counted(sums.count)}</p>
			</Card>
		)
	return (
		<Card label="סיכום">
			<div className="flex items-baseline justify-between gap-3">
				<h2 className="min-w-0 truncate text-lg font-bold">{title}</h2>
				{sums.count ? <span className="shrink-0 text-[15px] text-mute">{counted(sums.count)}</span> : null}
			</div>
			<div className="mt-1 flex flex-wrap items-end gap-x-6 gap-y-1">
				{incomeOnly ? null : (
					<p>
						<Money value={sums.out} className="text-[32px] leading-tight font-bold" />
						<span className="ms-1.5 text-mute">יצאו</span>
					</p>
				)}
				{sums.in > 0 ? (
					<p>
						<Money
							value={sums.in}
							sign
							className={cx('font-bold text-good', incomeOnly ? 'text-[32px] leading-tight' : 'text-xl')}
						/>
						<span className="ms-1.5 text-mute">נכנסו</span>
					</p>
				) : null}
			</div>
			{sums.categories.length > 1 ? (
				<div className="mt-3">
					<StackBar
						height={22}
						label={`לאן הלך הכסף, מהגדול לקטן: ${sums.categories
							.slice(0, 5)
							.map(c => `${categoryName(c.category)} ${Math.round((c.amount / total) * 100)} אחוז`)
							.join(', ')}`}
						parts={sums.categories.map(c => ({ value: c.amount, color: CATEGORY_COLOR[c.category] }))}
					/>
					<ul className="mt-2">
						{rows.map(c => (
							<li key={c.category}>
								<button
									type="button"
									onClick={() => c.category !== 'income' && onCategory(c.category)}
									className="-mx-2 flex min-h-11 w-[calc(100%+1rem)] items-center gap-2.5 rounded-xl px-2 text-start text-[15px] hover:bg-bg"
								>
									<ColorDot category={c.category} />
									<span className="flex-1">{categoryName(c.category)}</span>
									<span className="num text-[13.5px] text-mute">{Math.round((c.amount / total) * 100)}%</span>
									<Money value={c.amount} className="min-w-16 text-end font-semibold" />
								</button>
							</li>
						))}
					</ul>
					{sums.categories.length > short ? (
						<button
							type="button"
							aria-expanded={open}
							onClick={() => setOpen(v => !v)}
							className="min-h-11 text-[15px] font-semibold text-act hover:underline"
						>
							{open
								? 'להציג פחות'
								: compact
									? 'לאן זה הלך'
									: `עוד ${plural(sums.categories.length - 4, 'קטגוריה אחת', 'קטגוריות')}`}
						</button>
					) : null}
				</div>
			) : null}
		</Card>
	)
}

export const TransactionsView = ({
	filter: applied,
	first,
	sums,
	month,
	accounts,
	months,
	startDay,
	merchantName,
	adding,
}: {
	filter: Filter
	first: Page
	/** Of the list as filtered. */
	sums: Sums
	/** Of the current month, shown while nothing is filtered. */
	month: { title: string; sums: Sums }
	accounts: AccountOption[]
	months: string[]
	startDay: number
	merchantName: string | null
	adding: boolean
}) => {
	const router = useRouter()
	const [pending, start] = useTransition()
	const [filter, setFilter] = useOptimistic(applied)
	const latest = useRef(applied)
	useEffect(() => {
		latest.current = applied
	}, [applied])
	const [sheet, setSheet] = useState(false)
	const [text, setText] = useState(applied.q)
	useEffect(() => setText(applied.q), [applied.q])

	const change = useCallback(
		(part: Partial<Filter>) => {
			const next = { ...latest.current, ...part }
			latest.current = next
			start(() => {
				setFilter(next)
				router.replace(filterUrl(next), { scroll: false })
			})
		},
		[router, setFilter],
	)
	useEffect(() => {
		if (text.trim() === latest.current.q) return
		const timer = setTimeout(() => change({ q: text.trim() }), 350)
		return () => clearTimeout(timer)
	}, [text, change])
	const clear = () => {
		setText('')
		change(NO_FILTER)
	}

	const count = filterCount(filter)
	const filtered = isFiltered(applied)
	const account = accounts.find(a => a.id === filter.account)
	const active: { label: string; off: Partial<Filter> }[] = [
		...(filter.month ? [{ label: monthYear(`${filter.month}-01`), off: { month: '' } }] : []),
		...(filter.from || filter.to
			? [
					{
						label: [filter.from ? `מ-${dayMonth(filter.from)}` : '', filter.to ? `עד ${dayMonth(filter.to)}` : '']
							.filter(Boolean)
							.join(' '),
						off: { from: '' as const, to: '' as const },
					},
				]
			: []),
		...(filter.category ? [{ label: categoryName(filter.category), off: { category: '' as const } }] : []),
		...(filter.merchant ? [{ label: merchantName ?? 'עסק אחד', off: { merchant: '' } }] : []),
		...(account ? [{ label: accountLabel(account), off: { account: '' } }] : []),
		...(filter.min || filter.max
			? [
					{
						label: [
							filter.min ? `מ-${filter.min.toLocaleString('en-US')}` : '',
							filter.max ? `עד ${filter.max.toLocaleString('en-US')}` : '',
							'ש"ח',
						]
							.filter(Boolean)
							.join(' '),
						off: { min: null, max: null },
					},
				]
			: []),
	]
	const { me } = useMe()
	const quick = (['shared', 'installments', 'pending', 'moves'] as const).filter(
		show => show !== 'shared' || filter.show === 'shared' || me.household,
	)
	const title =
		active.length === 1 && active[0] && !applied.q
			? active[0].label
			: !active.length && applied.q
				? `חיפוש: ${applied.q}`
				: !active.length
					? SHOWS[applied.show]
					: 'סיכום הסינון'
	const fields = <FilterFields filter={filter} months={months} accounts={accounts} onChange={change} />
	return (
		<div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6">
			<div className="flex min-w-0 flex-col gap-3.5">
				<search className="flex gap-2">
					<div className="relative flex-1">
						<Search size={20} aria-hidden="true" className="absolute top-[17px] right-4 text-mute" />
						<Input
							type="search"
							aria-label="חיפוש בתנועות"
							placeholder="בית עסק, סכום או קטגוריה"
							enterKeyHint="search"
							autoComplete="off"
							maxLength={80}
							value={text}
							onChange={event => setText(event.target.value)}
							className="border-white ps-12 pe-12 shadow-card [&::-webkit-search-cancel-button]:hidden"
						/>
						{text ? (
							<button
								type="button"
								aria-label="לנקות את החיפוש"
								onClick={() => {
									setText('')
									change({ q: '' })
								}}
								className="absolute inset-y-0 left-0 flex w-12 items-center justify-center text-mute"
							>
								<X size={19} />
							</button>
						) : null}
					</div>
					<button
						type="button"
						aria-label={count ? `סינון, ${plural(count, 'אחד פעיל', 'פעילים')}` : 'סינון'}
						aria-haspopup="dialog"
						onClick={() => setSheet(true)}
						className={cx(
							'relative flex size-[54px] shrink-0 items-center justify-center rounded-[18px] shadow-card lg:hidden',
							count ? 'bg-act text-white' : 'bg-white text-act',
						)}
					>
						<SlidersHorizontal size={22} />
						{count ? (
							<span className="num absolute -top-1 -left-1 flex size-5 items-center justify-center rounded-full bg-ink text-xs font-bold text-white">
								{count}
							</span>
						) : null}
					</button>
				</search>
				<Segmented
					label="אילו תנועות להציג"
					value={
						['all', 'expense', 'income'].includes(filter.show)
							? (filter.show as 'all' | 'expense' | 'income')
							: ('' as 'all')
					}
					options={[
						{ value: 'all', label: SHOWS.all },
						{ value: 'expense', label: SHOWS.expense },
						{ value: 'income', label: SHOWS.income },
					]}
					onChange={show =>
						change({
							show,
							...(show === 'income' ? { category: '' as const } : {}),
							...(show === 'income' ? {} : { incomeKind: '' as const }),
						})
					}
				/>
				<div className="-mx-[18px] flex gap-2 overflow-x-auto px-[18px] py-0.5 [scrollbar-width:none] lg:mx-0 lg:flex-wrap lg:px-0">
					{active.map(item => (
						<button
							key={item.label}
							type="button"
							aria-label={`להסיר את הסינון: ${item.label}`}
							onClick={() => change(item.off)}
							className="inline-flex min-h-11 max-w-64 shrink-0 items-center gap-1.5 rounded-full bg-act px-3.5 text-[15px] font-medium text-white"
						>
							<bdi className="truncate">{item.label}</bdi>
							<X size={16} aria-hidden="true" className="shrink-0" />
						</button>
					))}
					{filter.month ? null : (
						<Chip onClick={() => change({ month: months[0] ?? '', from: '', to: '' })} className="shrink-0">
							החודש
						</Chip>
					)}
					{quick.map(show => (
						<Chip
							key={show}
							on={filter.show === show}
							onClick={() =>
								change({
									show: filter.show === show ? 'all' : show,
									incomeKind: '',
									...(show === 'moves' ? { category: '' as const } : {}),
								})
							}
							className="shrink-0"
						>
							{SHOWS[show]}
						</Chip>
					))}
				</div>

				<div
					aria-busy={pending}
					className={cx('flex flex-col gap-3.5 transition-opacity duration-150', pending && 'opacity-50')}
				>
					<p role="status" className="sr-only">
						{pending ? 'טוען' : filtered ? `נמצאו ${counted(sums.count)}` : ''}
					</p>
					{filtered && sums.count ? (
						<div className="lg:hidden">
							<Summary
								compact
								title={title}
								sums={sums}
								show={applied.show}
								onCategory={category => change({ category })}
							/>
						</div>
					) : null}
					{sums.skipped && filtered ? (
						<Notice art="swap" title="יש כאן תנועות שלא נספרות">
							חיוב של כרטיס כבר מופיע קנייה אחרי קנייה, והעברה בין החשבונות שלך היא לא הוצאה. בלי זה הכסף היה נספר
							פעמיים.
						</Notice>
					) : null}
					{sums.unpriced ? (
						<Notice art="tel" title="יש כאן תשלום במטבע זר שעוד לא נספר">
							הסכום בשקלים ייוודע כשהחיוב יגיע מהכרטיס. עד אז הוא לא נכלל בסיכומים, בתקציב ובתחזית.
						</Notice>
					) : null}
					{first.rows.length ? (
						<Days key={filterUrl(applied)} first={first} filter={applied} startDay={startDay} />
					) : filtered ? (
						<Card>
							<Empty
								art="box"
								title="לא נמצאו תנועות"
								action={
									<Button variant="primary" onClick={clear}>
										לנקות את הסינון
									</Button>
								}
							>
								אפשר לחפש חלק מהשם, סכום מדויק, או להוריד חלק מהסינון.
							</Empty>
						</Card>
					) : (
						<Card>
							<Empty
								art="card"
								title="עוד אין תנועות"
								action={
									<Button variant="primary" onClick={() => router.push('/settings')}>
										לחבר בנק או כרטיס
									</Button>
								}
							>
								אחרי חיבור של בנק או כרטיס הכול יופיע כאן לבד. הוצאה במזומן אפשר להוסיף בכפתור הפלוס.
							</Empty>
						</Card>
					)}
				</div>
			</div>

			<div className="sticky top-0 -mx-5 hidden max-h-dvh flex-col gap-4 overflow-y-auto px-5 pt-0.5 pb-8 [scrollbar-width:none] lg:flex">
				<div className={cx('transition-opacity duration-150', pending && 'opacity-50')}>
					{filtered ? (
						<Summary title={title} sums={sums} show={applied.show} onCategory={category => change({ category })} />
					) : (
						<Summary
							title={month.title}
							sums={month.sums}
							show="all"
							onCategory={category => change({ category, month: months[0] ?? '' })}
						/>
					)}
				</div>
				<Card>
					<CardHead title="סינון">
						{isFiltered(filter) ? (
							<button
								type="button"
								onClick={clear}
								className="-my-2 py-2 text-[15px] font-semibold text-act hover:underline"
							>
								לנקות
							</button>
						) : null}
					</CardHead>
					{fields}
				</Card>
			</div>

			<Sheet open={sheet} onClose={() => setSheet(false)} title="סינון">
				{fields}
				<div className="sticky bottom-0 mt-5 flex gap-3 bg-white py-2">
					<Button variant="primary" className="flex-1" busy={pending} onClick={() => setSheet(false)}>
						{sums.count ? `להציג ${counted(sums.count)}` : 'אין תנועות כאלה'}
					</Button>
					{isFiltered(filter) ? <Button onClick={clear}>לנקות</Button> : null}
				</div>
			</Sheet>
			<AddTransaction open={adding} onClose={() => router.replace(filterUrl(applied), { scroll: false })} />
		</div>
	)
}
