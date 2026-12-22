/**
 * What a charge is, from the text the bank or card sends. Rules only, in order: the first match wins. A person's own
 * rule for the merchant always comes before these (the API applies it).
 */
import type { Category, IncomeKind, TxKind } from './vocab'

const NOISE =
	/\b(ltd|inc|llc|bv|gmbh|com|www|https?|payment|purchase|pos|il|isr|israel|tel aviv|jerusalem|haifa)\b|בע["״']?מ|הוראת קבע|הו["״']?ק|חיוב|תשלום ל|עסקת|עסקה/giu

/** One key per merchant: no digits, branch numbers, punctuation or legal suffixes. "נטפליקס 0123" and "נטפליקס" match. */
export const merchantKeyOf = (description: string): string => {
	const clean = description
		.normalize('NFKC')
		.toLowerCase()
		.replace(/[*#/\\|_.,:;()[\]{}+-]+/g, ' ')
		.replace(NOISE, ' ')
		.replace(/\d+/g, ' ')
		.replace(/["״'׳`]/g, '')
		.replace(/\s+/g, ' ')
		.trim()
	return (clean || description.trim().toLowerCase()).slice(0, 80)
}

/** Two merchant keys that name the same place: one inside the other, or every word of the shorter in the longer. */
export const similarMerchants = (a: string, b: string): boolean => {
	const plain = (key: string) => key.replace(/\s/g, '')
	const [short, long] = plain(a).length <= plain(b).length ? [a, b] : [b, a]
	if (short === long) return true
	if (plain(short).length < 3) return false
	if (plain(long).includes(plain(short))) return true
	// "חברת חשמל" and "חברת החשמל לישראל": the letters in front of a word do not make it another word.
	const words = (key: string) => key.split(' ').map(word => word.replace(/^[הל](?=.{3})/, ''))
	const there = words(long)
	return words(short).every(word => there.some(other => other === word || (word.length > 2 && other.startsWith(word))))
}

const RULES: [Category, RegExp][] = [
	['fees', /עמל|דמי כרטיס|דמי ניהול ח|ריבית|הקצאת אשראי|fee\b/i],
	['loans', /הלוואה|משכנת|loan/i],
	[
		'subscriptions',
		/netflix|נטפליקס|spotify|ספוטיפיי|apple\.com|apple com|itunes|google (one|storage|youtube)|youtube|disney|openai|chatgpt|claude|anthropic|adobe|microsoft|dropbox|icloud|hbo|github|notion|canva|סלקום ?tv|מנוי/i,
	],
	[
		'communication',
		/סלקום|פרטנר|partner|פלאפון|הוט ?מובייל|hot mobile|גולן טלקום|בזק|bezeq|הוט\b|\bhot\b|yes\b|סלולר|אינטרנט|019|רמי לוי תקש/i,
	],
	[
		'insurance',
		/ביטוח(?! לאומי)|הראל|מגדל|הפניקס|כלל בי|מנורה|איילון|הכשרה|ליברה|ביטוח ישיר|insurance|weshure|למונייד|lemonade/i,
	],
	[
		'bills',
		/חשמל|חברת החש|מי אביבים|תאגיד מים|\bמים\b|מיתב|ארנונה|עירי[יה]|עיריית|גז\b|אמישראגז|פזגז|סופרגז|ועד בית|מועצה/i,
	],
	[
		'groceries',
		/שופרסל|רמי לוי|יוחננוף|ויקטורי|victory|טיב טעם|אושר עד|יינות ביתן|קרפור|carrefour|חצי חינם|סופר|מכולת|מינימרקט|am:?pm|קשת טעמים|שוק העיר|מעדני|פירות|ירקות|מאפי[יה]|מאפית/i,
	],
	[
		'eating',
		/וולט|wolt|תן ביס|10bis|ten ?bis|סיבוס|cibus|מסעד|קפה|cafe|coffee|פיצ|pizza|בורגר|burger|מקדונלד|mcdonald|ארומה|aroma|גלידה|שווארמה|פלאפל|סושי|sushi|בר\b|restaurant/i,
	],
	[
		'transport',
		/פז\b|דלק|סונול|דור אלון|ten\b|yellow|רכבת|רב קו|רב-קו|אגד|דן\b|gett|גט\b|יאנגו|yango|uber|חניון|חניה|פנגו|pango|סלופארק|cellopark|כביש 6|דרך ארץ|מנהרות|מוסך|טסט|רישוי|bubble|ליים|lime|car2go|אוטותל/i,
	],
	[
		'health',
		/סופר ?פארם|super.?pharm|בית מרקחת|pharm|כללית|מכבי|מאוחדת|לאומית|קופת חולים|רופא|מרפאה|שיניים|dental|אופטיק|clinic|be\b/i,
	],
	['kids', /גן ילדים|צהרון|בית ספר|בי["״]ס|חוג|קייטנה|אוניברסיט|מכללה|טויס|toys|שילב|מוצצים|מטרנה/i],
	[
		'home',
		/שכירות|שכ["״]ד|שכר דירה|איקאה|ikea|הום סנטר|home center|ace\b|אייס|נגריה|אינסטלט|חשמלאי|ניקיון|רהיט|מחסני חשמל/i,
	],
	['taxes', /מס הכנסה|מע["״]?מ|ביטוח לאומי|רשות המיסים|מקדמות|אגר[הת]|דו["״]ח|קנס/i],
	['donations', /תרומ|עמות|donat|מתנה/i],
	[
		'travel',
		/אל על|el ?al|ישראייר|arkia|ארקיע|wizz|ryanair|easyjet|booking|airbnb|hotel|מלון|expedia|דיוטי|duty free|agoda|flight/i,
	],
	['cash', /משיכ[הת]|כספומט|atm|בנקט|cash/i],
	[
		'leisure',
		/סינמה|cinema|יס פלאנט|planet|הופעה|כרטיס(ים)? ל|לאן|eventim|zappa|תיאטרון|ספורט|gym|הולמס|holmes|space\b|סטימצקי|צומת ספרים|steam|playstation|nintendo|xbox/i,
	],
	[
		'shopping',
		/זארה|zara|h&m|קסטרו|castro|fox|פוקס|גולף|golf|רנואר|terminal|טרמינל|amazon|אמזון|aliexpress|עליאקספרס|shein|ebay|ksp|ק\.?ס\.?פ|bug\b|באג|ivory|אייבורי|next\b|adidas|nike|decathlon|דקטלון|מקס סטוק|max stock|terminalx|asos|temu/i,
	],
]

export const categorize = (description: string, amount: number): Category => {
	if (amount > 0) return 'income'
	for (const [category, pattern] of RULES) if (pattern.test(description)) return category
	return 'other'
}

/** The bank's line for a card company's monthly charge. It repeats purchases the card already lists. */
const CARD_BILL =
	/ישראכרט|isracard|כ\.?א\.?ל\b|cal\b|כרטיסי אשראי|ויזה כאל|מקס איט|max it|\bמקס\b|\bmax\b|לאומי קארד|לאומי ויזה|אמריקן אקספרס|american express|amex|דיינרס|diners|מסטרקארד|mastercard|חיוב כרטיס|כרטיס אשראי/i
const TRANSFER = /העבר[הת]|זיכוי מפר|הפקדה לפיק|פיקדון|פקדון|חסכון|חיסכון|bit\b|ביט\b|paybox|פייבוקס|transfer/i

export const isCardBillText = (description: string): boolean =>
	CARD_BILL.test(description) && !/עמל|דמי כרטיס/.test(description)
export const isTransferText = (description: string): boolean => TRANSFER.test(description)

/**
 * The first guess of a transaction's kind. `card_payment` only when the person linked a card: with no card linked the
 * bank's line is the only trace of that spending and has to count.
 */
export const kindOf = (input: {
	description: string
	amount: number
	accountKind: 'bank' | 'card' | 'savings' | 'cash'
	hasLinkedCard: boolean
}): TxKind => {
	if (input.accountKind === 'bank' && input.amount < 0 && input.hasLinkedCard && isCardBillText(input.description))
		return 'card_payment'
	// Money back on a card is a refund, never income.
	if (input.amount > 0 && input.accountKind === 'card') return 'refund'
	return input.amount > 0 ? 'income' : 'expense'
}

const SALARY = /משכורת|שכר\b|salary|payroll|מופ["״]?ת/i
const ALLOWANCE = /ביטוח לאומי|בטוח לאומי|קצב[הת]|מילואים|דמי לידה|מענק|אבטלה|מס הכנסה|רשות המיסים/i
const SELF_EMPLOYED =
	/סליקה|payme|פיימי|tranzila|טרנזילה|cardcom|קארדקום|meshulam|משולם|grow\b|stripe|paypal|פייפאל|מורנינג|חשבונית|פדיון|שוברי/i

/**
 * What kind of income it is, or null when the text does not say: then the app asks once per payer and remembers.
 */
export const incomeKindOf = (description: string): IncomeKind | null => {
	if (SALARY.test(description)) return 'salary'
	if (ALLOWANCE.test(description)) return 'allowance'
	if (SELF_EMPLOYED.test(description)) return 'self_employed'
	return null
}
