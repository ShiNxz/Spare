export { momentText, timeOf } from '@/lib/format'

const BROWSERS: Record<string, string> = { Browser: 'דפדפן', Edge: 'Edge', Chrome: 'Chrome', Safari: 'Safari' }
const SYSTEMS: Record<string, string> = {
	iPhone: 'אייפון',
	iPad: 'אייפד',
	Android: 'אנדרואיד',
	macOS: 'מק',
	Windows: 'Windows',
	ChromeOS: 'Chromebook',
	Linux: 'Linux',
}
/** The API's "Chrome on macOS (app)" in Hebrew. */
export const deviceName = (label: string | null): string => {
	const parts = /^(.+?)(?: on (.+?))?( \(app\))?$/.exec(label ?? '')
	if (!parts) return 'מכשיר'
	const [, browser = '', system, app] = parts
	const name = SYSTEMS[system ?? '']
	if (app) return name ? `האפליקציה ב${/^[a-z]/i.test(name) ? '-' : ''}${name}` : 'האפליקציה המותקנת'
	const said = BROWSERS[browser] ?? browser
	return name ? `${said} ב${/^[a-z]/i.test(name) ? '-' : ''}${name}` : said
}

/** What each tool of the money manager and of AI apps did, for the activity log. */
export const TOOL_TEXT: Record<string, string> = {
	get_overview: 'הסתכלות על מצב החודש',
	list_transactions: 'הסתכלות על תנועות',
	list_recurring: 'הסתכלות על תשלומים קבועים',
	list_accounts: 'הסתכלות על חשבונות ויתרות',
	get_trends: 'השוואה בין חודשים',
	get_budgets: 'הסתכלות על תקציבים',
	list_goals: 'הסתכלות על יעדים',
	what_if: 'בדיקה של "מה יקרה אם"',
	list_alerts: 'הסתכלות על התראות',
	compare_shopping: 'השוואת מחירים לרשימת הקניות',
	set_category: 'שינוי קטגוריה',
	classify_income: 'סיווג הכנסה',
	create_goal: 'יצירת יעד',
	record_goal_deposit: 'רישום חיסכון ליעד',
	set_budget: 'שינוי תקציב',
	decide_recurring: 'סימון תשלום קבוע',
	add_recurring: 'הוספת תשלום קבוע',
	add_cash: 'הוספת הוצאה או הכנסה',
	add_to_shopping_list: 'הוספה לרשימת הקניות',
	review: 'סקירה קבועה של הכסף',
}
const CHANGES = new Set([
	'set_category',
	'classify_income',
	'create_goal',
	'record_goal_deposit',
	'set_budget',
	'decide_recurring',
	'add_recurring',
	'add_cash',
	'add_to_shopping_list',
])

export type ActorKind = 'me' | 'sync' | 'manager' | 'app' | 'person'
export interface LogLine {
	id: string
	who: ActorKind
	actor: string
	text: string
	changed: boolean
	at: string
}
/** One line of the log in words. An AI app chooses its own name, so a tool call is never shown as the person's own. */
export const logLine = (row: { id: string; actor: string; action: string; createdAt: string }): LogLine => {
	const tool = TOOL_TEXT[row.action]
	const base = { id: row.id, at: row.createdAt, text: tool ?? row.action, changed: CHANGES.has(row.action) }
	if (row.actor === 'sync') return { ...base, who: 'sync', actor: 'עדכון מהבנק' }
	if (row.actor === 'מנהל הכספים') return { ...base, who: 'manager', actor: row.actor }
	if (tool || /^[a-z_]+$/.test(row.action))
		return { ...base, who: 'app', actor: row.actor, text: tool ?? 'פעולה באפליקציית AI' }
	if (row.actor === 'אני') return { ...base, who: 'me', actor: 'הפעולות שלי' }
	return { ...base, who: 'person', actor: row.actor }
}

/** +972552345631 -> 055-234-5631. Here and not from sign-in.tsx: a server page cannot call a client module's function. */
export const phoneText = (phone: string) =>
	/^\+9725\d{8}$/.test(phone) ? `0${phone.slice(4, 6)}-${phone.slice(6, 9)}-${phone.slice(9)}` : phone

/** As the API names a device: the start of the endpoint's SHA-256. */
export const deviceKey = async (endpoint: string) =>
	[...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint)))]
		.map(byte => byte.toString(16).padStart(2, '0'))
		.join('')
		.slice(0, 16)
