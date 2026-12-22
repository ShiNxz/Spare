import { type Cadence, type Category, type Day, today } from 'core'
import { CATEGORY_ART } from '@/components/art'

/** The kit's `cx` lives in a client file, and a server component cannot call into one. */
export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ')

/** A hyphen right after a Hebrew letter joins a word to the sum ("ל-₪50"): it is not a minus. */
const AMOUNT = /((?:(?<![\u0590-\u05ff])-)?₪\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?₪)/

/** A sentence from the server with its sums in the same clothes as <Money>, so they blur with the rest. */
export const Say = ({ text, className }: { text: string; className?: string }) => (
	<span className={className}>
		{text.split(AMOUNT).map((part, i) =>
			i % 2 ? (
				<span key={i} className="num amount">
					{part}
				</span>
			) : (
				part
			),
		)}
	</span>
)

/** "ב-24" within this month, "ב-24.1" outside it: for narrow places. */
export const shortDay = (day: Day, now = today()) =>
	day.slice(0, 7) === now.slice(0, 7) ? `${Number(day.slice(8))}` : `${Number(day.slice(8))}.${Number(day.slice(5, 7))}`

/** The charges one regular payment makes in a year. */
export const TIMES_A_YEAR: Record<Cadence, number> = {
	weekly: 52,
	monthly: 12,
	bimonthly: 6,
	quarterly: 4,
	yearly: 1,
	installments: 12,
}
export const artOf = (category: string) => CATEGORY_ART[category as Category] ?? 'box'

/** A small square of colour next to its name, as in every legend here. */
export const Swatch = ({ color, className }: { color: string; className?: string }) => (
	<span
		aria-hidden="true"
		className={cx('inline-block size-[11px] shrink-0 rounded-[4px]', className)}
		style={{ background: color }}
	/>
)

export const daysLeft = (n: number) => (n <= 0 ? 'לא נשארו ימים' : n === 1 ? 'נשאר יום אחד' : `נשארו ${n} ימים`)
