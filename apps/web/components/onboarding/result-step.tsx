'use client'

import { addDays, sumOf } from 'core'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useAct } from '@/lib/client'
import { dayMonth, monthName, plural, relativeDay } from '@/lib/format'
import { Button, ButtonLink, Card, CardHead, cx, Empty, Money, Notice, StackBar } from '../ui'
import { Frame, stepHref } from './frame'
import { HomeCard } from './home-card'
import { PushCard } from './push-card'
import type { Overview } from './types'

/** Yearly payments closer than this are worth a word now. */
const SOON_DAYS = 150

export const ResultStep = ({ overview: o }: { overview: Overview }) => {
	const router = useRouter()
	const { act, busy } = useAct()
	const [leaving, setLeaving] = useState(false)
	const incoming = sumOf(o.expectedIncome.map(d => d.amount))
	const bills = sumOf(o.expectedBills.map(d => d.amount))
	const lines = [
		{ name: 'נכנס עד היום', value: o.received, color: null },
		{ name: 'עוד צפוי להיכנס', value: incoming, color: null },
		{ name: 'יצא עד היום, כולל קבועים', value: o.spent, color: '#4B3BD3' },
		{ name: 'קבועים שעוד ירדו', value: bills, color: '#8F84EC' },
		{ name: 'יום יום, בקצב הרגיל שלך', value: o.everyday, color: '#F5A524' },
		{ name: 'בצד ליעדים ולתשלומים שנתיים', value: -o.promised, color: '#FF7BA5' },
	].filter(line => line.value !== 0)
	const known = lines.length > 0
	const noIncome = o.received + incoming === 0
	const end = addDays(o.cycle.end, 1).endsWith('-01') ? `בסוף ${monthName(o.cycle.end)}` : `עד ${dayMonth(o.cycle.end)}`
	const next = [...o.aside]
		.filter(a => !a.on && a.nextOn <= addDays(o.today, SOON_DAYS))
		.sort((a, b) => (a.nextOn < b.nextOn ? -1 : 1))[0]
	const parts = [
		...lines.filter(l => l.color).map(l => ({ name: l.name, value: -l.value, color: l.color as string })),
		{ name: 'נשאר', value: Math.max(0, o.left), color: '#2FB673' },
	]
	const total = sumOf(parts.map(p => Math.max(0, p.value))) || 1

	const finish = async () => {
		setLeaving(true)
		if (!(await act(api => api.me.onboarded.post(), { refresh: false }))) return setLeaving(false)
		router.replace('/')
		router.refresh()
	}

	return (
		<Frame
			step={5}
			wide
			back={stepHref(4)}
			title={known ? 'ככה נראה החודש שלך' : 'כמעט סיימנו'}
			sub={
				o.daysLeft && known
					? `${plural(o.daysLeft, 'נשאר יום אחד', 'ימים')} עד סוף החודש שלך. זו הערכה, והיא מתעדכנת עם כל תנועה.`
					: undefined
			}
			aside={
				<>
					<HomeCard />
					<PushCard />
				</>
			}
			footer={
				<Button variant="primary" size="lg" wide busy={leaving} onClick={finish}>
					להתחיל
				</Button>
			}
		>
			{known ? (
				<>
					<Card className="!pb-2">
						<div className="pt-2 pb-5 text-center">
							<h2 className="text-lg font-semibold">{o.left < 0 ? `${end} יחסרו לך בערך` : `${end} יישארו לך בערך`}</h2>
							<Money
								value={Math.abs(o.left)}
								className={cx(
									'block text-[clamp(44px,15vw,68px)] leading-[1.15] font-extrabold',
									o.left < 0 ? 'text-bad' : 'text-good',
								)}
							/>
						</div>
						<StackBar
							parts={parts}
							label={`לאן הולך החודש: ${parts
								.filter(p => p.value > 0)
								.map(p => `${p.name} ${Math.round((p.value / total) * 100)}%`)
								.join(', ')}`}
						/>
						<dl className="mt-3 divide-y divide-line">
							{lines.map(line => (
								<div key={line.name} className="flex min-h-[52px] items-center justify-between gap-4">
									<dt className="flex items-center gap-2.5">
										<span
											aria-hidden="true"
											className="size-2.5 shrink-0 rounded-full"
											style={{ background: line.color ?? 'transparent' }}
										/>
										{line.name}
									</dt>
									<dd className={cx('font-bold', line.value > 0 && 'text-good')}>
										<Money value={line.value} sign />
									</dd>
								</div>
							))}
						</dl>
					</Card>
					{noIncome ? (
						<Notice
							tone="warn"
							art="case"
							title="חסרה הכנסה"
							action={
								<ButtonLink href={stepHref(4)} size="sm" variant="primary">
									להוסיף
								</ButtonLink>
							}
						>
							בלי הכנסה התחזית תמיד תהיה במינוס.
						</Notice>
					) : null}
					{next ? (
						<Notice tone="warn" art="umb" title={`${next.name}, ${relativeDay(next.nextOn, o.today)}`}>
							<p>
								ירדו <Money value={-next.amount} />. אם שומרים <Money value={next.perMonth} /> בחודש, זה לא יפתיע.
							</p>
							<Button
								size="sm"
								variant="primary"
								className="mt-3"
								disabled={busy}
								onClick={() =>
									act(api => api.recurring({ id: next.id }).patch({ setAside: true }), { done: 'נשמר בצד מעכשיו' })
								}
							>
								לשמור בצד כל חודש
							</Button>
						</Notice>
					) : null}
					{o.lowest && o.lowest.balance < 0 ? (
						<Notice tone="bad" art="warn" title={`החשבון צפוי להיות במינוס ב-${dayMonth(o.lowest.on)}`}>
							יתרה של בערך <Money value={o.lowest.balance} />.
						</Notice>
					) : null}
				</>
			) : (
				<Card>
					<CardHead title="כמה יישאר החודש" />
					<Empty
						art="pig"
						title="עוד אין ממה לחשב"
						action={
							<ButtonLink href={stepHref(4)} variant="soft">
								להוסיף הכנסה ותשלומים
							</ButtonLink>
						}
					>
						אחרי שיהיו כאן הכנסה ותשלומים קבועים, נראה כמה יישאר בסוף החודש. אפשר גם להוסיף אותם אחר כך.
					</Empty>
				</Card>
			)}
		</Frame>
	)
}
