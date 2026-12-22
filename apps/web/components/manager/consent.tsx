'use client'

import { Check, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button, Card, CardHead, Notice, PageHead } from '@/components/ui'
import { Art } from '@/components/art'
import { useAct } from '@/lib/client'

const List = ({ items, sent }: { items: ReactNode[]; sent: boolean }) => (
	<ul className="flex flex-col gap-2.5">
		{items.map((item, i) => (
			<li key={i} className="flex items-start gap-2.5">
				<span
					aria-hidden="true"
					className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full ${sent ? 'bg-act-soft text-act' : 'bg-good-soft text-good'}`}
				>
					{sent ? <Check size={15} strokeWidth={3} /> : <X size={15} strokeWidth={3} />}
				</span>
				<span>{item}</span>
			</li>
		))}
	</ul>
)

/** What the tools of the money manager answer (apps/api/src/lib/mcp/tools.ts): a field added there is added here. */
export const SENT = [
	'השאלות שלך, התשובות הקודמות באותה שיחה והשם שלך כמו שהוא כתוב באפליקציה',
	'תנועות: תאריך, סכום, שם, קטגוריה, תשלומים, אם היא משותפת וההערה שלך. בהעברה השם יכול להיות של אדם',
	'חשבונות: שם, סוג, 4 הספרות האחרונות, יתרה, מטבע ואם הם פתוחים לבית',
	'הכנסות, תשלומים קבועים, תחזית, תקציבים ויעדים, כולל יעדים משותפים של הבית',
	'30 ההתראות האחרונות שלך',
	'מספר המוצרים ברשימת הקניות, ושמות, מרחקים ומחירים של סניפים ליד הבית',
]
export const NOT_SENT = [
	'שם משתמש, סיסמה או קוד של הבנק',
	'מספר החשבון או הכרטיס המלא מהחיבור לבנק',
	'מספר הטלפון והכתובת מההגדרות',
	'תגובות של אחרים בבית, תנועות שלהם וחשבונות שלהם',
]

const Hero = ({ children }: { children: ReactNode }) => (
	<div className="flex flex-col items-center gap-4 rounded-card bg-act px-6 py-8 text-center text-white">
		<span className="flex size-24 items-center justify-center rounded-full bg-white">
			<Art name="spark" size={60} />
		</span>
		<div className="max-w-xl">{children}</div>
	</div>
)
const EXAMPLES = [
	'"כמה יישאר לי בסוף החודש, ולמה פחות מהחודש שעבר?"',
	'"אילו מנויים אפשר לבטל?"',
	'"לפתוח יעד לחופשה, 8,000 ₪ עד יולי"',
]
const Examples = () => (
	<Card>
		<CardHead title="מה אפשר לבקש" />
		<ul className="flex flex-col gap-2">
			{EXAMPLES.map(text => (
				<li key={text} className="rounded-[18px] bg-bg px-4 py-3">
					{text}
				</li>
			))}
		</ul>
		<p className="mt-3 text-[15px] text-mute">
			הוא גם עובר על התנועות פעם ביומיים, ושולח התראה רק כשיש משהו ששווה לדעת.
		</p>
	</Card>
)

/** The server has no key for Claude: what its owner does. The key is never typed into the app. */
export const NotSetUp = () => (
	<div className="mx-auto flex max-w-[820px] flex-col gap-4">
		<PageHead title="מנהל הכספים" />
		<Hero>
			<p className="text-xl font-bold">מנהל הכספים עוד לא הוגדר בשרת הזה</p>
			<p className="mt-1.5 text-white/90">
				זה Claude, שקורא את התנועות שלך ועונה על שאלות. כל שאר האפליקציה עובדת בלעדיו.
			</p>
		</Hero>
		<div className="grid gap-4 lg:grid-cols-2">
			<Card>
				<CardHead title="מה בעל השרת צריך לעשות" />
				<ol className="flex list-decimal flex-col gap-2.5 ps-5 marker:font-bold marker:text-act">
					<li>
						ליצור מפתח API בחשבון שלו ב-<bdi>platform.claude.com</bdi>
					</li>
					<li>
						להוסיף אותו להגדרות השרת בשם{' '}
						<code dir="ltr" className="rounded-lg bg-bg px-2 py-0.5 font-sans font-semibold">
							ANTHROPIC_API_KEY
						</code>
					</li>
					<li>להפעיל מחדש את השרת. אחרי זה אפשר יהיה להפעיל את מנהל הכספים כאן</li>
				</ol>
				<p className="mt-4 text-sm text-mute">
					המפתח נשמר רק בשרת. לא מדביקים אותו באפליקציה ולא שולחים אותו לאף אחד. השימוש בו מחויב בחשבון Anthropic של בעל
					השרת.
				</p>
			</Card>
			<Examples />
		</div>
	</div>
)

/** Off until the person agrees: what goes to Anthropic, what never does. */
export const Consent = () => {
	const { act, busy } = useAct()
	return (
		<div className="mx-auto flex max-w-[820px] flex-col gap-4">
			<PageHead title="מנהל הכספים" />
			<Hero>
				<p className="text-xl font-bold">אפשר לשאול כל דבר על הכסף שלך</p>
				<p className="mt-1.5 text-white/90">
					Claude, הבינה המלאכותית של Anthropic, קורא את הנתונים כאן, עונה, ומסדר תקציבים ויעדים כשמבקשים ממנו.
				</p>
			</Hero>
			<div className="grid gap-4 lg:grid-cols-2">
				<Card>
					<CardHead title="מה נשלח ל-Anthropic" />
					<List sent items={SENT} />
				</Card>
				<Card>
					<CardHead title="מה לא נשלח" />
					<List sent={false} items={NOT_SENT} />
				</Card>
			</div>
			<Card>
				<ul className="flex list-disc flex-col gap-2 ps-5 text-[15px] marker:text-act-mid">
					<li>שם של תנועה נשלח כמו שהבנק כתב אותו, עם כל מה שמופיע בו.</li>
					<li>
						Anthropic שומרת את מה שנשלח בדרך כלל עד 30 יום. השיחות עצמן נשמרות כאן בשרת עד 90 יום, ואפשר למחוק אותן
						קודם.
					</li>
					<li>הוא קורא את הנתונים כששואלים אותו, וגם לבד פעם ביומיים כדי לחפש דברים ששווה לדעת.</li>
					<li>הוא לא יכול להעביר כסף, לשלם או לבטל משהו בבנק.</li>
					<li>הוא יכול לטעות, והוא לא יועץ פיננסי מורשה.</li>
				</ul>
				<Button
					variant="primary"
					size="lg"
					wide
					busy={busy}
					className="mt-5"
					onClick={() => void act(api => api.me.patch({ aiEnabled: true }), { done: 'מנהל הכספים פועל' })}
				>
					להסכים ולהפעיל
				</Button>
				<p className="mt-3 text-center text-sm text-mute">אפשר לכבות בכל רגע, ואז שום דבר לא נשלח יותר.</p>
			</Card>
			<Notice>
				<p className="font-bold">בלי להפעיל</p>
				<p>התחזית, התשלומים הקבועים וההתראות מחושבים כאן בשרת בלי בינה מלאכותית.</p>
			</Notice>
		</div>
	)
}
