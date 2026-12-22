'use client'

import { ChevronDown, MapPin } from 'lucide-react'
import { useState } from 'react'
import { Button, Card, Chip, cx, Empty, Money, Notice, Segmented } from '@/components/ui'
import { ago, plural } from '@/lib/format'
import type { Comparison, Quote } from './types'

type Sort = 'withTrip' | 'comparable' | 'km'
const SHOWN = 6

const names = (list: readonly string[]) =>
	list.length > 1
		? `${list.slice(0, -1).join(', ')} ו${/^[א-ת]/.test(list.at(-1) ?? '') ? '' : '-'}${list.at(-1)}`
		: (list[0] ?? '')
const placeOf = (q: Quote) =>
	[/^unknown$/i.test(q.address) ? '' : q.address.replace(/([א-ת])(\d)/g, '$1 $2'), q.city].filter(Boolean).join(', ')
/** Some chains put their own name in the branch's name. */
const titleOf = (q: Quote) => (q.name.includes(q.chain) ? q.name : `${q.chain} ${q.name}`)

/** A branch known only by its city is measured to the city's center, which says little about a short distance. */
const Distance = ({ quote }: { quote: Quote }) =>
	!quote.exact && quote.km <= 2 ? (
		'המרחק המדויק לא ידוע'
	) : (
		<>
			{quote.exact ? '' : 'בערך '}
			<span className="num">{quote.km}</span> ק"מ
		</>
	)

const Badges = ({ quote, data }: { quote: Quote; data: Comparison }) => {
	const list = [
		quote.storeId === data.recommended && 'הכי כדאי',
		quote.storeId === data.cheapest && 'הכי זול',
		quote.storeId === data.nearest && 'הכי קרוב',
	].filter((x): x is string => !!x)
	return list.length ? (
		<span className="mt-1.5 flex flex-wrap gap-1.5">
			{list.map((text, i) => (
				<Chip key={text} on={i === 0 && text === 'הכי כדאי'} className="min-h-7! px-2.5! text-[13px]!">
					{text}
				</Chip>
			))}
		</span>
	) : null
}

const Sum = ({ name, value, strong }: { name: string; value: number; strong?: boolean }) => (
	<div className={cx('flex justify-between gap-3', strong && 'font-bold')}>
		<dt className={strong ? undefined : 'text-mute'}>{name}</dt>
		<dd>
			<Money value={value} exact />
		</dd>
	</div>
)

const Branch = ({ quote, data, lowest }: { quote: Quote; data: Comparison; lowest: ReadonlyMap<string, number> }) => {
	const [open, setOpen] = useState(false)
	const lines = data.lines.filter(l => l.priced)
	const id = `branch-${quote.storeId}`
	return (
		<li className="py-1">
			<button
				type="button"
				aria-expanded={open}
				aria-controls={id}
				onClick={() => setOpen(v => !v)}
				className="-mx-2 flex w-[calc(100%+1rem)] items-start gap-3 rounded-2xl px-2 py-2.5 text-start transition-colors hover:bg-bg"
			>
				<span className="min-w-0 flex-1">
					<span className="block font-semibold leading-snug">{titleOf(quote)}</span>
					<span className="block text-[13.5px] text-mute">
						{placeOf(quote)}
						{', '}
						<Distance quote={quote} />
					</span>
					{quote.missing.length ? (
						<span className="block text-[13.5px] text-warn">
							{quote.found} מתוך {lines.length} פריטים
						</span>
					) : null}
					<Badges quote={quote} data={data} />
				</span>
				<span className="shrink-0 text-end">
					<Money value={quote.total} exact className="block text-[17px] font-bold" />
					<ChevronDown
						size={20}
						aria-hidden="true"
						className={cx('ms-auto mt-1 text-act transition-transform', open && 'rotate-180')}
					/>
				</span>
			</button>
			{open ? (
				<div id={id} className="mb-3 rounded-[20px] bg-bg p-4 text-[15px]">
					<ul className="flex flex-col gap-2.5">
						{lines.map(line => {
							const price = quote.prices[line.id]
							return (
								<li key={line.id} className="flex items-start justify-between gap-3">
									<span className="min-w-0">
										<span className="block leading-snug">
											{line.name}
											{line.qty > 1 ? <span className="num text-mute"> ×{line.qty}</span> : null}
										</span>
										{price !== undefined && price === lowest.get(line.id) && data.quotes.length > 1 ? (
											<span className="block text-[13px] font-medium text-good">המחיר הנמוך באזור</span>
										) : null}
									</span>
									{price === undefined ? (
										<span className="shrink-0 text-[13.5px] text-warn">אין מחיר כאן</span>
									) : (
										<span className="shrink-0 text-end">
											<Money value={price * line.qty} exact className="font-semibold" />
											{line.qty > 1 ? (
												<span className="block text-[13px] text-mute">
													<Money value={price} exact /> ליחידה
												</span>
											) : null}
										</span>
									)}
								</li>
							)
						})}
					</ul>
					<dl className="mt-4 flex flex-col gap-1.5 border-t border-act-pale pt-3">
						<Sum name="הפריטים שנמצאו" value={quote.total} />
						{quote.missing.length ? (
							<Sum name="מה שחסר, לפי המחיר הרגיל באזור" value={quote.comparable - quote.total} />
						) : null}
						<Sum name="נסיעה הלוך ושוב, הערכה" value={quote.withTrip - quote.comparable} />
						<Sum name="בסך הכול" value={quote.withTrip} strong />
					</dl>
					<p className="mt-3 text-[13px] text-mute">
						המחירים מהקובץ של הסניף הזה{quote.updatedAt ? `, נטענו ${ago(quote.updatedAt)}` : ''}.
						{quote.exact ? '' : ` הכתובת המדויקת לא אותרה, אז הנסיעה חושבה לפי בערך ${quote.km} ק"מ.`}
					</p>
				</div>
			) : null}
		</li>
	)
}

export const Compare = ({
	data,
	loading,
	failed,
	here,
	matching,
	onRetry,
	onPlace,
	onMatch,
}: {
	data: Comparison | null
	loading: boolean
	failed: boolean
	here: boolean
	matching: boolean
	onRetry: () => void
	onPlace: () => void
	onMatch: () => void
}) => {
	const [sort, setSort] = useState<Sort>('withTrip')
	const [all, setAll] = useState(false)
	if (!data)
		return (
			<Card label="השוואת מחירים">
				{failed ? (
					<Empty art="warn" title="ההשוואה לא נטענה" action={<Button onClick={onRetry}>לנסות שוב</Button>}>
						המחירים לא הגיעו מהשרת.
					</Empty>
				) : (
					<div role="status" aria-label="משווים מחירים" className="flex animate-pulse flex-col gap-3">
						<div className="h-6 w-40 rounded-xl bg-track" />
						<div className="h-24 rounded-[20px] bg-track" />
						<div className="h-14 rounded-[20px] bg-track" />
						<div className="h-14 rounded-[20px] bg-track" />
					</div>
				)}
			</Card>
		)
	if (!data.home)
		return (
			<Card label="השוואת מחירים">
				<Empty
					art="home"
					title="איפה כדאי לקנות?"
					action={
						<Button variant="primary" onClick={onPlace}>
							<MapPin size={20} aria-hidden="true" />
							לבחור אזור
						</Button>
					}
				>
					כשיודעים מה האזור, אפשר להראות כמה עולה הרשימה בכל סופר קרוב, לפי קובצי המחירים שהרשתות חייבות לפרסם.
				</Empty>
			</Card>
		)

	const free = data.lines.filter(l => !l.barcode)
	const unpriced = data.lines.filter(l => l.barcode && !l.priced)
	const best = data.quotes.find(q => q.storeId === data.recommended)
	const cheapest = data.quotes.find(q => q.storeId === data.cheapest)
	const nearest = data.quotes.find(q => q.storeId === data.nearest)
	const lowest = new Map<string, number>()
	for (const q of data.quotes)
		for (const [id, price] of Object.entries(q.prices)) lowest.set(id, Math.min(price, lowest.get(id) ?? price))
	// The API's order (by the total with the trip) breaks ties.
	const quotes = [...data.quotes].filter(q => q.found > 0).sort((a, b) => a[sort] - b[sort])
	const shown = all ? quotes : quotes.slice(0, SHOWN)
	const saves = best && nearest && best !== nearest ? nearest.comparable - best.comparable : 0
	const extra = best && cheapest && best !== cheapest ? best.comparable - cheapest.comparable : 0

	return (
		<div className={cx('flex flex-col gap-4 transition-opacity', loading && 'opacity-60')} aria-busy={loading}>
			<Card label="הכי כדאי" className="lg:p-6">
				<button
					type="button"
					onClick={onPlace}
					aria-label={`משווים ליד ${data.home.label}. לשנות אזור`}
					className="-mx-2 -mt-1 mb-2 flex min-h-11 max-w-[calc(100%+1rem)] items-center gap-1.5 rounded-2xl px-2 text-[15px] hover:bg-bg"
				>
					<MapPin size={18} aria-hidden="true" className="shrink-0 text-act" />
					<span className="truncate">{here ? 'ליד המיקום שלי עכשיו' : `ליד ${data.home.label}`}</span>
					<span className="shrink-0 font-semibold text-act">לשנות</span>
				</button>
				{data.items === 0 ? (
					<p className="text-mute">אין ברשימה פריטים שמחכים לקנייה. אחרי הוספה יופיע כאן איפה הכי כדאי לקנות אותם.</p>
				) : best ? (
					<>
						<p className="text-mute">הכי כדאי, כולל הנסיעה</p>
						<p className="text-[23px] font-bold leading-tight">{titleOf(best)}</p>
						<p className="text-[54px] font-extrabold leading-tight tracking-tight text-act">
							<Money value={best.total} exact />
						</p>
						<p className="text-[15px]">
							{best.missing.length
								? `${best.found} מתוך ${data.priced} הפריטים שיש להם מחיר`
								: best.found === 1
									? 'הפריט שיש לו מחיר נמצא'
									: `כל ${best.found} הפריטים שיש להם מחיר נמצאו`}
							, <Distance quote={best} />
						</p>
						{saves > 0 ? (
							<p className="mt-1 text-[15px] text-good">
								הסל זול ב-
								<Money value={saves} exact /> מאשר בסופר הכי קרוב.
							</p>
						) : null}
						{extra > 0 && cheapest ? (
							<p className="mt-1 text-[15px] text-mute">
								ב{titleOf(cheapest)} הסל זול יותר ב-
								<Money value={extra} exact />, אבל הנסיעה לשם עולה יותר מזה.
							</p>
						) : null}
					</>
				) : data.quotes.length === 0 ? (
					<p className="text-mute">
						{data.pendingStores
							? 'יש סופרים באזור, אבל המחירים שלהם עוד לא נטענו.'
							: 'לא נמצאו סניפים עם מחירים במרחק של עד 15 ק"מ.'}
					</p>
				) : data.priced === 0 ? (
					<p className="text-mute">לאף פריט ברשימה אין עדיין מחיר. כדי להשוות צריך לבחור לכל פריט מוצר.</p>
				) : (
					<p className="text-mute">באף סניף לא נמצא רוב הרשימה, אז אין המלצה אחת. למטה רואים מה יש בכל סניף.</p>
				)}
			</Card>

			{free.length ? (
				<Notice
					tone="info"
					title={plural(free.length, 'פריט אחד לא נכנס לחישוב', 'פריטים לא נכנסו לחישוב')}
					action={
						<Button size="sm" variant="primary" busy={matching} onClick={onMatch} className="min-h-11 shrink-0">
							להתאים
						</Button>
					}
				>
					<p>{names(free.map(f => f.name))}: בלי מוצר אין מחיר. אפשר להתאים לכל אחד את המוצר הנפוץ, ואז לבדוק ולתקן.</p>
				</Notice>
			) : null}
			{unpriced.length && data.quotes.length ? (
				<Notice tone="warn">
					<p>לא נמצא מחיר באזור ל{names(unpriced.map(u => u.name))}, אז זה לא נכלל בסכומים.</p>
				</Notice>
			) : null}

			{quotes.length ? (
				<Card label="כל הסניפים">
					<h2 className="mb-3 text-lg font-bold">כל הסניפים</h2>
					<Segmented
						label="סידור"
						value={sort}
						onChange={setSort}
						options={[
							{ value: 'withTrip', label: 'הכי כדאי' },
							{ value: 'comparable', label: 'מחיר' },
							{ value: 'km', label: 'מרחק' },
						]}
					/>
					<ul className="mt-2 divide-y divide-line">
						{shown.map(q => (
							<Branch key={q.storeId} quote={q} data={data} lowest={lowest} />
						))}
					</ul>
					{quotes.length > SHOWN ? (
						<Button variant="quiet" wide onClick={() => setAll(v => !v)}>
							{all ? 'להציג פחות' : `עוד ${plural(quotes.length - SHOWN, 'סניף אחד', 'סניפים')}`}
						</Button>
					) : null}
				</Card>
			) : null}

			<div className="flex flex-col gap-2 px-1 text-sm text-mute">
				{data.updatedAt ? (
					<p>
						מחירים מהקבצים הרשמיים של כל סניף, נטענו {ago(data.updatedAt)} או אחרי כן. בלי מבצעים ומחירי מועדון. המרחק
						בקו אוויר{!here && !/\d/.test(data.home.label) ? ' ממרכז העיר, וכתובת מלאה תדייק אותו' : ''}.
					</p>
				) : null}
				{data.pendingStores ? (
					<p>
						{here
							? `ל-${plural(data.pendingStores, 'סניף קרוב אחד', 'סניפים קרובים')} אין כאן מחירים: הם נטענים רק ליד אזור ששמור. שמירת עיר או כתובת תטען אותם.`
							: `${plural(data.pendingStores, 'סניף קרוב אחד עוד בלי מחירים', 'סניפים קרובים עוד בלי מחירים')}. הטעינה רצה ברקע ויכולה לקחת כמה דקות.`}
					</p>
				) : null}
				{data.missingLists.length ? (
					<p>
						{names(data.missingLists)} לא בהשוואה:{' '}
						{data.missingLists.length > 1 ? 'הרשתות האלה לא פרסמו' : 'הרשת הזאת לא פרסמה'} רשימת סניפים שאפשר לקרוא.
					</p>
				) : null}
			</div>
		</div>
	)
}
