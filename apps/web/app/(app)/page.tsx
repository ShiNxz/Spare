import { ASK_BELOW, addDays, BRAND_NAME } from 'core'
import type { Metadata } from 'next'
import { Avatar } from '@/components/art'
import { AlertCard, isOpen } from '@/components/home/alert-parts'
import { Accounts, Watch } from '@/components/home/accounts'
import { Automatic } from '@/components/home/automatic'
import { BalanceLine, type Point } from '@/components/home/balance'
import { Income } from '@/components/home/income'
import { MonthCard } from '@/components/home/month'
import { Goals, HouseholdCard } from '@/components/home/people'
import { Questions } from '@/components/home/questions'
import { Recent } from '@/components/home/recent'
import { Budgets, Changes } from '@/components/home/spending'
import type { Connection, Overview } from '@/components/home/types'
import { Yearly } from '@/components/home/yearly'
import { AlertsButton, HideAmounts } from '@/components/shell'
import { ButtonLink, Card, CardHead, Empty, Money, Notice, Spinner } from '@/components/ui'
import { longDay, relativeDay } from '@/lib/format'
import { must, requireMe, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: { absolute: BRAND_NAME } }

const notesOf = (o: Overview) => {
	const notes = new Map<string, string[]>()
	const add = (on: string, text: string) => notes.set(on, [...(notes.get(on) ?? []), text])
	for (const bill of o.cardBills) add(bill.on, 'חיוב כרטיס אשראי')
	for (const due of [...o.expectedIncome, ...o.expectedBills]) add(due.on, due.name)
	return notes
}

const Low = ({ o, floor }: { o: Overview; floor: number }) => {
	if (!o.lowest || o.lowest.balance >= floor) return null
	const day = relativeDay(o.lowest.on, o.today)
	const now = o.balance ?? 0
	const title =
		now < 0
			? 'החשבון במינוס'
			: now < floor
				? 'היתרה נמוכה מהרצפה שנקבעה'
				: o.lowest.balance < 0
					? `צפוי מינוס, ${day}`
					: `היתרה צפויה לרדת, ${day}`
	return (
		<Notice tone={o.lowest.balance < 0 ? 'bad' : 'warn'} art="warn" title={title}>
			<p>
				{now < floor ? (
					<>
						היתרה עכשיו <Money value={now} className="font-semibold" />
						{o.lowest.balance < now ? (
							<>
								, ולפי התחזית תרד עד <Money value={o.lowest.balance} className="font-semibold" /> ({day})
							</>
						) : null}
					</>
				) : (
					<>
						היתרה תהיה בערך <Money value={o.lowest.balance} className="font-semibold" />
					</>
				)}
				{floor > 0 ? (
					<>
						. הרצפה שנקבעה היא <Money value={floor} />
					</>
				) : null}
				.
			</p>
		</Notice>
	)
}

const NEEDS: Partial<Record<Connection['status'], string>> = {
	bad_credentials: 'פרטי הכניסה לא התקבלו. עד שיעודכנו, הנתונים כאן לא מתקדמים.',
	needs_otp: 'הבנק שלח קוד בהודעה ומחכה לו.',
	change_password: 'הבנק דורש להחליף סיסמה באתר שלו, ואז לעדכן אותה כאן.',
}
/** What a connection that will not go on by itself needs. */
const needOf = (c: Connection) =>
	(c.status === 'needs_otp' || (c.status === 'error' && !c.nextSyncAt)) && c.error ? `${c.error}.` : NEEDS[c.status]

const Page = async () => {
	const [me, api] = await Promise.all([requireMe('/'), serverApi()])
	const [accountsRes, connectionsRes] = await Promise.all([api.accounts.get(), api.connections.get()])
	const accounts = must(accountsRes, '/')
	const connections = must(connectionsRes, '/')
	const first = me.name.split(' ')[0]
	const now = await api.overview.get()
	const o = must(now, '/')
	const head = (
		<header className="flex items-center gap-3">
			<span className="lg:hidden">
				<Avatar name={me.name || BRAND_NAME} size={50} />
			</span>
			<div className="min-w-0 flex-1">
				<h1 className="truncate text-xl font-bold lg:text-[28px]">{first ? `היי ${first}` : 'היי'}</h1>
				<p className="text-sm text-mute lg:text-base">{longDay(o.today)}</p>
			</div>
			<HideAmounts />
			<AlertsButton />
		</header>
	)
	const broken = connections.filter(needOf)
	const reading = connections.some(c => c.status === 'queued' || c.status === 'syncing')
	const trouble = broken.map(c => (
		<Notice
			key={c.id}
			tone="bad"
			art="bank"
			title={`החיבור ל${c.name} עצר`}
			action={
				<ButtonLink href="/settings/accounts" size="sm" variant="primary">
					לטיפול
				</ButtonLink>
			}
		>
			{needOf(c)}
		</Notice>
	))

	const latest = must(await api.transactions.get({ query: {} }), '/').rows
	if (!accounts.length || (!latest.length && accounts.every(a => a.balance === null)))
		return (
			<div className="flex flex-col gap-5">
				{head}
				{trouble}
				<Card>
					{reading ? (
						<>
							<Watch />
							<Empty art="bank" title="קוראים את החשבון">
								<p className="mb-3">זה לוקח בדרך כלל דקה או שתיים. אפשר לצאת ולחזור, המספרים יופיעו כאן לבד.</p>
								<span className="inline-flex text-act">
									<Spinner size={28} />
								</span>
							</Empty>
						</>
					) : (
						<Empty
							art="pig"
							title={connections.length ? 'עוד לא הגיעו תנועות' : 'כאן יופיע מה יישאר בסוף החודש'}
							action={
								<ButtonLink href="/settings/accounts" variant="primary" size="lg">
									{connections.length ? 'לבדוק את החיבור' : 'לחבר בנק או כרטיס'}
								</ButtonLink>
							}
						>
							{connections.length
								? 'החיבור קיים, אבל עוד לא נקראו ממנו תנועות.'
								: 'אחרי חיבור החשבון, התשלומים הקבועים וההכנסות יזוהו לבד. בינתיים אפשר לרשום הוצאות בכפתור הפלוס.'}
						</Empty>
					)}
				</Card>
			</div>
		)

	const month = o.today.slice(0, 7)
	const [recurring, budgets, trends, goals, house, calendar, alerts, same] = await Promise.all([
		api.recurring.get().then(r => must(r, '/')),
		api.budgets.get().then(r => must(r, '/')),
		api.trends.get({ query: { months: 6 } }).then(r => must(r, '/')),
		api.goals.get().then(r => must(r, '/')),
		api.household.get().then(r => must(r, '/')),
		api.calendar.get({ query: { month } }).then(r => must(r, '/')),
		api.alerts.get().then(r => must(r, '/')),
		api.same.get().then(r => must(r, '/')),
	])
	const active = recurring.items.filter(i => i.status !== 'dismissed' && i.status !== 'ended')
	const next = active
		.filter(i => i.amount < 0 && i.nextOn >= addDays(o.today, -5))
		.sort((a, b) => (a.nextOn < b.nextOn ? -1 : 1))
		.slice(0, 4)
	const asked = active.filter(i => i.status === 'suggested' && i.confidence < ASK_BELOW)
	const notes = notesOf(o)
	const points: Point[] = [...o.history, ...o.line].map(p => ({ ...p, notes: notes.get(p.on) ?? [] }))
	const urgent = alerts
		.filter(a => isOpen(a) && a.level === 'high' && !['overdraft', 'connection', 'budget_pace'].includes(a.kind))
		.slice(0, 2)
	const yearly = [...o.aside]
		.sort((a, b) => (a.nextOn < b.nextOn ? -1 : 1))
		.slice(0, 4)
		.map(a => ({ ...a, category: recurring.items.find(i => i.id === a.id)?.category ?? 'other' }))

	return (
		<div className="flex flex-col gap-4 lg:gap-[22px]">
			{head}
			<MonthCard o={o} month={trends.at(-1)} />
			{trouble}
			<Low o={o} floor={me.settings.floor} />
			<div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-[22px]">
				<div className="flex min-w-0 flex-col gap-4 lg:gap-[22px]">
					{urgent.map(alert => (
						<AlertCard key={alert.id} alert={alert} />
					))}
					<Questions
						items={asked}
						payers={recurring.payers}
						same={same}
						sameItems={recurring.items.flatMap(i => (i.same?.typed.id === i.id ? [i.same] : []))}
					/>
					<Automatic calendar={calendar} next={next} today={o.today} />
					{points.length > 1 ? (
						<Card>
							<CardHead title="היתרה בבנק החודש" />
							<BalanceLine points={points} today={o.today} floor={me.settings.floor} />
						</Card>
					) : null}
					<Changes o={o} previousStart={trends.at(-2)?.cycle.start} />
				</div>
				<div className="flex min-w-0 flex-col gap-4 lg:gap-[22px]">
					<Budgets lines={budgets.lines} o={o} />
					<Accounts accounts={accounts} connections={connections} o={o} />
					<Income o={o} months={trends} />
					<Yearly items={yearly} />
					<Goals goals={goals.goals} />
					<HouseholdCard house={house.household} />
				</div>
			</div>
			<Recent rows={latest.slice(0, 6)} today={o.today} />
		</div>
	)
}
export default Page
