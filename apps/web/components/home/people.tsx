import { Art, type ArtName, Avatar, Disc } from '@/components/art'
import { ButtonLink, Card, CardHead, Money, Ring, Row, Rows, TextLink } from '@/components/ui'
import { monthYear } from '@/lib/format'
import type { Goal, Household } from './types'

export const HouseholdCard = ({ house }: { house: Household }) => {
	if (!house)
		return (
			<Card className="!py-2">
				<Row
					href="/house"
					start={<Disc name="home" />}
					title="מנהלים כסף יחד?"
					sub="אפשר לפתוח בית משותף ולראות מי חייב למי"
				/>
			</Card>
		)
	const me = house.members.find(m => m.me)
	const name = (id: string) => house.members.find(m => m.id === id)?.name || 'מי שגר איתך'
	const mine = house.transfers.filter(t => t.from === me?.id || t.to === me?.id)
	return (
		<Card>
			<CardHead title={house.name}>
				<TextLink href="/house">לבית</TextLink>
			</CardHead>
			<div className="flex items-center gap-3">
				<span className="flex shrink-0">
					{house.members.slice(0, 3).map((m, i) => (
						<span key={m.id} className={i ? '-ms-3' : ''}>
							<Avatar name={m.name || 'חבר בית'} index={i < 2 ? i : undefined} size={44} />
						</span>
					))}
				</span>
				<div className="min-w-0 flex-1">
					{house.members.length < 2 ? (
						<p>עוד לא הצטרף אף אחד. אפשר לשלוח הזמנה מעמוד הבית.</p>
					) : mine.length ? (
						mine.map(t => (
							<p key={t.from + t.to} className="font-semibold">
								{t.from === me?.id ? (
									<>
										להעביר ל<bdi>{name(t.to)}</bdi> <Money value={t.amount} className="text-bad" />
									</>
								) : (
									<>
										מגיע לך מ<bdi>{name(t.from)}</bdi> <Money value={t.amount} className="text-good" />
									</>
								)}
							</p>
						))
					) : (
						<p className="font-semibold">הכול מאוזן, אף אחד לא חייב</p>
					)}
					{house.members.length > 1 ? (
						<p className="text-sm text-mute">
							יצאו יחד החודש <Money value={house.spent} />
						</p>
					) : null}
				</div>
			</div>
		</Card>
	)
}

const GOAL_ART: Record<string, ArtName> = {
	plane: 'plane',
	car: 'car',
	home: 'home',
	gift: 'gift',
	laptop: 'laptop',
	bear: 'bear',
	pig: 'pig',
	heart: 'heart',
	tv: 'tv',
	gym: 'gym',
	tel: 'tel',
	shirt: 'shirt',
	umb: 'umb',
	coins: 'coins',
	case: 'case',
	cup: 'cup',
	box: 'box',
	spark: 'spark',
}

export const Goals = ({ goals }: { goals: Goal[] }) => (
	<Card>
		<CardHead title="יעדים">
			<TextLink href="/goals">{goals.length ? 'לכולם' : 'לעמוד היעדים'}</TextLink>
		</CardHead>
		{goals.length ? (
			<Rows>
				{goals.slice(0, 3).map(goal => {
					const percent = goal.target > 0 ? (goal.saved / goal.target) * 100 : 0
					return (
						<Row
							key={goal.id}
							href="/goals"
							start={
								<Ring
									percent={percent}
									size={54}
									stroke={5}
									color="var(--color-act)"
									label={`${goal.name}: ${Math.round(percent)} אחוז`}
								>
									<Art name={goal.kind === 'emergency' ? 'umb' : (GOAL_ART[goal.icon] ?? 'pig')} size={26} />
								</Ring>
							}
							title={<bdi>{goal.name}</bdi>}
							sub={
								goal.plan.rest === 0
									? 'הסכום הושלם'
									: goal.plan.readyOn
										? `בקצב הזה: ${monthYear(goal.plan.readyOn)}`
										: goal.monthly > 0
											? 'בקצב הזה יידרשו יותר ממאה שנים'
											: 'עוד לא נקבע כמה לשים בחודש'
							}
							end={
								<>
									<Money value={goal.saved} className="block font-bold" />
									<span className="block text-[13.5px] text-mute">
										מתוך <Money value={goal.target} />
									</span>
								</>
							}
						/>
					)
				})}
			</Rows>
		) : (
			<div className="flex items-center gap-3">
				<Disc name="pig" />
				<p className="flex-1 text-[15px] text-mute">חופשה, רכב או כרית ביטחון: כמה לשים בצד ומתי זה יהיה מוכן.</p>
				<ButtonLink href="/goals" size="sm">
					להוסיף יעד
				</ButtonLink>
			</div>
		)}
	</Card>
)
