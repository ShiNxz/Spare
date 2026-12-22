/** Closed sets shared by the database, the API and the web, with their Hebrew names. */
export const CATEGORIES = {
	groceries: 'סופר ומכולת',
	eating: 'אוכל בחוץ',
	transport: 'רכב ותחבורה',
	home: 'דירה ובית',
	bills: 'חשבונות',
	communication: 'סלולר ואינטרנט',
	insurance: 'ביטוחים',
	health: 'בריאות',
	kids: 'ילדים וחינוך',
	shopping: 'קניות',
	leisure: 'פנאי ובילוי',
	subscriptions: 'מנויים',
	travel: 'חופשות ונסיעות',
	fees: 'עמלות וריבית',
	loans: 'הלוואות',
	taxes: 'מיסים ואגרות',
	donations: 'תרומות ומתנות',
	cash: 'מזומן',
	other: 'שונות',
	income: 'הכנסות',
} as const
export type Category = keyof typeof CATEGORIES
export const CATEGORY_KEYS = Object.keys(CATEGORIES) as Category[]
export const SPEND_CATEGORIES = CATEGORY_KEYS.filter(key => key !== 'income')

export const TX_KINDS = ['expense', 'income', 'transfer', 'card_payment', 'refund'] as const
export type TxKind = (typeof TX_KINDS)[number]

export const INCOME_KINDS = {
	salary: 'משכורת ממעסיק',
	self_employed: 'הכנסה כעצמאי',
	allowance: 'קצבה',
	other: 'הכנסה אחרת',
} as const
export type IncomeKind = keyof typeof INCOME_KINDS
export const INCOME_KIND_KEYS = Object.keys(INCOME_KINDS) as IncomeKind[]

export const ACCOUNT_KINDS = ['bank', 'card', 'savings', 'cash'] as const
export type AccountKind = (typeof ACCOUNT_KINDS)[number]
export const VISIBILITIES = ['private', 'balance', 'shared'] as const
export type Visibility = (typeof VISIBILITIES)[number]

export const CADENCES = {
	weekly: 'כל שבוע',
	monthly: 'כל חודש',
	bimonthly: 'כל חודשיים',
	quarterly: 'כל רבעון',
	yearly: 'פעם בשנה',
	installments: 'תשלומים',
} as const
export type Cadence = keyof typeof CADENCES
export const CADENCE_KEYS = Object.keys(CADENCES) as Cadence[]

export const RECURRING_STATUSES = ['suggested', 'confirmed', 'dismissed', 'ended'] as const
export type RecurringStatus = (typeof RECURRING_STATUSES)[number]

export const CONNECTION_STATUSES = [
	'queued',
	'syncing',
	'ok',
	'error',
	'bad_credentials',
	'needs_otp',
	'change_password',
] as const
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number]

export const SPLIT_MODES = ['equal', 'income', 'custom'] as const
export type SplitMode = (typeof SPLIT_MODES)[number]

export const ALERT_KINDS = [
	'duplicate',
	'unknown_merchant',
	'unusual_amount',
	'price_up',
	'revived',
	'new_recurring',
	'missing_recurring',
	'overdraft',
	'budget_pace',
	'bank_fees',
	'refund_missing',
	'income_missing',
	'yearly_soon',
	'connection',
	'weekly',
	'month_summary',
	'ai',
	'comment',
	'household',
] as const
export type AlertKind = (typeof ALERT_KINDS)[number]
export const PUSH_DEVICES_MAX = 20
