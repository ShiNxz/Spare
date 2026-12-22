/** The filters of the transactions list, kept in the page's address so a list can be opened again or linked to. */
import {
	addMonths,
	CATEGORIES,
	type Category,
	cycleOf,
	type Day,
	dayIn,
	INCOME_KINDS,
	type IncomeKind,
	isDay,
	SPEND_CATEGORIES,
} from 'core'

export const SHOWS = {
	all: 'הכול',
	expense: 'הוצאות',
	income: 'הכנסות',
	shared: 'משותפות',
	installments: 'תשלומים',
	pending: 'עוד לא סופיות',
	moves: 'לא נספרות',
} as const
export type Show = keyof typeof SHOWS

export type Spend = (typeof SPEND_CATEGORIES)[number]

export interface Filter {
	q: string
	/** The budget month that starts in this calendar month, 'YYYY-MM'. */
	month: string
	/** Any other range of days: links from other screens use it. */
	from: Day | ''
	to: Day | ''
	category: Spend | ''
	account: string
	show: Show
	incomeKind: IncomeKind | ''
	/** A business, by its key. */
	merchant: string
	/** Whole shekels. */
	min: number | null
	max: number | null
}
export const NO_FILTER: Filter = {
	q: '',
	month: '',
	from: '',
	to: '',
	category: '',
	account: '',
	show: 'all',
	incomeKind: '',
	merchant: '',
	min: null,
	max: null,
}

const shekels = (value: string | undefined) => {
	const number = Math.round(Number(value))
	return value && Number.isFinite(number) && number > 0 && number <= 10_000_000 ? number : null
}

/** Reads the address. What is not a known value is left out, so an old link still opens a list. */
export const readFilter = (get: (name: string) => string | undefined): Filter => {
	const category = get('category')
	const show = get('show')
	const incomeKind = get('incomeKind')
	const month = get('month')
	const account = get('account')
	const day = (name: string) => {
		const value = get(name)
		return value && isDay(value) ? value : ''
	}
	return {
		q: (get('q') ?? '').slice(0, 80),
		month: month && /^20\d\d-(0[1-9]|1[0-2])$/.test(month) ? month : '',
		from: day('from'),
		to: day('to'),
		category: SPEND_CATEGORIES.find(key => key === category) ?? '',
		account: account && /^[a-z]{2,4}_[1-9A-HJ-NP-Za-km-z]{22}$/.test(account) ? account : '',
		show: show && show in SHOWS ? (show as Show) : category === 'income' ? 'income' : 'all',
		incomeKind: incomeKind && incomeKind in INCOME_KINDS ? (incomeKind as IncomeKind) : '',
		merchant: (get('merchant') ?? '').slice(0, 200),
		min: shekels(get('min')),
		max: shekels(get('max')),
	}
}

export const filterUrl = (filter: Partial<Filter>): string => {
	const params = new URLSearchParams()
	for (const [key, value] of Object.entries(filter))
		if (value !== '' && value !== null && value !== undefined && value !== 'all') params.set(key, String(value))
	const text = params.toString()
	return text ? `/transactions?${text}` : '/transactions'
}

/** How many filters are on, the free search and the kind tabs aside (they are always in sight). */
export const filterCount = (filter: Filter): number =>
	[
		filter.month || filter.from || filter.to,
		filter.category,
		filter.account,
		filter.merchant,
		filter.incomeKind,
		filter.min || filter.max,
		!['all', 'expense', 'income'].includes(filter.show),
	].filter(Boolean).length

export const isFiltered = (filter: Filter): boolean =>
	filterCount(filter) > 0 || filter.q !== '' || filter.show !== 'all'

export const cycleOfMonth = (month: string, startDay: number) =>
	cycleOf(dayIn(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, startDay), startDay)

/** A range that is exactly one budget month is shown, and changed, as that month. */
export const asMonth = (filter: Filter, startDay: number): Filter => {
	if (filter.month) return { ...filter, from: '', to: '' }
	if (!filter.from || !filter.to) return filter
	const month = filter.from.slice(0, 7)
	const cycle = cycleOfMonth(month, startDay)
	return cycle.start === filter.from && cycle.end === filter.to ? { ...filter, month, from: '', to: '' } : filter
}

/** The last `count` budget months, newest first, as 'YYYY-MM'. */
export const lastMonths = (cycleStart: Day, count: number): string[] =>
	Array.from({ length: count }, (_, i) => addMonths(`${cycleStart.slice(0, 7)}-01`, -i).slice(0, 7))

export const toQuery = (filter: Filter, startDay: number, offset = 0) => {
	const cycle = filter.month ? cycleOfMonth(filter.month, startDay) : null
	return {
		...(filter.q.trim() ? { q: filter.q.trim() } : {}),
		...(cycle
			? { from: cycle.start, to: cycle.end }
			: { ...(filter.from ? { from: filter.from } : {}), ...(filter.to ? { to: filter.to } : {}) }),
		...(filter.category ? { category: filter.category } : {}),
		...(filter.account ? { account: filter.account } : {}),
		...(filter.merchant ? { merchant: filter.merchant } : {}),
		...(filter.show === 'all' ? {} : { show: filter.show }),
		...(filter.incomeKind ? { incomeKind: filter.incomeKind } : {}),
		...(filter.min ? { min: filter.min * 100 } : {}),
		...(filter.max ? { max: filter.max * 100 + 99 } : {}),
		...(offset ? { offset } : {}),
	}
}

/** One colour per category for bars, from the drawings. Always shown beside the category's name. */
export const CATEGORY_COLOR: Record<Category, string> = {
	groceries: '#37B679',
	eating: '#F2A03D',
	transport: '#3E8BFF',
	home: '#E5533D',
	bills: '#F5C518',
	communication: '#35A7C9',
	insurance: '#8B6BE8',
	health: '#EF4B5F',
	kids: '#B9783F',
	shopping: '#FF7BA5',
	leisure: '#FF8A5C',
	subscriptions: '#C8432F',
	travel: '#6FB1FF',
	fees: '#6C63B5',
	loans: '#D9A514',
	taxes: '#4FA383',
	donations: '#D85A9C',
	cash: '#9BB34A',
	other: '#A79BBE',
	income: '#2FB673',
}
export const categoryName = (category: Category) => CATEGORIES[category]
