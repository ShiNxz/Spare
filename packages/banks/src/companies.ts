/** The banks and cards the scraper knows (israeli-bank-scrapers 6.13), with the fields each login asks for. */
export interface Company {
	id: string
	name: string
	kind: 'bank' | 'card'
	color: string
	fields: { key: string; label: string; secret?: boolean; digits?: boolean }[]
	/** Asks for a one-time code on the first connection. */
	otp?: boolean
}

const PASSWORD = { key: 'password', label: 'סיסמה', secret: true }
const USER = { key: 'username', label: 'שם משתמש' }
const ID = { key: 'id', label: 'תעודת זהות', digits: true }
const SIX = { key: 'card6Digits', label: '6 ספרות אחרונות של הכרטיס', digits: true }

export const COMPANIES: Company[] = [
	{
		id: 'hapoalim',
		name: 'הפועלים',
		kind: 'bank',
		color: '#E2231A',
		fields: [{ key: 'userCode', label: 'קוד משתמש' }, PASSWORD],
	},
	{ id: 'leumi', name: 'לאומי', kind: 'bank', color: '#0A5EB0', fields: [USER, PASSWORD] },
	{ id: 'mizrahi', name: 'מזרחי טפחות', kind: 'bank', color: '#F28C00', fields: [USER, PASSWORD] },
	{
		id: 'discount',
		name: 'דיסקונט',
		kind: 'bank',
		color: '#1F9D55',
		fields: [ID, PASSWORD, { key: 'num', label: 'קוד מזהה' }],
	},
	{ id: 'beinleumi', name: 'הבינלאומי', kind: 'bank', color: '#1B3E8C', fields: [USER, PASSWORD] },
	{
		id: 'oneZero',
		name: 'ONE ZERO',
		kind: 'bank',
		color: '#111827',
		otp: true,
		fields: [{ key: 'email', label: 'אימייל' }, PASSWORD, { key: 'phoneNumber', label: 'טלפון נייד' }],
	},
	{
		id: 'mercantile',
		name: 'מרכנתיל',
		kind: 'bank',
		color: '#0F7B6C',
		fields: [ID, PASSWORD, { key: 'num', label: 'קוד מזהה' }],
	},
	{
		id: 'yahav',
		name: 'יהב',
		kind: 'bank',
		color: '#0C8F8F',
		fields: [USER, { key: 'nationalID', label: 'תעודת זהות', digits: true }, PASSWORD],
	},
	{ id: 'otsarHahayal', name: 'אוצר החייל', kind: 'bank', color: '#5B7F2B', fields: [USER, PASSWORD] },
	{ id: 'massad', name: 'מסד', kind: 'bank', color: '#7A3E9D', fields: [USER, PASSWORD] },
	{ id: 'pagi', name: 'פאגי', kind: 'bank', color: '#B0472F', fields: [USER, PASSWORD] },
	{ id: 'max', name: 'max', kind: 'card', color: '#111111', fields: [USER, PASSWORD] },
	{ id: 'visaCal', name: 'כאל', kind: 'card', color: '#0077C8', fields: [USER, PASSWORD] },
	{ id: 'isracard', name: 'ישראכרט', kind: 'card', color: '#0047BB', fields: [ID, SIX, PASSWORD] },
	{ id: 'amex', name: 'אמריקן אקספרס', kind: 'card', color: '#2E77BC', fields: [ID, SIX, PASSWORD] },
	{ id: 'behatsdaa', name: 'בהצדעה', kind: 'card', color: '#3D6B35', fields: [ID, PASSWORD] },
	{ id: 'beyahadBishvilha', name: 'ביחד בשבילך', kind: 'card', color: '#C2487A', fields: [ID, PASSWORD] },
]

export const companyOf = (id: string): Company | undefined => COMPANIES.find(c => c.id === id)
