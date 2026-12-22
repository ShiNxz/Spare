import type { Metadata } from 'next'
import { Art, type ArtName } from '@/components/art'
import { artFor } from '@/components/groups/expenses-art'
import { NewGroup } from '@/components/groups/new-group'
import { Card, Money, PageHead, Row, Rows } from '@/components/ui'
import { Disc } from '@/components/art'
import { plural } from '@/lib/format'
import { must, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'קבוצות' }

const STEPS: { art: ArtName; title: string; text: string }[] = [
	{ art: 'bear', title: 'מוסיפים אנשים', text: 'מספיק לכתוב שמות. אף אחד לא חייב להתקין כלום.' },
	{ art: 'food', title: 'רושמים מי שילם', text: 'מחלקים שווה בשווה, או לפי מה שכל אחד לקח.' },
	{ art: 'swap', title: 'רואים מי מעביר למי', text: 'כמה שפחות העברות, ומסמנים כשהכסף עבר.' },
]

const Page = async () => {
	const groups = must(await (await serverApi()).groups.get(), '/groups')
	const owed = groups.reduce((sum, g) => sum + Math.max(0, g.net), 0)
	const owes = groups.reduce((sum, g) => sum - Math.min(0, g.net), 0)
	const steps = (
		<ol className="grid gap-3 sm:grid-cols-3 lg:gap-4">
			{STEPS.map((step, i) => (
				<li
					key={step.title}
					className="flex items-center gap-3 rounded-[22px] bg-act-soft p-4 sm:flex-col sm:text-center"
				>
					<span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-white">
						<Art name={step.art} size={34} />
					</span>
					<div>
						<p className="font-bold">
							{i + 1}. {step.title}
						</p>
						<p className="text-[15px] text-mute">{step.text}</p>
					</div>
				</li>
			))}
		</ol>
	)
	if (!groups.length)
		return (
			<div className="flex flex-col gap-4">
				<PageHead title="קבוצות" sub="טיולים, שותפים ואירועים" />
				<Card className="flex flex-col gap-6 lg:p-8">
					<div className="text-center">
						<h2 className="text-xl font-bold">מתחלקים בהוצאות בלי להסתבך</h2>
						<p className="text-mute">לטיול עם חברים, לדירת שותפים או למתנה משותפת</p>
					</div>
					{steps}
					<NewGroup big />
				</Card>
			</div>
		)
	return (
		<div className="flex flex-col gap-4">
			<PageHead title="קבוצות" sub="טיולים, שותפים ואירועים">
				<NewGroup />
			</PageHead>
			<div className="grid grid-cols-2 gap-3 lg:gap-4">
				<div className="card p-4">
					<p className="text-[15px] text-mute">מגיע לי</p>
					<Money value={owed} exact className="text-2xl font-extrabold text-good" />
				</div>
				<div className="card p-4">
					<p className="text-[15px] text-mute">נשאר לי להעביר</p>
					<Money value={owes} exact className="text-2xl font-extrabold" />
				</div>
			</div>
			<Card label="הקבוצות שלי" className="py-2 sm:py-3">
				<Rows>
					{groups.map(g => (
						<Row
							key={g.id}
							href={`/groups/${g.id}`}
							start={<Disc name={artFor(g.name, 'bear')} size={50} />}
							title={g.name}
							sub={
								<>
									{plural(g.people, 'אדם אחד', 'אנשים')}, <Money value={g.total} />
								</>
							}
							end={
								g.net ? (
									<>
										<span className="block text-[13px] text-mute">{g.net > 0 ? 'מגיע לי' : 'עליי להעביר'}</span>
										<Money value={Math.abs(g.net)} exact className={`font-bold ${g.net > 0 ? 'text-good' : ''}`} />
									</>
								) : (
									<span className="text-[15px] text-mute">{g.total ? 'סגור' : 'עוד אין הוצאות'}</span>
								)
							}
						/>
					))}
				</Rows>
			</Card>
		</div>
	)
}
export default Page
