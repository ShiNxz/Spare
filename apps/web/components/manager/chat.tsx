'use client'

import { type Category, CATEGORIES } from 'core'
import { ArrowUp, RotateCcw, SlidersHorizontal, SquarePen, Trash2 } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Art, type ArtName, CATEGORY_ART, Disc } from '@/components/art'
import { Button, Card, CardHead, Confirm, cx, IconButton, Money, PageHead, Sheet, Spinner } from '@/components/ui'
import { aiBudgetText, clientApi, errorCode, errorReason, errorText, useAct } from '@/lib/client'
import { ago, plural } from '@/lib/format'
import { NOT_SENT, SENT } from './consent'
import { RichText } from './rich-text'

export interface Change {
	id: string
	after: string
	tool: string
	name: string | null
	category: string | null
	amount: number | null
}
export interface Conversation {
	messages: { id: string; role: 'user' | 'assistant'; text: string }[]
	changes: Change[]
	waiting: boolean
	question: string | null
	error: string | null
	errorReason: string | null
	errorRetryAt: string | null
}
export interface Finding {
	id: string
	title: string
	body: string
	read: boolean
	at: string
}

const SUGGESTED: [ArtName, string][] = [
	['pig', 'כמה יישאר לי בסוף החודש?'],
	['tv', 'אילו מנויים אפשר לבטל?'],
	['cart', 'על מה הוצאתי יותר מהרגיל החודש?'],
	['doc', 'אילו תשלומים שנתיים מתקרבים?'],
	['plane', 'כמה אפשר לשים בצד כל חודש לחופשה?'],
	['bolt', 'מה התייקר בחצי השנה האחרונה?'],
]

/** A change it made, as a card that leads to the thing itself. */
const ChangeCard = ({ change }: { change: Change }) => {
	const category = change.category && change.category in CATEGORIES ? (change.category as Category) : null
	const money = change.amount ? <Money value={Math.abs(change.amount)} exact className="font-bold" /> : null
	const known: Record<string, { art: ArtName; title: string; sub: ReactNode; end?: ReactNode; href: string }> = {
		create_goal: { art: 'pig', title: 'נוצר יעד', sub: change.name, end: money, href: '/goals' },
		record_goal_deposit: {
			art: 'coins',
			title: (change.amount ?? 0) < 0 ? 'נרשמה הוצאה מהיעד' : 'נרשם חיסכון ליעד',
			sub: 'הכסף עצמו לא זז',
			end: money,
			href: '/goals',
		},
		set_budget: {
			art: category ? CATEGORY_ART[category] : 'coins',
			title: change.amount === 0 ? 'התקציב הוסר' : 'נקבע תקציב חודשי',
			sub: category ? CATEGORIES[category] : null,
			end: money,
			href: '/budgets',
		},
		set_category: {
			art: category ? CATEGORY_ART[category] : 'box',
			title: 'הקטגוריה שונתה',
			sub: category ? `ל${CATEGORIES[category]}` : null,
			href: category ? `/transactions?category=${category}` : '/transactions',
		},
		classify_income: { art: 'case', title: 'ההכנסה סווגה', sub: change.name, href: '/transactions?show=income' },
		decide_recurring: { art: 'swap', title: 'תשלום קבוע סומן', sub: change.name, href: '/recurring' },
		add_recurring: {
			art: category ? CATEGORY_ART[category] : 'swap',
			title: (change.amount ?? 0) > 0 ? 'נוספה הכנסה קבועה' : 'נוסף תשלום קבוע',
			sub: change.name,
			end: money,
			href: '/recurring',
		},
		add_cash: {
			art: category ? CATEGORY_ART[category] : 'coins',
			title: (change.amount ?? 0) > 0 ? 'נרשמה הכנסה' : 'נרשמה הוצאה',
			sub: change.name,
			end: money,
			href: '/transactions',
		},
		add_to_shopping_list: { art: 'cart', title: 'נוסף לרשימת הקניות', sub: change.name, href: '/shopping' },
	}
	const view = known[change.tool]
	if (!view) return null
	return (
		<Link
			href={view.href}
			className="flex min-h-16 items-center gap-3 rounded-[20px] bg-white px-3.5 py-2.5 shadow-[inset_0_0_0_2px_var(--color-good-soft)] transition-colors hover:bg-good-soft"
		>
			<Disc name={view.art} size={42} />
			<span className="min-w-0 flex-1">
				<span className="block text-sm font-medium text-good">{view.title}</span>
				{view.sub ? <span className="block truncate font-semibold">{view.sub}</span> : null}
			</span>
			{view.end}
		</Link>
	)
}

const Mine = ({ text }: { text: string }) => (
	<div className="max-w-[85%] self-start rounded-[22px] rounded-ss-md bg-act px-4 py-3 whitespace-pre-wrap text-white break-words">
		<span className="sr-only">שאלת: </span>
		{text}
	</div>
)
const Theirs = ({ children }: { children: ReactNode }) => (
	<div className="flex max-w-[94%] items-start gap-2.5 self-stretch">
		<span className="mt-1 flex size-9 shrink-0 items-center justify-center rounded-full bg-act-soft">
			<Art name="spark" size={24} />
		</span>
		<div className="card min-w-0 rounded-ss-md! px-4 py-3">{children}</div>
	</div>
)

const Waiting = () => {
	const [seconds, setSeconds] = useState(0)
	useEffect(() => {
		const timer = setInterval(() => setSeconds(s => s + 1), 1_000)
		return () => clearInterval(timer)
	}, [])
	return (
		<Theirs>
			<p className="flex items-center gap-2.5 text-mute">
				<Spinner size={18} />
				{seconds < 6
					? 'קורא את השאלה'
					: seconds < 25
						? 'עובר על הנתונים'
						: 'עוד עובד. אפשר לצאת ולחזור, התשובה תחכה כאן'}
			</p>
		</Theirs>
	)
}

/** An error is a code of ours, or already a sentence (when Claude declined to answer). */
const problemText = ({ error, errorReason, errorRetryAt }: Conversation) => {
	if (errorReason === 'ai_budget') return aiBudgetText(errorRetryAt)
	return error && /^[A-Z_]+$/.test(error) ? errorText({ value: { error: { code: error } } }) : error
}

const Findings = ({ findings }: { findings: Finding[] }) => (
	<Card>
		<CardHead title="מה נמצא לאחרונה" />
		{findings.length ? (
			<ul className="divide-y divide-line">
				{findings.map(finding => (
					<li key={finding.id} className="py-3 first:pt-0 last:pb-0">
						<div className="flex items-baseline justify-between gap-3">
							<h3 className="font-semibold">
								<RichText text={finding.title} />
							</h3>
							<span suppressHydrationWarning className="shrink-0 text-[13px] text-mute">
								{ago(finding.at)}
							</span>
						</div>
						<div className="mt-1 text-[15px] text-mute">
							<RichText text={finding.body} />
						</div>
					</li>
				))}
			</ul>
		) : (
			<p className="text-[15px] text-mute">
				עוד אין ממצאים. המעבר על התנועות קורה פעם ביומיים, ורוב הפעמים אין מה להגיד. נתוני הדגמה לא נבדקים.
			</p>
		)}
	</Card>
)

const Controls = ({ onCleared }: { onCleared: () => void }) => {
	const { act, busy } = useAct()
	const [asking, setAsking] = useState<'off' | 'clear' | null>(null)
	return (
		<Card>
			<CardHead title="פרטיות ושליטה" />
			<p className="text-[15px] text-mute">
				כדי לענות ולבדוק פעם ביומיים, נתונים מכאן נשלחים ל-Anthropic ונשמרים שם בדרך כלל עד 30 יום.
			</p>
			<details className="mt-2 text-[15px]">
				<summary className="flex min-h-11 cursor-pointer items-center font-semibold text-act">
					מה בדיוק נשלח ומה לא
				</summary>
				<p className="font-semibold">נשלח</p>
				<ul className="mb-3 flex list-disc flex-col gap-1 ps-5 marker:text-act-mid">
					{SENT.map(line => (
						<li key={line}>{line}</li>
					))}
				</ul>
				<p className="font-semibold">לא נשלח</p>
				<ul className="flex list-disc flex-col gap-1 ps-5 marker:text-act-mid">
					{NOT_SENT.map(line => (
						<li key={line}>{line}</li>
					))}
				</ul>
			</details>
			<p className="mt-2 text-[15px] text-mute">שם של תנועה נשלח כמו שהבנק כתב אותו, עם כל מה שמופיע בו.</p>
			<div className="mt-3 flex flex-wrap gap-2">
				<Button size="sm" className="min-h-11" onClick={() => setAsking('clear')}>
					<Trash2 size={18} aria-hidden="true" />
					למחוק את השיחות
				</Button>
				<Button size="sm" variant="dangerSoft" className="min-h-11" onClick={() => setAsking('off')}>
					לכבות
				</Button>
			</div>
			<Confirm
				open={asking === 'off'}
				onClose={() => setAsking(null)}
				title="לכבות את מנהל הכספים?"
				yes="לכבות"
				busy={busy}
				onYes={() => void act(api => api.me.patch({ aiEnabled: false }), { done: 'מנהל הכספים כבוי' })}
			>
				מעכשיו שום דבר לא יישלח ל-Anthropic. היעדים והתקציבים שהוא יצר נשארים, והשיחות נשמרות כאן עד שמוחקים אותן.
			</Confirm>
			<Confirm
				open={asking === 'clear'}
				onClose={() => setAsking(null)}
				title="למחוק את כל השיחות?"
				yes="למחוק"
				danger
				busy={busy}
				onYes={async () => {
					if (!(await act(api => api.ai.delete(), { done: 'השיחות נמחקו' }))) return
					setAsking(null)
					onCleared()
				}}
			>
				הן נמחקות מהשרת הזה מיד. העותק אצל Anthropic נמחק שם בדרך כלל תוך 30 יום. שינויים שנעשו באפליקציה נשארים.
			</Confirm>
		</Card>
	)
}

const EMPTY: Conversation = {
	messages: [],
	changes: [],
	waiting: false,
	question: null,
	error: null,
	errorReason: null,
	errorRetryAt: null,
}

export const ManagerChat = ({
	initial,
	findings,
	name,
}: {
	initial: Conversation
	findings: Finding[]
	name: string
}) => {
	const router = useRouter()
	const [talk, setTalk] = useState(initial)
	const [text, setText] = useState('')
	/** The next question starts a new conversation. */
	const [fresh, setFresh] = useState(false)
	const [sending, setSending] = useState(false)
	const [lost, setLost] = useState<string | null>(null)
	const [side, setSide] = useState(false)
	const field = useRef<HTMLTextAreaElement>(null)
	const end = useRef<HTMLDivElement>(null)
	const { waiting } = talk
	const count = talk.messages.length

	const read = useCallback(async () => {
		const res = await clientApi()
			.ai.get()
			.catch(() => null)
		if (res?.data) setTalk(res.data)
		return res?.data ?? null
	}, [])
	useEffect(() => {
		if (!waiting) return
		let stopped = false
		let timer: ReturnType<typeof setTimeout>
		const next = async () => {
			const now = document.visibilityState === 'visible' ? await read() : null
			if (stopped) return
			// Goals, budgets and the bell may have changed with the answer.
			if (now && !now.waiting) return router.refresh()
			timer = setTimeout(next, 2_000)
		}
		timer = setTimeout(next, 1_500)
		return () => {
			stopped = true
			clearTimeout(timer)
		}
	}, [waiting, read, router])
	// The newest message in view, but the page stays at its top while there is no conversation.
	useEffect(() => {
		if (count || waiting) end.current?.scrollIntoView({ block: 'end' })
	}, [count, waiting])

	const ask = async (raw: string) => {
		const question = raw.trim()
		if (!question || waiting || sending) return
		setSending(true)
		try {
			const res = await clientApi().ai.ask.post({ question, ...(fresh ? { fresh: true } : {}) })
			if (res.error) {
				toast.error(
					errorCode(res.error) === 'CONFLICT'
						? 'עוד עונים על השאלה הקודמת'
						: errorCode(res.error) === 'RATE_LIMITED' && !errorReason(res.error)
							? 'הגענו ל-60 שאלות בשעה. אפשר להמשיך בעוד קצת'
							: errorText(res.error),
				)
				return
			}
			setText('')
			setLost(question)
			setTalk(now => ({
				...(fresh ? EMPTY : now),
				waiting: true,
				question,
				error: null,
				errorReason: null,
				errorRetryAt: null,
			}))
			setFresh(false)
		} catch {
			toast.error('אין חיבור לשרת. אפשר לנסות שוב')
		} finally {
			setSending(false)
		}
	}
	const shown = fresh ? EMPTY : talk
	const empty = !shown.messages.length && !shown.waiting && !shown.error
	const changesOf = (id: string) => shown.changes.filter(change => change.after === id)
	const questions = shown.messages.filter(m => m.role === 'user')
	const unread = findings.filter(f => !f.read).length

	return (
		<div className="flex flex-col gap-4">
			<PageHead title="מנהל הכספים">
				{empty ? null : (
					<IconButton
						label="שיחה חדשה"
						disabled={waiting}
						onClick={() => {
							setFresh(true)
							field.current?.focus()
						}}
					>
						<SquarePen size={21} />
					</IconButton>
				)}
				<IconButton
					label={unread ? `ממצאים והגדרות, ${plural(unread, 'ממצא חדש אחד', 'ממצאים חדשים')}` : 'ממצאים והגדרות'}
					aria-haspopup="dialog"
					onClick={() => setSide(true)}
					className="relative lg:hidden"
				>
					<SlidersHorizontal size={21} />
					{unread ? <span className="absolute top-0.5 left-0.5 size-3 rounded-full bg-bad-fill" /> : null}
				</IconButton>
			</PageHead>
			<div className="lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-6">
				<section aria-label="שיחה" className="flex min-h-[calc(100dvh-13.5rem)] flex-col lg:min-h-[calc(100dvh-9rem)]">
					<div role="log" aria-live="polite" aria-busy={waiting} className="flex flex-1 flex-col gap-3.5 pb-4">
						{empty ? (
							<div className="my-auto flex flex-col items-center gap-5 py-2 text-center">
								<span className="flex size-24 items-center justify-center rounded-full bg-act-soft">
									<Art name="spark" size={58} />
								</span>
								<div>
									<p className="text-xl font-bold">{name ? `היי ${name}, מה בודקים?` : 'מה בודקים?'}</p>
									<p className="mt-1 text-mute">אפשר לשאול, או לבקש שינוי בתקציב, ביעד או בקטגוריה</p>
								</div>
								<ul className="grid w-full max-w-2xl gap-2.5 sm:grid-cols-2">
									{SUGGESTED.map(([art, question], i) => (
										<li key={question} className={cx(i > 3 && 'hidden sm:block')}>
											<button
												type="button"
												disabled={sending}
												onClick={() => void ask(question)}
												className="card flex min-h-16 w-full items-center gap-3 rounded-[20px]! px-3.5 py-2.5 text-start font-medium transition-colors hover:bg-act-soft"
											>
												<Disc name={art} size={40} />
												{question}
											</button>
										</li>
									))}
								</ul>
							</div>
						) : null}
						{shown.messages.map((message, i) => {
							const nextIsQuestion = shown.messages[i + 1]?.role !== 'assistant'
							const asked = questions.findLast(q => shown.messages.indexOf(q) <= i)
							const changes =
								nextIsQuestion && asked && (message.role === 'assistant' || !waiting) ? changesOf(asked.id) : []
							return (
								<div key={message.id} className="flex flex-col gap-2.5">
									{message.role === 'user' ? (
										<Mine text={message.text} />
									) : (
										<Theirs>
											<span className="sr-only">מנהל הכספים: </span>
											<RichText text={message.text} />
										</Theirs>
									)}
									{changes.length ? (
										<div className="ms-[46px] flex max-w-md flex-col gap-2">
											{changes.map(change => (
												<ChangeCard key={change.id} change={change} />
											))}
										</div>
									) : null}
								</div>
							)
						})}
						{shown.question ? <Mine text={shown.question} /> : null}
						{shown.waiting ? <Waiting /> : null}
						{shown.error && !shown.waiting ? (
							<>
								{lost && questions.at(-1)?.text !== lost ? <Mine text={lost} /> : null}
								<div role="alert" className="flex flex-wrap items-center gap-3 rounded-[22px] bg-bad-soft px-4 py-3">
									<p className="min-w-0 flex-1">{problemText(shown)}</p>
									{lost && !shown.errorReason && shown.error !== 'AI_OFF' ? (
										<Button size="sm" variant="outline" className="min-h-11" onClick={() => void ask(lost)}>
											<RotateCcw size={17} aria-hidden="true" />
											לשאול שוב
										</Button>
									) : null}
								</div>
							</>
						) : null}
						<div ref={end} className="scroll-mb-[210px] lg:scroll-mb-28" />
					</div>
					{/* The strip under it hides what scrolls between the field and the phone's tabs. */}
					<div className="sticky bottom-[84px] -mx-[18px] bg-bg px-[18px] pt-2 pb-3 after:absolute after:inset-x-0 after:top-full after:h-20 after:bg-bg lg:after:hidden lg:bottom-0 lg:mx-0 lg:px-0 lg:pb-4">
						<form
							onSubmit={event => {
								event.preventDefault()
								void ask(text)
							}}
							className="flex items-end gap-2 rounded-[26px] bg-white p-1.5 ps-4 shadow-[inset_0_0_0_2px_var(--color-act-pale)] focus-within:shadow-[inset_0_0_0_2px_var(--color-act)]"
						>
							<textarea
								ref={field}
								aria-label="שאלה למנהל הכספים"
								placeholder="לשאול על הכסף שלך"
								rows={1}
								maxLength={2000}
								value={text}
								onChange={event => setText(event.target.value)}
								onKeyDown={event => {
									if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
									// On a phone Enter is a new line: there is no Shift to add one with.
									if (window.matchMedia('(pointer: coarse)').matches) return
									event.preventDefault()
									void ask(text)
								}}
								className="field-sizing-content max-h-40 min-h-11 flex-1 resize-none bg-transparent py-2.5 outline-none placeholder:text-mute"
							/>
							<button
								type="submit"
								aria-label="לשלוח"
								disabled={!text.trim() || waiting || sending}
								className={cx(
									'flex size-11 shrink-0 items-center justify-center rounded-full bg-act text-white transition-colors hover:bg-act-deep',
									'disabled:cursor-not-allowed disabled:bg-track disabled:text-mute',
								)}
							>
								{sending ? <Spinner size={20} /> : <ArrowUp size={22} strokeWidth={2.5} />}
							</button>
						</form>
						<p className="mt-1.5 text-center text-[13px] text-mute">
							יכול לטעות, ולא יועץ פיננסי מורשה. כדאי לבדוק לפני שמחליטים.
						</p>
					</div>
				</section>
				<div className="sticky top-7 hidden flex-col gap-4 lg:flex">
					<Findings findings={findings} />
					<Controls onCleared={() => setTalk(EMPTY)} />
				</div>
			</div>
			<Sheet open={side} onClose={() => setSide(false)} title="ממצאים והגדרות">
				<div className="flex flex-col gap-2 [&>.card]:px-0 [&>.card]:shadow-none">
					<Findings findings={findings} />
					<Controls
						onCleared={() => {
							setTalk(EMPTY)
							setSide(false)
						}}
					/>
				</div>
			</Sheet>
		</div>
	)
}
