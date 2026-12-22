import { type AlertKind, israelDay } from 'core'
import { ChevronLeft } from 'lucide-react'
import Link from 'next/link'
import { type ArtName, Disc } from '@/components/art'
import { cx, artOf, Say } from './text'
import type { Alert } from './types'

type Tone = 'info' | 'good' | 'warn' | 'bad'
const LOOK: Record<AlertKind, { art: ArtName; tone: Tone; asks?: true }> = {
	duplicate: { art: 'card', tone: 'bad', asks: true },
	unknown_merchant: { art: 'card', tone: 'warn', asks: true },
	unusual_amount: { art: 'coins', tone: 'warn', asks: true },
	price_up: { art: 'tv', tone: 'warn', asks: true },
	revived: { art: 'swap', tone: 'bad', asks: true },
	new_recurring: { art: 'swap', tone: 'info', asks: true },
	missing_recurring: { art: 'doc', tone: 'info' },
	overdraft: { art: 'warn', tone: 'bad' },
	budget_pace: { art: 'cart', tone: 'warn' },
	bank_fees: { art: 'bank', tone: 'info' },
	refund_missing: { art: 'box', tone: 'warn', asks: true },
	income_missing: { art: 'case', tone: 'warn', asks: true },
	yearly_soon: { art: 'umb', tone: 'info' },
	connection: { art: 'bank', tone: 'bad', asks: true },
	weekly: { art: 'coins', tone: 'info' },
	month_summary: { art: 'doc', tone: 'good' },
	ai: { art: 'spark', tone: 'info' },
	comment: { art: 'heart', tone: 'info' },
	household: { art: 'home', tone: 'warn' },
}
const TINT: Record<Tone, string> = {
	info: 'bg-act-soft hover:bg-track',
	good: 'bg-good-soft hover:brightness-[.98]',
	warn: 'bg-warn-soft hover:brightness-[.98]',
	bad: 'bg-bad-soft hover:brightness-[.98]',
}

/** An alert that waits for the person to say something, until they do. */
export const asks = (alert: Alert): boolean => LOOK[alert.kind].asks === true
export const needsAction = (alert: Alert): boolean =>
	asks(alert) &&
	!alert.handled &&
	(alert.kind !== 'new_recurring' ||
		!alert.recurring ||
		(!alert.recurring.decided && ['suggested', 'confirmed'].includes(alert.recurring.status)))
/** New to the person, or still waiting for them. */
export const isOpen = (alert: Alert): boolean => (asks(alert) ? needsAction(alert) : !alert.read && !alert.handled)
export const isSummary = (alert: Alert) => alert.kind === 'weekly' || alert.kind === 'month_summary'
export const alertDay = (alert: Alert) => israelDay(new Date(alert.at))
export const alertArt = (alert: Alert): ArtName => {
	const category = alert.category ?? alert.recurring?.category
	return category && category !== 'income' ? artOf(category) : LOOK[alert.kind].art
}

/** One alert on the home screen, tinted by how much it matters. */
export const AlertCard = ({ alert }: { alert: Alert }) => (
	<Link
		href={`/alerts/${alert.id}`}
		className={cx(
			'flex items-center gap-3.5 rounded-card p-4 transition-[background,filter]',
			TINT[LOOK[alert.kind].tone],
		)}
	>
		<Disc name={alertArt(alert)} size={48} />
		<span className="min-w-0 flex-1">
			<span className="block font-bold">{alert.title}</span>
			<Say text={alert.body} className="block text-[15px] leading-snug" />
		</span>
		<ChevronLeft size={20} aria-hidden="true" className="shrink-0 text-mute" />
	</Link>
)

export const AlertRow = ({ alert, href, selected }: { alert: Alert; href: string; selected: boolean }) => (
	<div>
		<Link
			href={href}
			scroll={false}
			aria-current={selected ? 'true' : undefined}
			className={cx(
				'-mx-2 flex items-start gap-3 rounded-2xl px-2 py-3 transition-colors',
				selected ? 'bg-act-soft' : 'hover:bg-bg',
			)}
		>
			<Disc name={alertArt(alert)} />
			<span className="min-w-0 flex-1">
				<span className="flex items-start gap-2">
					<span className={cx('flex-1 leading-snug', alert.read ? 'font-medium' : 'font-bold')}>{alert.title}</span>
					{alert.read ? null : (
						<span className="mt-1.5 size-2.5 shrink-0 rounded-full bg-act">
							<span className="sr-only">חדשה</span>
						</span>
					)}
				</span>
				<Say
					text={alert.body}
					className={cx('text-[15px] leading-snug text-mute', isSummary(alert) ? 'block' : 'line-clamp-2')}
				/>
				{needsAction(alert) ? (
					<span className="mt-1.5 inline-block rounded-full bg-warn-soft px-2.5 py-0.5 text-[13px] font-semibold text-warn">
						מחכה לתשובה
					</span>
				) : null}
			</span>
		</Link>
	</div>
)
