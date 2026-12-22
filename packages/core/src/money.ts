/** Money is integer agorot everywhere. Negative leaves the account, positive enters it. */
export const toAgorot = (shekels: number): number => Math.round(shekels * 100)

/** Kept: making one takes far longer than using it, and a refresh may write thousands of amounts. */
const [WHOLE, CENTS] = [0, 2].map(
	digits => new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }),
) as [Intl.NumberFormat, Intl.NumberFormat]

/** 123456 -> "₪1,235"; with `exact`, "₪1,234.56". The sign goes before the symbol: "-₪50". */
export const formatIls = (agorot: number, exact = false): string => {
	const abs = Math.abs(agorot) / 100
	const text = (exact && agorot % 100 !== 0 ? CENTS : WHOLE).format(abs)
	return `${agorot < 0 && text !== '0' ? '-' : ''}₪${text}`
}

const SIGNS: Record<string, string> = {
	'₪': 'ILS',
	$: 'USD',
	'€': 'EUR',
	'£': 'GBP',
	'¥': 'JPY',
	'฿': 'THB',
	'₺': 'TRY',
	'₹': 'INR',
	US$: 'USD',
	C$: 'CAD',
	CA$: 'CAD',
	A$: 'AUD',
	AU$: 'AUD',
	HK$: 'HKD',
	NZ$: 'NZD',
	S$: 'SGD',
	'CN¥': 'CNY',
	'JP¥': 'JPY',
}
/** A currency nobody could name: money, but certainly not a shekel amount. */
export const UNKNOWN_CURRENCY = 'XXX'

/** The currency a written amount is in: "$12", "C$12", "12.50 CHF", "₪42.90". No mark at all means shekels. */
export const currencyOf = (text: string): string => {
	const mark = text.replace(/[\d\s.,'’+-]/g, '').toUpperCase()
	const sign = SIGNS[mark]
	if (sign) return sign
	// Letters beside a sign say which one it is: a dollar is not always American.
	const letters = mark.replace(/[₪$€£¥฿₺₹]/g, '')
	if (!letters || /^(NIS|ש["״']?ח|שקל(ים)?)$/.test(letters)) return mark && !letters ? UNKNOWN_CURRENCY : 'ILS'
	return /^[A-Z]{3}$/.test(letters) ? letters : UNKNOWN_CURRENCY
}

export const median = (values: readonly number[]): number => {
	if (values.length === 0) return 0
	const sorted = [...values].sort((a, b) => a - b)
	const mid = sorted.length >> 1
	return sorted.length % 2 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2
}

/** Where a value goes in a sorted list: before the first one that is not smaller. */
export const placeOf = (sorted: readonly number[], value: number): number => {
	let from = 0
	let to = sorted.length
	while (from < to) {
		const mid = (from + to) >> 1
		if ((sorted[mid] as number) < value) from = mid + 1
		else to = mid
	}
	return from
}

export const sumOf = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0)

/** Splits `total` by weights to whole agorot that add up exactly: leftovers go to the largest remainders. */
export const splitByWeights = (total: number, weights: readonly number[]): number[] => {
	const sum = sumOf(weights)
	if (weights.length === 0) return []
	const safe = sum > 0 ? weights : weights.map(() => 1)
	const all = sumOf(safe)
	const sign = total < 0 ? -1 : 1
	const abs = Math.abs(total)
	const raw = safe.map(w => (abs * w) / all)
	const out = raw.map(Math.floor)
	let left = abs - sumOf(out)
	const order = raw.map((value, i) => ({ i, rest: value - Math.floor(value) })).sort((a, b) => b.rest - a.rest)
	for (const { i } of order) {
		if (left <= 0) break
		out[i] = (out[i] as number) + 1
		left--
	}
	return out.map(value => (value === 0 ? 0 : value * sign))
}
