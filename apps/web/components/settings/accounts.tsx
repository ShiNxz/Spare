'use client'

import type { AccountKind, Visibility } from 'core'
import { ChevronLeft, KeyRound, Pencil, Plus, RefreshCw, Trash2, Unplug } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { CompanyDisc, ConnectBank, useWaiting } from '@/components/connect-bank'
import { ACCOUNT_ART, Disc } from '@/components/art'
import { useMe } from '@/components/me'
import {
	AmountInput,
	Button,
	ButtonLink,
	Card,
	CardHead,
	Confirm,
	cx,
	Empty,
	Field,
	Input,
	Money,
	Notice,
	Row,
	Rows,
	Segmented,
	Sheet,
	Spinner,
	Switch,
} from '@/components/ui'
import { isActive } from '@/components/onboarding/use-connections'
import { useAct } from '@/lib/client'
import type { Api } from 'backend-api'
import { Ago, SettingsHead } from './parts'
import { momentText, timeOf } from './text'

type Data<T extends (...args: never[]) => Promise<{ data: unknown }>> = NonNullable<Awaited<ReturnType<T>>['data']>
type Account = Data<Api['accounts']['get']>[number]
type Connection = Data<Api['connections']['get']>[number]

const KINDS: Record<AccountKind, string> = { bank: 'חשבון בנק', card: 'כרטיס אשראי', savings: 'חיסכון', cash: 'מזומן' }
const SEEN: Record<Visibility, { label: string; text: string }> = {
	private: { label: 'פרטי', text: 'אף אחד בבית לא רואה את החשבון. רק תנועות שמסומנות כמשותפות מופיעות להם.' },
	balance: { label: 'רק היתרה', text: 'בבית רואים את שם החשבון ואת היתרה, בלי התנועות.' },
	shared: { label: 'פתוח לבית', text: 'בבית רואים את היתרה ואת כל התנועות בחשבון.' },
}

/** A balance in its own currency: the app counts in shekels, and other currencies are only shown. */
const Balance = ({ account, className }: { account: Account; className?: string }) =>
	account.balance === null ? null : account.currency === 'ILS' ? (
		<Money value={account.balance} exact className={className ?? ''} />
	) : (
		<span className={cx('num amount', className)}>
			{(account.balance / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })} {account.currency}
		</span>
	)

const AccountRow = ({ account, onOpen }: { account: Account; onOpen: () => void }) => (
	<Row
		onClick={onOpen}
		start={<Disc name={ACCOUNT_ART[account.kind]} />}
		title={account.name}
		sub={[
			KINDS[account.kind],
			account.number ? `מסתיים ב-${account.number}` : null,
			account.visibility === 'private' ? null : SEEN[account.visibility].label,
			account.autoShare ? 'משותף אוטומטית' : null,
		]
			.filter(Boolean)
			.join(', ')}
		end={
			<span className="flex items-center gap-1.5">
				<Balance account={account} className={cx('font-semibold', (account.balance ?? 0) < 0 && 'text-bad')} />
				<ChevronLeft size={18} aria-hidden="true" className="text-mute" />
			</span>
		}
	/>
)

const STATE: Record<Connection['status'], { text: string; tone: string }> = {
	queued: { text: 'ממתין לתור', tone: 'text-act' },
	syncing: { text: 'קוראים עכשיו מהבנק', tone: 'text-act' },
	ok: { text: 'מחובר', tone: 'text-good' },
	error: { text: 'העדכון האחרון נכשל', tone: 'text-bad' },
	bad_credentials: { text: 'פרטי הכניסה לא התקבלו', tone: 'text-bad' },
	needs_otp: { text: 'מחכים לקוד מההודעה', tone: 'text-warn' },
	change_password: { text: 'הבנק מבקש להחליף סיסמה', tone: 'text-bad' },
}

const CodeForm = ({ connection }: { connection: Connection }) => {
	const { act, busy } = useAct()
	const [code, setCode] = useState('')
	const [sent, setSent] = useState(false)
	if (sent)
		return (
			<div role="status" className="flex items-center gap-3 rounded-[18px] bg-act-soft p-4">
				<Spinner /> הקוד נשלח, מחכים לתשובה
			</div>
		)
	return (
		<form
			className="flex flex-col gap-3 rounded-[22px] bg-warn-soft p-4"
			onSubmit={event => {
				event.preventDefault()
				void act(api => api.connections({ id: connection.id }).otp.post({ code }), { refresh: false }).then(
					done => done && setSent(true),
				)
			}}
		>
			<Field label="הקוד שהגיע בהודעה" hint="יש כשתי דקות להקליד אותו. אם הוא לא הגיע, אפשר יהיה לבקש חדש">
				{ids => (
					<Input
						{...ids}
						dir="ltr"
						inputMode="numeric"
						autoComplete="one-time-code"
						maxLength={8}
						value={code}
						onChange={event => setCode(event.target.value.replace(/\D/g, ''))}
						className="num text-center text-2xl font-bold tracking-[.2em]"
					/>
				)}
			</Field>
			<Button type="submit" variant="primary" busy={busy} disabled={code.length < 4}>
				לשלוח את הקוד
			</Button>
		</form>
	)
}

const Disconnect = ({ connection, onClose }: { connection: Connection | null; onClose: () => void }) => {
	const { act, busy } = useAct()
	const [keep, setKeep] = useState(true)
	return (
		<Sheet open={connection !== null} onClose={onClose} title={`לנתק את ${connection?.name ?? ''}?`}>
			<fieldset className="flex flex-col gap-3">
				<legend className="mb-3 text-mute">פרטי הכניסה נמחקים בכל מקרה. מה לעשות עם מה שכבר נקרא?</legend>
				{[
					{ value: true, title: 'לשמור את התנועות', text: 'ההיסטוריה נשארת, ופשוט לא יגיעו תנועות חדשות.' },
					{ value: false, title: 'למחוק הכל', text: 'החשבונות והתנועות של החיבור הזה נמחקים ואי אפשר לשחזר אותם.' },
				].map(option => (
					<label
						key={option.title}
						className={cx(
							'flex cursor-pointer items-start gap-3 rounded-[20px] p-4 has-focus-visible:outline-3 has-focus-visible:outline-ink',
							keep === option.value
								? 'bg-act-soft shadow-[inset_0_0_0_2px_var(--color-act)]'
								: 'shadow-[inset_0_0_0_2px_var(--color-act-pale)]',
						)}
					>
						<input
							type="radio"
							name="keep"
							checked={keep === option.value}
							onChange={() => setKeep(option.value)}
							className="mt-1 size-5 accent-act"
						/>
						<span>
							<span className="block font-semibold">{option.title}</span>
							<span className="block text-[15px] text-mute">{option.text}</span>
						</span>
					</label>
				))}
			</fieldset>
			<div className="mt-5 flex gap-3">
				<Button
					variant="danger"
					busy={busy}
					className="flex-1"
					onClick={async () => {
						if (!connection) return
						const done = await act(
							api => api.connections({ id: connection.id }).delete(undefined, { query: keep ? { keep: true } : {} }),
							{ done: `${connection.name} נותק` },
						)
						if (done) onClose()
					}}
				>
					{keep ? 'לנתק' : 'לנתק ולמחוק'}
				</Button>
				<Button onClick={onClose} className="flex-1">
					ביטול
				</Button>
			</div>
		</Sheet>
	)
}

const ConnectionCard = ({
	connection,
	accounts,
	onAccount,
	onFix,
	onDisconnect,
}: {
	connection: Connection
	accounts: Account[]
	onAccount: (account: Account) => void
	onFix: () => void
	onDisconnect: () => void
}) => {
	const { act, busy } = useAct()
	const { status, lastSyncAt, nextSyncAt, waitUntil, dayUsed } = connection
	// It stopped waiting for a code: the saved details are used again, only the code is new.
	const noCode = status === 'needs_otp' && connection.error !== null
	const state = noCode ? { text: 'צריך קוד חדש', tone: 'text-bad' } : STATE[status]
	const working = status === 'queued' || status === 'syncing'
	const wrong = status === 'bad_credentials' || status === 'change_password'
	// Nothing will happen by itself, so the details are the first thing to look at.
	const stopped = status === 'error' && !nextSyncAt && !dayUsed
	const fixFirst = wrong || stopped
	const waiting = useWaiting(waitUntil)
	return (
		<Card label={connection.name}>
			<div className="flex items-center gap-3">
				<CompanyDisc name={connection.name} color={connection.color} size={48} />
				<div className="min-w-0 flex-1">
					<h2 className="truncate text-lg font-bold">{connection.name}</h2>
					<p role="status" className={cx('flex items-center gap-1.5 text-[15px] font-medium', state.tone)}>
						{working ? <Spinner size={15} /> : null}
						{state.text}
					</p>
				</div>
			</div>
			<div className="mt-3 flex flex-col gap-3">
				{status === 'needs_otp' && !noCode ? <CodeForm connection={connection} /> : null}
				{noCode ? <Notice tone="warn">{connection.error}. אפשר לבקש עד שלושה קודים ביום.</Notice> : null}
				{wrong ? (
					<Notice tone="bad">
						<p>{connection.error ?? state.text}.</p>
						<p>
							{status === 'change_password'
								? 'מחליפים סיסמה באתר הבנק, ואז מעדכנים אותה כאן.'
								: 'לא ננסה שוב לבד, כדי שהבנק לא יחסום את החשבון.'}
						</p>
					</Notice>
				) : null}
				{status === 'error' ? (
					<Notice tone="bad">
						{connection.error ?? 'הקריאה מהבנק נכשלה'}.{nextSyncAt ? ` ננסה שוב ${momentText(nextSyncAt)}.` : ''}
					</Notice>
				) : null}
				{working && !lastSyncAt ? (
					<p className="text-[15px] text-mute">
						הקריאה הראשונה אוספת שנה של תנועות ויכולה לקחת כמה דקות. אפשר לסגור את העמוד.
					</p>
				) : null}
				{lastSyncAt ? (
					<p className="text-sm text-mute">
						עודכן <Ago at={lastSyncAt} />
						{status !== 'ok'
							? ''
							: nextSyncAt
								? `. העדכון הבא: ${momentText(nextSyncAt)}`
								: '. מתעדכן רק כשמבקשים, כי הבנק שולח קוד בכל פעם'}
					</p>
				) : null}
			</div>
			{accounts.length ? (
				<Rows className="mt-1 border-t border-line">
					{accounts.map(account => (
						<AccountRow key={account.id} account={account} onOpen={() => onAccount(account)} />
					))}
				</Rows>
			) : null}
			<div className="mt-3 flex flex-wrap gap-1 [&>button]:px-3">
				{fixFirst ? (
					<Button size="sm" variant="primary" onClick={onFix} className="min-h-11">
						<KeyRound size={18} aria-hidden="true" />
						לעדכן פרטים
					</Button>
				) : null}
				{wrong || working || (status === 'needs_otp' && !noCode) ? null : (
					<Button
						size="sm"
						variant={noCode || dayUsed ? 'primary' : 'soft'}
						busy={busy}
						disabled={waiting}
						onClick={() => void act(api => api.connections({ id: connection.id }).sync.post())}
						className="min-h-11"
					>
						<RefreshCw size={18} aria-hidden="true" />
						{noCode
							? 'לשלוח קוד חדש'
							: waiting && waitUntil
								? status === 'ok'
									? 'עודכן ממש עכשיו'
									: `שוב ${dayUsed ? momentText(waitUntil) : `ב-${timeOf(waitUntil)}`}`
								: status === 'ok'
									? 'לעדכן'
									: 'לנסות שוב'}
					</Button>
				)}
				{fixFirst ? null : (
					<Button size="sm" variant="quiet" onClick={onFix} className="min-h-11">
						<Pencil size={17} aria-hidden="true" />
						פרטי כניסה
					</Button>
				)}
				<Button size="sm" variant="quiet" onClick={onDisconnect} className="min-h-11 text-bad">
					<Unplug size={18} aria-hidden="true" />
					ניתוק
				</Button>
			</div>
		</Card>
	)
}

/** The sign apart from the amount: phones' number keyboards have no minus. */
const BalanceFields = ({
	value,
	onChange,
	canOwe,
}: {
	value: number | null
	onChange: (value: number | null) => void
	canOwe: boolean
}) => {
	const [owes, setOwes] = useState((value ?? 0) < 0)
	const abs = value === null ? null : Math.abs(value)
	return (
		<div className="flex flex-col gap-1">
			<Field label="כמה יש עכשיו" hint="אפשר לעדכן בכל רגע">
				{ids => (
					<AmountInput
						{...ids}
						value={abs}
						placeholder="0"
						onChange={next => onChange(next === null ? null : owes ? -next : next)}
					/>
				)}
			</Field>
			{canOwe ? (
				<Switch
					label="החשבון במינוס"
					checked={owes}
					onChange={next => {
						setOwes(next)
						if (abs !== null) onChange(next ? -abs : abs)
					}}
				/>
			) : null}
		</div>
	)
}

const AccountForm = ({ account, onClose }: { account: Account; onClose: () => void }) => {
	const { me } = useMe()
	const { act, busy } = useAct()
	const [name, setName] = useState(account.name)
	const [visibility, setVisibility] = useState<Visibility>(account.visibility)
	const [autoShare, setAutoShare] = useState(account.autoShare)
	const [balance, setBalance] = useState(account.balance)
	const [deleting, setDeleting] = useState(false)
	const loose = account.connectionId === null
	const typed = loose && account.kind !== 'card'
	return (
		<form
			className="flex flex-col gap-5"
			onSubmit={async event => {
				event.preventDefault()
				const done = await act(
					api =>
						api.accounts({ id: account.id }).patch({
							name: name.trim(),
							visibility,
							autoShare,
							...(typed && balance !== account.balance ? { balance } : {}),
						}),
					{ done: 'החשבון נשמר' },
				)
				if (done) onClose()
			}}
		>
			<div className="flex items-center gap-3">
				<Disc name={ACCOUNT_ART[account.kind]} size={52} />
				<div className="min-w-0">
					<p className="text-mute">
						{KINDS[account.kind]}
						{account.number ? ` שמסתיים ב-${account.number}` : ''}
					</p>
					<Balance account={account} className="text-2xl font-bold" />
					{account.balance !== null && account.balanceAt ? (
						<p className="text-sm text-mute">
							עודכן <Ago at={account.balanceAt} />
						</p>
					) : null}
				</div>
			</div>
			<Field label="שם החשבון">
				{ids => <Input {...ids} value={name} maxLength={80} onChange={event => setName(event.target.value)} />}
			</Field>
			{typed ? <BalanceFields value={balance} onChange={setBalance} canOwe={account.kind === 'bank'} /> : null}
			<div className="flex flex-col gap-3">
				<p className="font-semibold">מה רואים בבית המשותף</p>
				<Segmented
					label="מה רואים בבית המשותף"
					value={visibility}
					onChange={setVisibility}
					options={(Object.keys(SEEN) as Visibility[]).map(value => ({ value, label: SEEN[value].label }))}
				/>
				<p className="text-[15px] text-mute">
					{SEEN[visibility].text}
					{me.household ? '' : ' כרגע אין בית משותף, אז אף אחד לא רואה כלום.'}
				</p>
			</div>
			<Switch
				checked={autoShare}
				onChange={setAutoShare}
				label="הוצאות חדשות כאן הן משותפות"
				hint="מתאים לכרטיס של הבית. תנועות שכבר נרשמו לא משתנות."
			/>
			<Button type="submit" variant="primary" size="lg" wide busy={busy} disabled={!name.trim()}>
				לשמור
			</Button>
			<div className="flex flex-wrap justify-center gap-2">
				<ButtonLink href={`/transactions?account=${account.id}`} variant="quiet" size="sm" className="min-h-11">
					לתנועות בחשבון
				</ButtonLink>
				{loose && !account.demo ? (
					<Button variant="quiet" size="sm" onClick={() => setDeleting(true)} className="min-h-11 text-bad">
						<Trash2 size={18} aria-hidden="true" />
						למחוק את החשבון
					</Button>
				) : null}
			</div>
			{account.demo ? (
				<p className="text-center text-sm text-mute">חשבון לדוגמה. הוא נמחק כשעוברים לנתונים האמיתיים.</p>
			) : null}
			<Confirm
				open={deleting}
				onClose={() => setDeleting(false)}
				title={`למחוק את ${account.name}?`}
				yes="למחוק"
				danger
				busy={busy}
				onYes={async () => {
					if (await act(api => api.accounts({ id: account.id }).delete(), { done: 'החשבון נמחק' })) onClose()
				}}
			>
				גם כל התנועות שנרשמו בו נמחקות, ואי אפשר לשחזר אותן.
			</Confirm>
		</form>
	)
}

const NewAccount = ({ onClose }: { onClose: () => void }) => {
	const { act, busy } = useAct()
	const [kind, setKind] = useState<'cash' | 'savings' | 'bank'>('cash')
	const [name, setName] = useState('')
	const [balance, setBalance] = useState<number | null>(null)
	const fallback = { cash: 'ארנק', savings: 'חיסכון', bank: 'חשבון נוסף' }[kind]
	return (
		<form
			className="flex flex-col gap-5"
			onSubmit={async event => {
				event.preventDefault()
				const done = await act(
					api => api.accounts.post({ kind, name: name.trim() || fallback, balance: balance ?? 0 }),
					{
						done: 'החשבון נוסף',
					},
				)
				if (done) onClose()
			}}
		>
			<p className="text-mute">לכסף שאף בנק לא מדווח עליו: מזומן, קופת חיסכון או בנק שאי אפשר לחבר.</p>
			<Segmented
				label="סוג"
				value={kind}
				onChange={next => {
					setKind(next)
					if (next !== 'bank' && balance !== null) setBalance(Math.abs(balance))
				}}
				options={[
					{ value: 'cash', label: 'מזומן' },
					{ value: 'savings', label: 'חיסכון' },
					{ value: 'bank', label: 'בנק' },
				]}
			/>
			<Field label="שם">
				{ids => (
					<Input
						{...ids}
						value={name}
						maxLength={80}
						placeholder={fallback}
						onChange={event => setName(event.target.value)}
					/>
				)}
			</Field>
			<BalanceFields key={kind} value={balance} onChange={setBalance} canOwe={kind === 'bank'} />
			<Button type="submit" variant="primary" size="lg" wide busy={busy}>
				להוסיף
			</Button>
		</form>
	)
}

const TotalCard = ({ accounts }: { accounts: Account[] }) => {
	const counted = accounts.filter(a => a.balance !== null && a.currency === 'ILS' && a.kind !== 'card')
	if (!counted.length) return null
	const groups = (['bank', 'savings', 'cash'] as const)
		.map(kind => ({
			kind,
			has: counted.some(a => a.kind === kind),
			sum: counted.filter(a => a.kind === kind).reduce((sum, a) => sum + (a.balance ?? 0), 0),
		}))
		.filter(group => group.has)
	const other = accounts.some(a => a.currency !== 'ILS' && a.balance !== null)
	return (
		<Card label="כל הכסף">
			<p className="text-mute">בכל החשבונות יחד</p>
			<p className="text-[38px] leading-tight font-extrabold">
				<Money value={groups.reduce((sum, g) => sum + g.sum, 0)} />
			</p>
			{groups.length > 1 ? (
				<ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
					{groups.map(group => (
						<li key={group.kind} className="flex items-center gap-2">
							<Disc name={ACCOUNT_ART[group.kind]} size={32} />
							<span className="text-[15px]">
								{{ bank: 'בבנק', savings: 'בחיסכון', cash: 'במזומן' }[group.kind]}{' '}
								<Money value={group.sum} className="font-semibold" />
							</span>
						</li>
					))}
				</ul>
			) : null}
			{other ? <p className="mt-2 text-sm text-mute">חשבונות במטבע אחר לא נכללים בסכום.</p> : null}
		</Card>
	)
}

export const AccountsSettings = ({
	connections,
	accounts,
	connect,
}: {
	connections: Connection[]
	accounts: Account[]
	/** Opened with ?connect=1: straight to choosing a bank. */
	connect: boolean
}) => {
	const router = useRouter()
	const [connecting, setConnecting] = useState<'new' | Connection | null>(connect ? 'new' : null)
	const [leaving, setLeaving] = useState<Connection | null>(null)
	const [account, setAccount] = useState<Account | null>(null)
	const [adding, setAdding] = useState(false)
	const loose = accounts.filter(a => a.connectionId === null)
	const moving = connections.some(isActive)
	useEffect(() => {
		if (!moving) return
		const timer = setInterval(() => document.visibilityState === 'visible' && router.refresh(), 4_000)
		return () => clearInterval(timer)
	}, [moving, router])
	return (
		<>
			<SettingsHead title="בנקים, כרטיסים ומזומן" />
			<TotalCard accounts={accounts} />
			{connections.map(connection => (
				<ConnectionCard
					key={connection.id}
					connection={connection}
					accounts={accounts.filter(a => a.connectionId === connection.id)}
					onAccount={setAccount}
					onFix={() => setConnecting(connection)}
					onDisconnect={() => setLeaving(connection)}
				/>
			))}
			{connections.length ? (
				<Button variant="primary" onClick={() => setConnecting('new')}>
					<Plus size={20} aria-hidden="true" />
					לחבר עוד בנק או כרטיס
				</Button>
			) : (
				<Card>
					<Empty
						art="bank"
						title="עוד לא חובר בנק"
						action={
							<Button variant="primary" onClick={() => setConnecting('new')}>
								<Plus size={20} aria-hidden="true" />
								לחבר בנק או כרטיס
							</Button>
						}
					>
						אחרי החיבור התנועות והיתרות מתעדכנות לבד פעמיים ביום. החיבור הוא לקריאה בלבד.
					</Empty>
				</Card>
			)}
			<Card>
				<CardHead title={connections.length ? 'חשבונות בלי חיבור' : 'החשבונות שלי'} />
				{loose.length ? (
					<Rows>
						{loose.map(item => (
							<AccountRow key={item.id} account={item} onOpen={() => setAccount(item)} />
						))}
					</Rows>
				) : (
					<p className="text-mute">מזומן, חיסכון או בנק שאי אפשר לחבר. מעדכנים את היתרה ביד.</p>
				)}
				<Button onClick={() => setAdding(true)} className="mt-3" wide>
					<Plus size={20} aria-hidden="true" />
					להוסיף מזומן או חשבון ידני
				</Button>
			</Card>
			<ConnectBank
				open={connecting !== null}
				onClose={() => {
					setConnecting(null)
					if (connect) router.replace('/settings/accounts', { scroll: false })
				}}
				{...(connecting && connecting !== 'new' ? { connectionId: connecting.id, company: connecting.company } : {})}
			/>
			<Disconnect key={leaving?.id ?? 'none'} connection={leaving} onClose={() => setLeaving(null)} />
			<Sheet open={account !== null} onClose={() => setAccount(null)} title={account?.name ?? ''}>
				{account ? <AccountForm key={account.id} account={account} onClose={() => setAccount(null)} /> : null}
			</Sheet>
			<Sheet open={adding} onClose={() => setAdding(false)} title="חשבון ידני">
				<NewAccount onClose={() => setAdding(false)} />
			</Sheet>
		</>
	)
}
