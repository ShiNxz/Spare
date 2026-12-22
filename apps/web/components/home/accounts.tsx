'use client'
import { RefreshCw } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { ACCOUNT_ART, Disc } from '@/components/art'
import { Card, IconButton, Money, Row, Rows, Spinner, TextLink } from '@/components/ui'
import { useAct } from '@/lib/client'
import { ago, relativeDay } from '@/lib/format'
import { shortDay } from './text'
import type { Account, Connection, Overview } from './types'

const TROUBLE: Partial<Record<Connection['status'], string>> = {
	bad_credentials: 'פרטי הכניסה לא התקבלו, צריך לעדכן',
	needs_otp: 'הבנק מחכה לקוד שנשלח בהודעה',
	change_password: 'הבנק דורש להחליף סיסמה באתר שלו',
	error: 'הקריאה האחרונה נכשלה, ננסה שוב לבד',
}
const troubleOf = (c: Connection) =>
	c.status === 'error' && !c.nextSyncAt
		? 'הקריאה נכשלה, כדאי לבדוק את החיבור'
		: c.status === 'needs_otp' && c.error
			? 'הקריאה נעצרה, צריך קוד חדש'
			: TROUBLE[c.status]
const reading = (c: Connection) => c.status === 'queued' || c.status === 'syncing'

/**
 * Refreshes the page while a bank is being read, so the numbers appear by themselves. The home page is 13 calls to the
 * API, and one person has 300 a minute on all their devices.
 */
export const Watch = ({ seconds = 10 }: { seconds?: number }) => {
	const router = useRouter()
	useEffect(() => {
		const timer = setInterval(() => document.visibilityState === 'visible' && router.refresh(), seconds * 1000)
		return () => clearInterval(timer)
	}, [router, seconds])
	return null
}

const Foreign = ({ value, currency }: { value: number; currency: string }) => (
	<span className="num amount">
		{(value / 100).toLocaleString('en-US', { maximumFractionDigits: 0 })} {currency}
	</span>
)

export const Accounts = ({
	accounts,
	connections,
	o,
}: {
	accounts: Account[]
	connections: Connection[]
	o: Overview
}) => {
	const { act, busy } = useAct()
	const cards = accounts.filter(a => a.kind === 'card')
	const bill = o.cardBills[0]
	// Only what also updates by itself: the others may send a code, or need another look at the details.
	const ready = connections.filter(c => (c.status === 'ok' || c.status === 'error') && c.nextSyncAt && !c.waitUntil)
	const refresh = async () => {
		for (const [i, c] of ready.entries())
			await act(api => api.connections({ id: c.id }).sync.post(), {
				refresh: i === ready.length - 1,
				...(i === ready.length - 1 ? { done: 'קוראים שוב את החשבונות' } : {}),
			})
	}
	return (
		<Card>
			{connections.some(reading) ? <Watch /> : null}
			<div className="mb-1 flex items-center justify-between gap-3">
				<div>
					<h2 className="text-lg font-bold">חשבונות</h2>
					{o.balance === null ? null : (
						<p className="text-[15px] text-mute">
							בעו״ש ובמזומן{' '}
							<Money value={o.balance} className={o.balance < 0 ? 'font-bold text-bad' : 'font-bold text-ink'} />
						</p>
					)}
				</div>
				{ready.length ? (
					<IconButton label="לקרוא שוב את החשבונות" disabled={busy} onClick={refresh} className="-me-2">
						<RefreshCw size={20} className={busy ? 'animate-spin' : ''} />
					</IconButton>
				) : null}
			</div>
			<Rows>
				{accounts.map(a => {
					const from = connections.find(c => c.id === a.connectionId)
					const trouble = from && troubleOf(from)
					const updated = from?.lastSyncAt ?? a.balanceAt
					return (
						<Row
							key={a.id}
							href={trouble ? '/settings/accounts' : `/transactions?account=${a.id}`}
							start={<Disc name={ACCOUNT_ART[a.kind]} size={40} />}
							title={
								<>
									<bdi>{a.name}</bdi>
									{a.number ? (
										<>
											{' '}
											<span className="num text-sm font-normal text-mute">{a.number.slice(-4)}</span>
										</>
									) : null}
								</>
							}
							tone={trouble ? 'bad' : undefined}
							sub={
								trouble ??
								(from && reading(from) ? (
									<span className="inline-flex items-center gap-1.5">
										<Spinner size={13} /> קוראים עכשיו
									</span>
								) : updated ? (
									<span suppressHydrationWarning>עודכן {ago(updated)}</span>
								) : (
									'עוד לא עודכן'
								))
							}
							end={
								a.balance !== null ? (
									a.currency === 'ILS' ? (
										<Money value={a.balance} className={`text-[17px] font-bold ${a.balance < 0 ? 'text-bad' : ''}`} />
									) : (
										<Foreign value={a.balance} currency={a.currency} />
									)
								) : a.kind === 'card' && cards.length === 1 && bill ? (
									<>
										<Money value={-bill.amount} className="block text-[17px] font-bold" />
										<span className="block text-[13.5px] text-mute">ירד ב-{shortDay(bill.on, o.today)}</span>
									</>
								) : null
							}
						/>
					)
				})}
				{cards.length > 1 && bill ? (
					<Row
						start={<Disc name="card" size={40} />}
						title="חיוב האשראי הבא"
						sub={`כל הכרטיסים, ${relativeDay(bill.on, o.today)}`}
						end={<Money value={-bill.amount} className="text-[17px] font-bold" />}
					/>
				) : null}
				{connections
					.filter(c => !accounts.some(a => a.connectionId === c.id))
					.map(c => (
						<Row
							key={c.id}
							href="/settings/accounts"
							start={<Disc name="bank" size={40} />}
							title={c.name}
							tone={troubleOf(c) ? 'bad' : undefined}
							sub={troubleOf(c) ?? (reading(c) ? 'קוראים עכשיו' : 'לא נמצאו חשבונות')}
						/>
					))}
			</Rows>
			<TextLink href="/settings/accounts" className="mt-1 -mb-2 inline-block">
				ניהול חשבונות
			</TextLink>
		</Card>
	)
}
