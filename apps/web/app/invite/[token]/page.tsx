import { Check, Lock } from 'lucide-react'
import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { Art, Avatar } from '@/components/art'
import { InviteAccept } from '@/components/onboarding/invite-accept'
import { ButtonLink, Card, Empty, Notice } from '@/components/ui'
import { signInFor } from '@/lib/next-path'
import { getMe, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'הזמנה' }

const FACTS = {
	household: {
		shared: [
			'הוצאות שסימנת כמשותפות, ומי שילם',
			'תשלומים קבועים ויעדים שסימנת כמשותפים',
			'רשימת הקניות של הבית',
			'חשבון, רק אם בחרת לפתוח אותו לבית',
		],
		hidden: ['כל שאר ההוצאות', 'סכומי ההכנסות. אם מחלקים לפי הכנסה, רואים רק אחוזים', 'היתרה בחשבונות שלא פתחת'],
		note: 'שום דבר לא משותף עד שבוחרים לשתף. גם מה שסימנת כמשותף לפני ההצטרפות חוזר להיות פרטי. אפשר לצאת מתי שרוצים.',
	},
	group: {
		shared: ['השם שלך', 'ההוצאות שנרשמו בקבוצה', 'מי חייב למי בקבוצה הזו'],
		hidden: ['הבנק והכרטיסים שלך', 'התקציב, ההכנסות והיעדים', 'קבוצות אחרות והבית שלך'],
		note: 'האפליקציה רק רושמת מי חייב למי. היא לא מעבירה כסף.',
	},
}

const List = ({ title, items, open }: { title: string; items: string[]; open: boolean }) => (
	<div>
		<h2 className="font-bold">{title}</h2>
		<ul className="mt-2 flex flex-col gap-2 text-[15px] leading-snug">
			{items.map(item => (
				<li key={item} className="flex gap-2.5">
					{open ? (
						<Check size={18} strokeWidth={3} aria-hidden="true" className="mt-px shrink-0 text-good" />
					) : (
						<Lock size={17} aria-hidden="true" className="mt-px shrink-0 text-mute" />
					)}
					{item}
				</li>
			))}
		</ul>
	</div>
)

const Center = ({ children }: { children: ReactNode }) => (
	<main className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col justify-center gap-5 px-[22px] py-8">
		{children}
	</main>
)

const Page = async ({ params }: { params: Promise<{ token: string }> }) => {
	const { token } = await params
	const [me, res] = await Promise.all([getMe(), (await serverApi()).invites({ token }).get()])
	if (res.error || !res.data) {
		const status = Number(res.error?.status)
		if (status !== 404 && status !== 422) throw new Error(`API ${status} on /invites`)
		return (
			<Center>
				<Card>
					<Empty
						art="gift"
						title="ההזמנה כבר לא בתוקף"
						action={
							<ButtonLink href="/" variant="primary">
								{me ? 'לעמוד הבית' : 'לכניסה'}
							</ButtonLink>
						}
					>
						הזמנה טובה לשבוע ולאדם אחד. אפשר לבקש קישור חדש ממי ששלח אותה.
					</Empty>
				</Card>
			</Center>
		)
	}
	const invite = res.data
	const from = invite.from || 'מישהו'
	const facts = FACTS[invite.kind]
	const taken = invite.kind === 'household' ? me?.household : null
	return (
		<Center>
			<div className="flex flex-col items-center gap-4 text-center">
				<div className="flex items-center">
					<Avatar name={from} size={84} ring="#F7F7FC" />
					<span className="-ms-4 flex size-[84px] items-center justify-center rounded-full bg-act-soft shadow-[0_0_0_2.5px_#F7F7FC]">
						<Art name={invite.kind === 'household' ? 'home' : 'coins'} size={50} />
					</span>
				</div>
				<h1 className="text-[27px] leading-tight font-bold break-words">
					{invite.kind === 'household' ? `הזמנה מאת ${from} לבית משותף` : `הזמנה מאת ${from} לקבוצה`}
				</h1>
				{invite.name ? <p className="-mt-2 text-lg font-semibold break-words text-act">{invite.name}</p> : null}
				<p className="text-mute">
					{invite.kind === 'household'
						? 'רואים יחד את ההוצאות המשותפות וכמה כל אחד צריך להחזיר'
						: 'רושמים יחד הוצאות ומתחלקים בהן'}
				</p>
			</div>
			<Card className="grid gap-5 sm:grid-cols-2">
				<List title="מה רואים האחרים" items={facts.shared} open />
				<List title="מה נשאר רק שלך" items={facts.hidden} open={false} />
				<p className="border-t border-line pt-4 text-[15px] text-mute sm:col-span-2">{facts.note}</p>
			</Card>
			{taken ? (
				<>
					<Notice tone="warn" art="home" title={`יש לך כבר בית משותף: ${taken.name}`}>
						אפשר להיות בבית אחד בכל פעם. כדי להצטרף צריך קודם לצאת מהבית הנוכחי.
					</Notice>
					<ButtonLink href="/house" variant="primary" size="lg" wide>
						לבית שלי
					</ButtonLink>
				</>
			) : me ? (
				<InviteAccept
					token={token}
					ready={me.onboarded || me.demo}
					label={invite.kind === 'household' ? 'להצטרף לבית' : 'להצטרף לקבוצה'}
				/>
			) : (
				<div className="flex flex-col gap-2 text-center">
					<ButtonLink href={signInFor(`/invite/${token}`)} variant="primary" size="lg" wide>
						להיכנס ולהצטרף
					</ButtonLink>
					<p className="text-[15px] text-mute">נכנסים עם מספר טלפון וקוד. אחר כך חוזרים לכאן.</p>
				</div>
			)}
			{me && !taken ? (
				<ButtonLink href="/" variant="quiet" wide>
					לא עכשיו
				</ButtonLink>
			) : null}
		</Center>
	)
}
export default Page
