import { CADENCES, CATEGORIES, type Day, INCOME_KINDS, median, sumOf } from 'core'
import { ChevronRight } from 'lucide-react'
import Link from 'next/link'
import { ACCOUNT_ART, Art, Disc } from '@/components/art'
import { Card, CardHead, Money, Notice, Ring } from '@/components/ui'
import { dayMonth, fullDay, monthYear, plural } from '@/lib/format'
import { AsideSwitch, CancelItem, DeleteItem, FollowBank, SetStatus, ShareSwitch } from './actions'
import { HistoryBars, HistoryList } from './history'
import { EditItem } from './item-form'
import { artOf, countdown, isActive, isLate, isQuestion, type Item, PER_YEAR, planOf, reasonFor } from './model'
import { Stat } from './parts'
import { NotSame, SameActions } from '@/components/transactions/same'

export const ItemPage = ({ item, today, household }: { item: Item; today: Day; household: string | null }) => {
	const income = item.amount > 0
	const active = isActive(item)
	const plan = item.cadence === 'installments' ? planOf(item, today) : null
	const ref = { id: item.id, name: item.name }
	const lastYear = item.charges.filter(c => c.on > `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`)
	const last = item.charges.at(-1)
	const from = item.account ?? (item.typed ? 'נרשם ידנית' : 'לא ידוע')
	return (
		<div className="flex flex-col gap-4">
			<Link
				href="/recurring"
				className="-my-1 inline-flex min-h-11 items-center gap-1 self-start pe-2 font-semibold text-act hover:underline"
			>
				<ChevronRight size={20} aria-hidden="true" />
				תשלומים קבועים
			</Link>
			<header className="flex items-center gap-3">
				<Disc name={artOf(item)} size={58} />
				<div className="min-w-0 flex-1">
					<h1 className="text-[23px] font-bold leading-tight break-words">
						<bdi>{item.name}</bdi>
					</h1>
					<p className="text-[15px] text-mute">
						{income ? (item.incomeKind ? INCOME_KINDS[item.incomeKind] : 'הכנסה') : CATEGORIES[item.category]},{' '}
						{CADENCES[item.cadence]}
					</p>
				</div>
				<EditItem item={item} />
			</header>

			{item.status === 'dismissed' ? (
				<Notice
					title="סומן כלא קבוע"
					action={
						<SetStatus item={ref} status="confirmed" variant="primary" done="חזר לתשלומים הקבועים">
							להחזיר
						</SetStatus>
					}
				>
					הוא לא נספר בתחזית.
				</Notice>
			) : item.status === 'ended' ? (
				<Notice
					title={
						item.endsOn
							? `${income ? 'הסתיים' : plan ? 'הסתיים' : 'סומן שהסתיים'} ב-${fullDay(item.endsOn)}`
							: `לא חייב מאז ${fullDay(item.lastOn)}`
					}
					action={
						// Long silent, it would be marked as over again right away.
						item.decided && item.nextOn >= today && !(plan && plan.left === 0 && item.endsOn === item.lastOn) ? (
							<SetStatus item={ref} status="confirmed" done="חזר לרשימה" variant="primary">
								עדיין פעיל
							</SetStatus>
						) : undefined
					}
				>
					{plan && item.endsOn === item.lastOn
						? 'כל התשלומים שולמו.'
						: income
							? 'אם הכסף ייכנס שוב, זה יחזור לרשימה.'
							: 'אם יגיע חיוב נוסף, הוא יחזור לרשימה לבד.'}
				</Notice>
			) : isQuestion(item) ? (
				<div className="flex flex-col gap-3 rounded-[22px] bg-act-soft p-4">
					<p className="font-bold">זה תשלום קבוע?</p>
					<p className="text-[15.5px]">{reasonFor(item)}</p>
					<div className="flex gap-2">
						<SetStatus item={ref} status="confirmed" variant="primary" icon="check" done="נוסף לתשלומים הקבועים">
							כן, קבוע
						</SetStatus>
						<SetStatus item={ref} status="dismissed" variant="outline" icon="x" done="הבנו, זה לא קבוע">
							לא קבוע
						</SetStatus>
					</div>
				</div>
			) : null}
			{item.same ? (
				<div className="flex flex-col gap-3 rounded-[22px] bg-act-soft p-4">
					<p className="font-bold">זה אותו תשלום?</p>
					<p className="text-[15.5px]">
						{item.same.typed.id === item.id
							? 'בחיובים מהבנק זוהה תשלום קבוע דומה: '
							: 'יש גם תשלום קבוע דומה שנרשם ידנית: '}
						<Link
							href={`/recurring/${(item.same.typed.id === item.id ? item.same.bank : item.same.typed).id}`}
							className="font-semibold text-act hover:underline"
						>
							<bdi>{(item.same.typed.id === item.id ? item.same.bank : item.same.typed).name}</bdi>
						</Link>
						,{' '}
						<Money value={Math.abs((item.same.typed.id === item.id ? item.same.bank : item.same.typed).amount)} exact />
						. עד שתהיה תשובה, שניהם נספרים.
					</p>
					<SameActions kind="recurring" typed={item.same.typed.id} bank={item.same.bank.id} />
				</div>
			) : null}
			{item.replaced ? (
				<Notice tone="good" art="doc" title="התשלום הזה נרשם גם ידנית">
					הרישום <bdi>{item.replaced.name}</bdi> הוא אותו תשלום, ונספר פעם אחת.{' '}
					<NotSame kind="recurring" id={item.replaced.id} />
				</Notice>
			) : null}
			{active && item.cameBack ? (
				<Notice tone="bad" art="warn" title="חזר לחייב">
					{item.cameBack.since
						? `החיוב מ-${fullDay(item.cameBack.on)} הגיע אחרי הפסקה מאז ${fullDay(item.cameBack.since)}.`
						: `זה סומן כמבוטל, ובכל זאת הגיע חיוב ב-${fullDay(item.cameBack.on)}. אפשר לפנות לחברה ולבקש זיכוי.`}
				</Notice>
			) : null}
			{active && item.rise ? (
				<Notice tone="warn" title={`התייקר ב${monthYear(item.rise.on)}`}>
					מ-
					<Money value={-item.rise.from} exact /> ל-
					<Money value={-item.rise.to} exact />. בשנה זה{' '}
					<Money value={(item.rise.from - item.rise.to) * PER_YEAR[item.cadence]} className="font-bold" /> יותר.
				</Notice>
			) : null}
			{item.manual && !item.typed ? (
				<Notice title="הפרטים נקבעו ידנית" action={<FollowBank item={ref} />}>
					{last && Math.abs(last.amount) !== Math.abs(item.amount) ? (
						<>
							בבנק החיוב האחרון היה <Money value={Math.abs(last.amount)} exact />.
						</>
					) : (
						'הסכום והתאריך לא מתעדכנים מהבנק.'
					)}
				</Notice>
			) : null}

			<div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start">
				<div className="flex flex-col gap-4">
					<Card label="הסכום והתאריך הבא">
						<div className="flex items-center justify-between gap-4">
							<p className="min-w-0">
								<span className="block text-sm text-mute">
									{item.variable ? 'בדרך כלל, בערך' : income ? 'נכנס' : 'סכום'}
								</span>
								<Money
									value={Math.abs(item.amount)}
									exact
									className={`text-[32px] font-extrabold leading-tight ${income ? 'text-good' : 'text-act'}`}
								/>
								{item.variable ? (
									<span className="block text-[15px] text-mute">
										נע בין <Money value={item.minAmount} /> ל-
										<Money value={item.maxAmount} />
									</span>
								) : null}
							</p>
							{plan ? (
								<Ring
									percent={(plan.paid / plan.total) * 100}
									color="var(--color-act)"
									size={84}
									stroke={8}
									label={`${plan.paid} מתוך ${plan.total} תשלומים שולמו`}
								>
									<span className="num font-bold">
										{plan.paid}/{plan.total}
									</span>
								</Ring>
							) : null}
						</div>
						{active ? (
							<dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-4">
								<Stat label={isLate(item, today) ? 'היה צפוי ב' : income ? 'הכניסה הבאה' : 'החיוב הבא'}>
									{fullDay(item.nextOn)}
									<span className={`block text-sm font-normal ${isLate(item, today) ? 'text-bad' : 'text-mute'}`}>
										{countdown(item.nextOn, today)}
									</span>
								</Stat>
								{plan ? (
									<Stat label="נגמר">
										{monthYear(plan.endsOn)}
										<span className="block text-sm font-normal text-mute">
											נשארו <Money value={plan.rest} />
										</span>
									</Stat>
								) : (
									<Stat label={item.cadence === 'yearly' ? 'לשים בצד' : 'בשנה'}>
										{item.cadence === 'yearly' && item.perMonth ? (
											<>
												<Money value={item.perMonth} />
												<span className="block text-sm font-normal text-mute">בחודש, כדי שיהיה מוכן</span>
											</>
										) : (
											<Money value={Math.abs(item.amount) * PER_YEAR[item.cadence]} />
										)}
									</Stat>
								)}
								{item.endsOn && !plan ? <Stat label="מסתיים">{fullDay(item.endsOn)}</Stat> : null}
							</dl>
						) : null}
						{plan && active ? (
							<p className="mt-3 text-[15px]">
								אחרי התשלום האחרון מתפנים <Money value={-item.amount} className="font-bold" /> בכל חודש.
							</p>
						) : null}
					</Card>
					<Card>
						<CardHead title={income ? 'כניסות עד היום' : 'חיובים עד היום'}>
							{item.charges.length ? (
								<span className="text-[15px] text-mute">{plural(item.charges.length, 'פעם אחת', 'פעמים')}</span>
							) : null}
						</CardHead>
						{item.charges.length ? (
							<>
								<HistoryBars item={item} />
								{lastYear.length > 1 ? (
									<dl className="my-4 grid grid-cols-2 gap-4">
										<Stat label="ב-12 החודשים האחרונים">
											<Money value={Math.abs(sumOf(lastYear.map(c => c.amount)))} />
										</Stat>
										<Stat label="בפעם רגילה">
											<Money value={Math.round(median(lastYear.map(c => Math.abs(c.amount))))} exact />
										</Stat>
									</dl>
								) : null}
								<HistoryList item={item} />
							</>
						) : (
							<p className="text-mute">
								{item.typed
									? 'אין חיובים בבנק, כי זה נרשם ידנית. אם יגיע חיוב באותו שם הוא יופיע כאן.'
									: 'החיובים כבר לא בהיסטוריה של 14 החודשים האחרונים.'}
							</p>
						)}
					</Card>
				</div>
				<div className="flex flex-col gap-4">
					<Card>
						<CardHead title="פרטים" />
						<dl className="flex flex-col gap-4">
							<Stat label={income ? 'ממי זה מגיע' : 'לאן זה הולך'}>
								<bdi className="break-words">{item.payee ?? item.name}</bdi>
							</Stat>
							<div className="flex items-center gap-3">
								{item.accountKind ? <Art name={ACCOUNT_ART[item.accountKind]} size={30} /> : null}
								<Stat label={income ? 'לאיזה חשבון' : 'מאיפה זה יורד'}>
									{from}{' '}
									{item.accountNumber ? (
										<span className="num text-[15px] font-normal text-mute">{item.accountNumber}</span>
									) : null}
								</Stat>
							</div>
							{item.typed ? null : (
								<Stat label="הפעם הראשונה שראינו">
									{item.firstOn.slice(0, 4) === today.slice(0, 4) ? dayMonth(item.firstOn) : fullDay(item.firstOn)}
								</Stat>
							)}
						</dl>
					</Card>
					{isQuestion(item) ? null : (
						<Card>
							<CardHead title={item.typed ? 'איך זה הגיע לכאן' : 'איך זה זוהה'} />
							<p className="text-[15.5px]">{reasonFor(item)}</p>
						</Card>
					)}
					{active && !income && (household || item.cadence === 'yearly') ? (
						<Card className="flex flex-col divide-y divide-line !py-2">
							{item.cadence === 'yearly' ? <AsideSwitch item={{ ...ref, setAside: item.setAside }} /> : null}
							{household ? <ShareSwitch item={item} household={household} /> : null}
						</Card>
					) : null}
					{(active && !isQuestion(item)) || item.typed ? (
						<Card className="flex flex-col gap-2">
							{active && !isQuestion(item) ? (
								<>
									<CancelItem item={ref} income={income}>
										{income ? 'זה הסתיים' : 'ביטלתי את זה'}
									</CancelItem>
									{item.typed || plan ? null : (
										<SetStatus item={ref} status="dismissed" variant="quiet" size="md" done="הבנו, זה לא קבוע">
											זה לא {income ? 'הכנסה קבועה' : 'תשלום קבוע'}
										</SetStatus>
									)}
								</>
							) : null}
							{item.typed ? <DeleteItem item={ref} /> : null}
						</Card>
					) : null}
				</div>
			</div>
		</div>
	)
}
