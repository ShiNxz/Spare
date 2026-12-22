import type { Day } from 'core'
import { ChevronRight, Settings2 } from 'lucide-react'
import Link from 'next/link'
import { ReadAll } from '@/components/home/alert-actions'
import { AlertDetails } from '@/components/home/alert-details'
import { alertDay, AlertRow, isSummary, needsAction } from '@/components/home/alert-parts'
import { cx } from '@/components/home/text'
import type { Alert } from '@/components/home/types'
import { HideAmounts } from '@/components/shell'
import { Card, Empty, PageHead, Rows } from '@/components/ui'
import { plural, relativeDay } from '@/lib/format'

const FILTERS = [
	{ key: undefined, label: 'הכול', keep: () => true, empty: 'אין התראות' },
	{ key: 'action', label: 'לטיפול', keep: needsAction, empty: 'אין שום דבר שמחכה לתשובה' },
	{ key: 'summary', label: 'סיכומים', keep: isSummary, empty: 'עוד לא היו סיכומים' },
	{ key: 'manager', label: 'מנהל הכספים', keep: (a: Alert) => a.kind === 'ai', empty: 'אין הודעות ממנהל הכספים' },
] as const
const EMPTY = {
	action: 'חיוב כפול, תשלום קבוע חדש או התייקרות יופיעו כאן עד שתהיה תשובה.',
	summary: 'סיכום שבועי מגיע בכל יום ראשון, וסיכום חודשי שלושה ימים אחרי סוף החודש.',
	manager: 'כשמנהל הכספים מופעל בהגדרות, הוא עובר על התנועות ומספר כאן מה שווה בדיקה.',
}

const hrefOf = (id: string | null, show: string | undefined) =>
	`/alerts${id ? `/${id}` : ''}${show ? `?show=${show}` : ''}`

/** The list, and beside it on a computer (in place of it on a phone) the alert that is open. */
export const AlertsView = ({ alerts, show, open }: { alerts: Alert[]; show: string | undefined; open?: Alert }) => {
	const filter = FILTERS.find(f => f.key === show) ?? FILTERS[0]
	const list = alerts.filter(filter.keep)
	// Answering one takes it out of "needs action"; it stays in sight while it is open.
	if (open && !list.includes(open)) list.unshift(open)
	const days = new Map<Day, Alert[]>()
	for (const alert of list) days.set(alertDay(alert), [...(days.get(alertDay(alert)) ?? []), alert])
	const unread = alerts.filter(a => !a.read).length
	return (
		<div className="lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start lg:gap-7">
			<div className={cx('flex flex-col gap-4', open && 'hidden lg:flex')}>
				<PageHead title="התראות" sub={unread ? plural(unread, 'התראה חדשה אחת', 'התראות חדשות') : 'הכול נקרא'}>
					<HideAmounts />
					<Link
						href="/settings"
						aria-label="הגדרות התראות"
						title="הגדרות התראות"
						className="flex size-[46px] items-center justify-center rounded-full bg-white text-act hover:bg-act-soft"
					>
						<Settings2 size={22} aria-hidden="true" />
					</Link>
				</PageHead>
				<nav aria-label="סינון" className="flex flex-wrap gap-1.5">
					{FILTERS.map(f => {
						const n = f.key === 'action' ? alerts.filter(needsAction).length : 0
						return (
							<Link
								key={f.label}
								href={hrefOf(null, f.key)}
								aria-current={f === filter ? 'page' : undefined}
								className={cx(
									'inline-flex min-h-11 items-center gap-1.5 rounded-full px-2.5 text-[14.5px] sm:px-3.5 font-medium transition-colors',
									f === filter
										? 'bg-act text-white'
										: 'bg-white shadow-[inset_0_0_0_1.5px_var(--color-act-pale)] hover:bg-act-soft',
								)}
							>
								{f.label}
								{n ? <span className="num font-bold">{n}</span> : null}
							</Link>
						)
					})}
				</nav>
				{list.length ? (
					<>
						{[...days].map(([day, items], i) => (
							<section key={day} aria-label={relativeDay(day)}>
								<div className="mb-1.5 flex min-h-11 items-center justify-between px-1">
									<h2 className="font-semibold text-mute">{relativeDay(day)}</h2>
									{i === 0 && unread ? <ReadAll /> : null}
								</div>
								<Card as="div" className="!py-1.5">
									<Rows>
										{items.map(alert => (
											<AlertRow
												key={alert.id}
												alert={alert}
												href={hrefOf(alert.id, filter.key)}
												selected={alert === open}
											/>
										))}
									</Rows>
								</Card>
							</section>
						))}
						{alerts.length >= 100 ? (
							<p className="text-center text-sm text-mute">מוצגות 100 ההתראות האחרונות.</p>
						) : null}
					</>
				) : (
					<Card>
						<Empty art={filter.key === 'manager' ? 'spark' : 'pig'} title={filter.empty}>
							{filter.key
								? EMPTY[filter.key]
								: 'חיוב כפול, התייקרות, תקציב שנגמר או מינוס צפוי: כשיקרה משהו כזה, זה יופיע כאן.'}
						</Empty>
					</Card>
				)}
			</div>
			{open ? (
				<div className="lg:sticky lg:top-7">
					<Link
						href={hrefOf(null, filter.key)}
						className="-mt-2 mb-2 inline-flex min-h-11 items-center gap-1 font-semibold text-act hover:underline lg:hidden"
					>
						<ChevronRight size={20} aria-hidden="true" />
						לכל ההתראות
					</Link>
					<AlertDetails key={open.id} alert={open} />
				</div>
			) : (
				<div className="sticky top-7 hidden lg:block">
					<Card className="py-10">
						<Empty art="spark" title="הפרטים יופיעו כאן">
							בחירה בהתראה מציגה מה קרה, את המספרים שמאחורי זה, ומה אפשר לעשות.
						</Empty>
					</Card>
				</div>
			)}
		</div>
	)
}
