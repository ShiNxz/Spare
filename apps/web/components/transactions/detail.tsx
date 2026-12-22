'use client'

import type { Api } from 'backend-api'
import { CADENCES, CATEGORIES, type Day, today } from 'core'
import { ArrowRight, Repeat as RepeatIcon, Send, Trash2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Avatar, Disc } from '@/components/art'
import {
	Button,
	Card,
	CardHead,
	Confirm,
	cx,
	IconButton,
	Money,
	Notice,
	Progress,
	Row,
	Rows,
	Switch,
	TextLink,
} from '@/components/ui'
import { useAct } from '@/lib/client'
import { ago, dayMonth, fullDay, isUnpriced, longDay, monthName, plural, relativeDay } from '@/lib/format'
import {
	CategorySheet,
	EditRow,
	isExact,
	IncomeSheet,
	KindSheet,
	NoteSheet,
	RefundSheet,
	RepeatSheet,
	sharesOf,
	SplitSheet,
} from './edits'
import { filterUrl } from './filter'
import { accountLabel } from './filters'
import { artOf, isMove, labelOf, Original, Tag, TxMoney } from './parts'
import { NotSame, SameActions } from './same'

export type Detail = NonNullable<Awaited<ReturnType<ReturnType<Api['transactions']>['get']>>['data']>
export interface Member {
	id: string
	name: string
	me: boolean
	percent: number
	index: number
}

const KIND_NAMES: Record<Detail['kind'], string> = {
	expense: 'הוצאה',
	income: 'הכנסה',
	transfer: 'העברה בין החשבונות שלי',
	card_payment: 'חיוב של כרטיס אשראי',
	refund: 'החזר על הוצאה',
}
const hour = (at: string) =>
	new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' }).format(
		new Date(at),
	)

const Head = ({ tx }: { tx: Detail }) => (
	<Card className="flex flex-col items-center gap-1 !py-7 text-center">
		<Disc name={artOf(tx)} size={92} />
		<h1 className="mt-2 max-w-full text-[24px] leading-tight font-bold break-words">
			<bdi>{tx.name}</bdi>
		</h1>
		{tx.original && isUnpriced(tx) ? (
			<span className="text-[44px] leading-[1.15] font-bold">
				<Original {...tx.original} />
			</span>
		) : (
			<>
				<TxMoney tx={tx} exact className="text-[44px] leading-[1.15] font-bold" />
				{tx.original ? (
					<p className="text-mute">
						במקור <Original {...tx.original} />
					</p>
				) : null}
			</>
		)}
		<p className="text-mute">
			{relativeDay(tx.on) === dayMonth(tx.on) || relativeDay(tx.on) === fullDay(tx.on)
				? `${longDay(tx.on)}${tx.on.slice(0, 4) === today().slice(0, 4) ? '' : ` ${tx.on.slice(0, 4)}`}`
				: `${relativeDay(tx.on)}, ${dayMonth(tx.on)}`}
		</p>
		{tx.pending || (tx.shared && !tx.matchedTo) || isMove(tx.kind) || isUnpriced(tx) ? (
			<div className="mt-1.5 flex flex-wrap justify-center gap-1.5">
				{isMove(tx.kind) ? <Tag tone="mute">לא נספר</Tag> : null}
				{isUnpriced(tx) ? <Tag tone="warn">עוד לא נספר</Tag> : null}
				{tx.pending ? <Tag tone="warn">עוד לא סופי</Tag> : null}
				{tx.shared && !tx.matchedTo ? <Tag>משותף</Tag> : null}
			</div>
		) : null}
	</Card>
)

const Notes = ({ tx }: { tx: Detail }) => (
	<>
		{tx.kind === 'card_payment' ? (
			<Notice art="card" title="לא נספר בהוצאות">
				הקניות בכרטיס כבר רשומות אחת אחת. ספירה של החיוב הכולל הייתה סופרת אותן פעמיים.
			</Notice>
		) : null}
		{tx.kind === 'transfer' ? (
			<Notice art="swap" title="לא נספר בהוצאות ובהכנסות">
				הכסף עבר בין חשבונות שלך, אז לא יצא ולא נכנס כלום.
			</Notice>
		) : null}
		{tx.pending ? (
			<Notice tone="warn" title="החיוב עוד לא סופי">
				הסכום או התאריך עוד יכולים להשתנות. נעדכן כשהבנק יעדכן.
			</Notice>
		) : null}
		{tx.same ? (
			<div className="flex flex-col gap-3 rounded-[22px] bg-act-soft p-4">
				<p className="font-bold">זה אותו תשלום?</p>
				<p className="text-[15.5px]">
					{tx.same.typed.id === tx.id ? (
						<>
							ב-{dayMonth(tx.same.bank.on)} הגיע מ<bdi>{tx.same.bank.account}</bdi> חיוב של{' '}
							<Money value={Math.abs(tx.same.bank.amount)} exact className="font-semibold" />:{' '}
							<TextLink href={`/transactions/${tx.same.bank.id}`}>
								<bdi>{tx.same.bank.name}</bdi>
							</TextLink>
							.
						</>
					) : (
						<>
							יש גם רישום ידני של <Money value={Math.abs(tx.same.typed.amount)} exact className="font-semibold" />, מ-
							{dayMonth(tx.same.typed.on)}:{' '}
							<TextLink href={`/transactions/${tx.same.typed.id}`}>
								<bdi>{tx.same.typed.name}</bdi>
							</TextLink>
							.
						</>
					)}{' '}
					עד שתהיה תשובה, שניהם נספרים.
				</p>
				<SameActions kind="payment" typed={tx.same.typed.id} bank={tx.same.bank.id} />
			</div>
		) : null}
		{tx.replaced.map(note => (
			<Notice
				key={note.id}
				tone="good"
				art={note.typed ? 'doc' : 'tel'}
				title={note.typed ? 'התשלום הזה נרשם גם ידנית' : 'יש תשלום תואם באייפון'}
			>
				{note.typed ? (
					<>
						הרישום <bdi>{note.name}</bdi> מ-{dayMonth(note.on)} הוא אותו תשלום, ונספר פעם אחת.
					</>
				) : (
					<>
						נרשם ב-Apple Pay ב{dayMonth(note.on)} בשעה <span className="num">{hour(note.at)}</span>, ונספר פעם אחת.
					</>
				)}{' '}
				<NotSame kind="payment" id={note.id} />
			</Notice>
		))}
		{tx.source === 'apple_pay' ? (
			<Notice art="tel" title="נרשם מ-Apple Pay">
				{isUnpriced(tx)
					? 'עוד לא ידוע כמה זה בשקלים, ולכן זה לא נספר בסיכומים, בתקציב ובתחזית. כשהחיוב יגיע מהכרטיס הוא יחליף את הרישום, עם הסכום הנכון.'
					: 'כשהחיוב יגיע מהכרטיס הוא יחליף את הרישום, ושום דבר לא ייספר פעמיים.'}
			</Notice>
		) : null}
	</>
)

/** A note that a charge replaced: everything about the payment is on the charge's page, and is changed there. */
const Attached = ({ tx, charge }: { tx: Detail; charge: string }) => (
	<Notice
		art={tx.source === 'manual' ? 'doc' : 'tel'}
		title={tx.source === 'manual' ? 'התשלום כבר הגיע מהבנק' : 'החיוב מהכרטיס כבר הגיע'}
		action={<TextLink href={`/transactions/${charge}`}>לחיוב</TextLink>}
	>
		{tx.source === 'manual' ? 'הרישום הידני נשמר' : 'הרישום מ-Apple Pay נשמר'}, אבל נספר רק החיוב. הפרטים, השיתוף והשיחה
		נמצאים בחיוב. <NotSame kind="payment" id={tx.id} />
	</Notice>
)

const Details = ({ tx }: { tx: Detail }) => {
	const [sheet, setSheet] = useState<'category' | 'kind' | 'income' | 'note' | 'refund' | null>(null)
	const close = () => setSheet(null)
	const edit = (name: typeof sheet) => (tx.mine ? () => setSheet(name) : undefined)
	const moving = isMove(tx.kind)
	const source = tx.source === 'manual' ? 'נוסף ידנית' : tx.source === 'apple_pay' ? 'Apple Pay' : 'הגיע לבד'
	return (
		<Card className="!py-2">
			<h2 className="sr-only">פרטים</h2>
			<Rows>
				{tx.kind === 'income' ? (
					<EditRow label="סוג ההכנסה" onClick={edit('income')}>
						{labelOf(tx)}
					</EditRow>
				) : moving ? null : (
					<EditRow label="קטגוריה" onClick={edit('category')}>
						{tx.category === 'income' ? 'לבחור קטגוריה' : CATEGORIES[tx.category]}
						{tx.mine && tx.categoryBy === 'auto' ? <Tag tone="mute">זוהה לבד</Tag> : null}
						{tx.mine && tx.categoryBy === 'ai' ? <Tag tone="mute">מנהל הכספים בחר</Tag> : null}
					</EditRow>
				)}
				<EditRow label="סוג" onClick={edit('kind')}>
					{KIND_NAMES[tx.kind]}
				</EditRow>
				{tx.mine || tx.note ? (
					<EditRow label="הערה" onClick={edit('note')}>
						{tx.note ? (
							<bdi className="font-normal break-words whitespace-pre-line">{tx.note}</bdi>
						) : (
							<span className="text-act">להוסיף</span>
						)}
					</EditRow>
				) : null}
				{tx.mine && tx.kind === 'expense' && tx.source !== 'manual' && !isUnpriced(tx) ? (
					<EditRow label="זיכוי" onClick={edit('refund')}>
						{tx.refundExpected ? (
							<span>
								מחכים ל-
								<Money value={tx.refundExpected} exact />
							</span>
						) : (
							<span className="text-act">לעקוב אחרי זיכוי</span>
						)}
					</EditRow>
				) : null}
				<EditRow label={tx.amount > 0 ? 'לאן' : 'מאיפה'}>
					<bdi className="truncate">{accountLabel(tx.account)}</bdi>
				</EditRow>
				{tx.chargedOn !== tx.on ? (
					<EditRow label={tx.chargedOn > today() ? 'יירד בחשבון' : 'ירד בחשבון'}>{fullDay(tx.chargedOn)}</EditRow>
				) : null}
				{tx.installment ? (
					<div className="py-3">
						<div className="mb-2 flex justify-between gap-3">
							<span className="text-mute">תשלומים</span>
							<span className="font-semibold">
								תשלום {tx.installment.number} מתוך {tx.installment.total}
							</span>
						</div>
						<Progress
							percent={(tx.installment.number / tx.installment.total) * 100}
							label={`תשלום ${tx.installment.number} מתוך ${tx.installment.total}`}
						/>
						<p className="mt-2 text-sm text-mute">
							{tx.installment.total > tx.installment.number ? (
								<>
									נשאר עוד {plural(tx.installment.total - tx.installment.number, 'תשלום אחד', 'תשלומים')}, בערך{' '}
									<Money value={-tx.amount * (tx.installment.total - tx.installment.number)} />
								</>
							) : (
								'זה התשלום האחרון'
							)}
						</p>
					</div>
				) : null}
				{tx.memo ? (
					<EditRow label="פירוט מהבנק">
						<bdi className="font-normal break-words">{tx.memo}</bdi>
					</EditRow>
				) : null}
				<EditRow label={tx.mine ? 'איך הגיע לכאן' : 'מי שילם'}>{tx.mine ? source : tx.owner.name}</EditRow>
			</Rows>
			{tx.mine ? (
				<>
					<CategorySheet tx={tx} open={sheet === 'category'} onClose={close} />
					<KindSheet tx={tx} open={sheet === 'kind'} onClose={close} />
					<IncomeSheet tx={tx} open={sheet === 'income'} onClose={close} />
					<NoteSheet tx={tx} open={sheet === 'note'} onClose={close} />
					<RefundSheet tx={tx} open={sheet === 'refund'} onClose={close} />
				</>
			) : null}
		</Card>
	)
}

const Sharing = ({ tx, members: all, home }: { tx: Detail; members: Member[]; home: string }) => {
	const { act, busy } = useAct()
	const [split, setSplit] = useState(false)
	const among = tx.among ?? []
	// Only the people it is really between: not someone who joined, or came back, after it.
	const members = all.filter(m => among.includes(m.id))
	const shares = sharesOf(tx, members)
	return (
		<Card label="שיתוף עם הבית">
			{tx.mine ? (
				<Switch
					checked={tx.shared}
					disabled={busy}
					onChange={shared =>
						act(api => api.transactions({ id: tx.id }).patch({ shared, ...(shared ? {} : { parts: null }) }), {
							done: shared ? `משותף עם ${home}` : 'רק שלך',
						})
					}
					label="הוצאה משותפת"
					hint={tx.shared ? 'כולם בבית רואים אותה' : 'כרגע היא לא מופיעה בבית'}
				/>
			) : (
				<h2 className="text-lg font-bold">איך זה מתחלק</h2>
			)}
			{tx.shared && isUnpriced(tx) ? (
				<p className="border-t border-line pt-3 text-[15px] text-mute">
					החלוקה תופיע כאן, והתשלום יופיע בבית, כשהסכום בשקלים ייוודע.
				</p>
			) : tx.shared && all.length > 1 && !members.length ? (
				<p className="border-t border-line pt-3 text-[15px] text-mute">
					{tx.mine
						? 'התשלום הזה מלפני הכניסה האחרונה שלך לבית, ולכן לא מתחלק.'
						: `התשלום הזה מלפני הכניסה האחרונה של ${tx.owner.name} לבית, ולכן לא מתחלק.`}
				</p>
			) : tx.shared && all.length > 1 && !members.some(m => m.me) ? (
				<p className="border-t border-line pt-3 text-[15px] text-mute">אין לך חלק בתשלום הזה.</p>
			) : tx.shared && all.length > 1 ? (
				<>
					<Rows className="mt-1 border-t border-line">
						{members.map(member => (
							<div key={member.id} className="flex min-h-14 items-center gap-3 py-1.5">
								<Avatar name={member.name} index={member.index} size={38} />
								<span className="min-w-0 flex-1 truncate">
									{member.me ? 'אני' : member.name}
									{member.id === tx.owner.id ? <span className="text-mute">, מי ששילם</span> : null}
								</span>
								<Money value={Math.abs(shares[member.id] ?? 0)} className="font-semibold" />
							</div>
						))}
					</Rows>
					<p className="text-sm text-mute">
						{members.length === 1
							? 'התשלום הזה מלפני הכניסה האחרונה של השאר לבית, ולכן לא מתחלק'
							: isExact(tx)
								? 'חלוקה מיוחדת לתנועה הזאת'
								: 'לפי החלוקה הקבועה של הבית'}
					</p>
					{tx.mine ? (
						<div className="mt-3 flex flex-wrap gap-2">
							{tx.amount < 0 && members.length > 1 ? (
								<Button size="sm" onClick={() => setSplit(true)}>
									לשנות את החלוקה
								</Button>
							) : null}
							{tx.merchant.visits > 1 ? (
								<Button
									size="sm"
									variant="quiet"
									busy={busy}
									onClick={() =>
										act(api => api.transactions({ id: tx.id }).patch({ shared: true, always: true }), {
											done: 'כל התנועות מהעסק הזה משותפות מעכשיו',
										})
									}
								>
									לשתף תמיד מהעסק הזה
								</Button>
							) : null}
						</div>
					) : null}
				</>
			) : tx.shared ? (
				<p className="border-t border-line pt-3 text-[15px] text-mute">
					כרגע אין עוד אנשים בבית. <TextLink href="/house">להזמין</TextLink>
				</p>
			) : null}
			{tx.mine ? <SplitSheet tx={tx} members={members} open={split} onClose={() => setSplit(false)} /> : null}
		</Card>
	)
}

/** The last twelve months here. A tap on a month says its sum. */
const Months = ({ months, current, now }: { months: Detail['merchant']['months']; current: string; now: Day }) => {
	const list = Array.from({ length: 12 }, (_, i) => {
		const index = Number(now.slice(0, 4)) * 12 + Number(now.slice(5, 7)) - 1 - (11 - i)
		const month = `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
		return { month, ...(months.find(m => m.month === month) ?? { amount: 0, visits: 0 }) }
	})
	const [chosen, setChosen] = useState(list.some(m => m.month === current && m.visits) ? current : now.slice(0, 7))
	const top = Math.max(...list.map(m => m.amount), 1)
	const picked = list.find(m => m.month === chosen)
	return (
		<div className="mt-4">
			<p aria-live="polite" className="text-[15px]">
				<span className="text-mute">{monthName(`${chosen}-01`)}: </span>
				{picked?.visits ? (
					<>
						<Money value={picked.amount} className="font-bold" />
						<span className="text-mute">, {plural(picked.visits, 'תנועה אחת', 'תנועות')}</span>
					</>
				) : (
					<span className="text-mute">בלי תנועות</span>
				)}
			</p>
			<div role="group" aria-label="סכום בכל חודש בשנה האחרונה" className="mt-1 flex">
				{list.map(m => (
					<button
						key={m.month}
						type="button"
						aria-pressed={m.month === chosen}
						aria-label={`${monthName(`${m.month}-01`)}, ${m.visits ? plural(m.visits, 'תנועה אחת', 'תנועות') : 'בלי תנועות'}`}
						onClick={() => setChosen(m.month)}
						className="group flex min-w-0 flex-1 flex-col items-center gap-1 rounded-lg"
					>
						<span className="flex h-[92px] w-full items-end justify-center">
							<span
								className={cx(
									'w-[62%] max-w-6 rounded-t-md rounded-b-[3px] transition-colors',
									!m.visits ? 'bg-track' : m.month === chosen ? 'bg-act' : 'bg-act-pale group-hover:bg-act-mid',
								)}
								style={{ height: m.visits ? `${Math.max(7, (m.amount / top) * 100)}%` : 3 }}
							/>
						</span>
						<span className={cx('num text-[12px]', m.month === chosen ? 'font-bold text-act' : 'text-mute')}>
							{Number(m.month.slice(5))}
						</span>
					</button>
				))}
			</div>
		</div>
	)
}

const Merchant = ({ tx }: { tx: Detail }) => {
	const { visits, total, usual, recent, months } = tx.merchant
	if (!visits) return null
	const link = <TextLink href={filterUrl({ merchant: tx.merchantKey })}>לכל התנועות</TextLink>
	const title = tx.amount > 0 ? 'מה שהגיע מכאן' : 'מה שהיה כאן'
	if (visits === 1 && !recent.length)
		return (
			<Card>
				<CardHead title={title} />
				<p className="text-mute">זו התנועה היחידה מכאן בשנה האחרונה.</p>
			</Card>
		)
	const more = Math.abs(tx.amount) - usual
	return (
		<Card>
			<CardHead title={title}>{link}</CardHead>
			<dl className="grid grid-cols-3 gap-2 text-center">
				{[
					{ label: 'תנועות בשנה', value: <span className="num">{visits}</span> },
					{ label: 'סכום רגיל', value: <Money value={Math.round(usual)} /> },
					{ label: 'סך הכול', value: <Money value={Math.abs(total)} /> },
				].map(item => (
					<div key={item.label} className="flex flex-col-reverse rounded-2xl bg-bg px-1 py-3">
						<dt className="text-[13px] text-mute">{item.label}</dt>
						<dd className="text-lg font-bold">{item.value}</dd>
					</div>
				))}
			</dl>
			{visits > 3 && usual > 0 && !isUnpriced(tx) && Math.abs(more) >= usual * 0.25 ? (
				<p className="mt-3 text-[15px]">
					הפעם זה היה <Money value={Math.abs(Math.round(more))} className="font-semibold" />{' '}
					{more > 0 ? 'יותר מהרגיל' : 'פחות מהרגיל'}.
				</p>
			) : null}
			<Months months={months} current={tx.on.slice(0, 7)} now={today()} />
			<Rows className="mt-3 border-t border-line">
				{recent.slice(0, 4).map(other => (
					<div key={other.id}>
						<Row
							href={`/transactions/${other.id}`}
							title={<span className="font-normal">{relativeDay(other.on)}</span>}
							end={<TxMoney tx={other} exact className="font-semibold" />}
						/>
					</div>
				))}
			</Rows>
		</Card>
	)
}

const Regular = ({ tx }: { tx: Detail }) => {
	const [open, setOpen] = useState(false)
	if (!tx.mine || isMove(tx.kind) || tx.kind === 'refund' || isUnpriced(tx)) return null
	const item = tx.recurring
	if (item)
		return (
			<Card>
				<CardHead title={tx.amount > 0 ? 'הכנסה קבועה' : 'תשלום קבוע'}>
					<TextLink href="/recurring">לקבועים</TextLink>
				</CardHead>
				<Row
					href={`/recurring/${item.id}`}
					start={<Disc name={artOf(tx)} />}
					title={<bdi>{item.name}</bdi>}
					sub={`${CADENCES[item.cadence]}, הבא ${relativeDay(item.nextOn)}`}
					end={<Money value={Math.abs(item.amount)} className="font-bold" />}
				/>
			</Card>
		)
	if (tx.installment) return null
	return (
		<Card className="flex items-center gap-3">
			<RepeatIcon size={22} aria-hidden="true" className="shrink-0 text-act" />
			<p className="min-w-0 flex-1 text-[15px]">
				<span className="block font-semibold">זה חוזר בקביעות?</span>
				<span className="text-mute">אז נחשב אותו מראש בתחזית</span>
			</p>
			<Button size="sm" onClick={() => setOpen(true)}>
				להוסיף
			</Button>
			<RepeatSheet tx={tx} open={open} onClose={() => setOpen(false)} />
		</Card>
	)
}

const Comments = ({ tx, members }: { tx: Detail; members: Member[] }) => {
	const { act, busy } = useAct()
	const [text, setText] = useState('')
	const [removing, setRemoving] = useState<string | null>(null)
	const send = async () => {
		if (!text.trim() || busy) return
		if (await act(api => api.transactions({ id: tx.id }).comments.post({ text: text.trim() }))) setText('')
	}
	return (
		<Card>
			<CardHead title="שיחה על התנועה" />
			{tx.comments.length ? (
				<ul className="mb-4 flex flex-col gap-3">
					{tx.comments.map(comment => (
						<li key={comment.id} className="flex items-start gap-2.5">
							<Avatar
								name={comment.name}
								index={members.find(m => (comment.me ? m.me : m.name === comment.name))?.index}
								size={36}
							/>
							<div className={cx('min-w-0 flex-1 rounded-[20px] px-3.5 py-2.5', comment.me ? 'bg-act-soft' : 'bg-bg')}>
								<p className="flex items-baseline gap-2 text-[13.5px]">
									<strong>{comment.me ? 'אני' : comment.name}</strong>
									<span suppressHydrationWarning className="text-mute">
										{ago(comment.at)}
									</span>
								</p>
								<p className="break-words whitespace-pre-line">
									<bdi>{comment.text}</bdi>
								</p>
							</div>
							{comment.me ? (
								<button
									type="button"
									aria-label="למחוק את ההודעה"
									onClick={() => setRemoving(comment.id)}
									className="-ms-1 flex size-11 shrink-0 items-center justify-center rounded-full text-mute hover:bg-bg hover:text-bad"
								>
									<Trash2 size={17} />
								</button>
							) : null}
						</li>
					))}
				</ul>
			) : (
				<p className="mb-3 text-[15px] text-mute">שאלה או הסבר לשאר הבית. מי שכבר בשיחה יקבל התראה.</p>
			)}
			<form
				className="flex items-end gap-2"
				onSubmit={event => {
					event.preventDefault()
					void send()
				}}
			>
				<textarea
					aria-label="הודעה חדשה"
					rows={1}
					maxLength={500}
					placeholder="לכתוב הודעה"
					value={text}
					onChange={event => setText(event.target.value)}
					className="field-sizing-content max-h-40 min-h-[50px] min-w-0 flex-1 resize-none rounded-[20px] border-2 border-act-pale bg-white px-4 py-2.5 outline-none focus:border-act"
				/>
				<IconButton
					type="submit"
					label="לשלוח"
					disabled={!text.trim() || busy}
					className="!size-[50px] !bg-act !text-white hover:!bg-act-deep"
				>
					<Send size={20} className="-scale-x-100" />
				</IconButton>
			</form>
			<Confirm
				open={removing !== null}
				onClose={() => setRemoving(null)}
				title="למחוק את ההודעה?"
				yes="למחוק"
				danger
				busy={busy}
				onYes={async () => {
					if (!removing) return
					const commentId = removing
					if (
						await act(api => api.transactions({ id: tx.id }).comments({ commentId }).delete(), { done: 'ההודעה נמחקה' })
					)
						setRemoving(null)
				}}
			/>
		</Card>
	)
}

const Remove = ({ tx }: { tx: Detail }) => {
	const router = useRouter()
	const { act, busy } = useAct()
	const [open, setOpen] = useState(false)
	return (
		<>
			<Button variant="dangerSoft" onClick={() => setOpen(true)} className="w-full">
				<Trash2 size={19} aria-hidden="true" />
				למחוק את התנועה
			</Button>
			<Confirm
				open={open}
				onClose={() => setOpen(false)}
				title="למחוק את התנועה?"
				yes="למחוק"
				danger
				busy={busy}
				onYes={async () => {
					// Not refreshed here: this page's own data is gone.
					const done = await act(api => api.transactions({ id: tx.id }).delete(), {
						done: 'התנועה נמחקה',
						refresh: false,
					})
					if (!done) return
					router.replace('/transactions')
					router.refresh()
				}}
			>
				היא תרד מהסיכומים ומהתקציב, ואי אפשר לשחזר אותה.
			</Confirm>
		</>
	)
}

export const TransactionDetail = ({
	tx,
	household,
}: {
	tx: Detail
	household: { name: string; members: Member[] } | null
}) => {
	const router = useRouter()
	const spend = tx.kind === 'expense' || tx.kind === 'refund'
	const members = household?.members ?? []
	return (
		<>
			<button
				type="button"
				// Back to the list as it was, filters and place included; a page opened from a notification has no list behind it.
				onClick={() => (window.history.length > 1 ? router.back() : router.push('/transactions'))}
				className="-ms-1 mb-2 inline-flex min-h-11 items-center gap-1.5 rounded-xl px-1 font-semibold text-act hover:underline"
			>
				<ArrowRight size={20} aria-hidden="true" />
				חזרה
			</button>
			<div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-6">
				<div className="flex min-w-0 flex-col gap-4">
					<Head tx={tx} />
					{tx.matchedTo ? (
						<Attached tx={tx} charge={tx.matchedTo} />
					) : (
						<>
							<Notes tx={tx} />
							<Details tx={tx} />
						</>
					)}
				</div>
				{tx.matchedTo ? null : (
					<div className="flex min-w-0 flex-col gap-4">
						{household && spend ? <Sharing tx={tx} members={members} home={household.name} /> : null}
						{tx.mine ? <Merchant tx={tx} /> : null}
						<Regular tx={tx} />
						{(household && tx.shared) || tx.comments.length || !tx.mine ? <Comments tx={tx} members={members} /> : null}
						{tx.mine && (tx.source === 'manual' || tx.source === 'apple_pay') ? <Remove tx={tx} /> : null}
					</div>
				)}
			</div>
		</>
	)
}
