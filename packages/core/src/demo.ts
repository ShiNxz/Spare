/** A made-up year for demo mode: the same person every time, so screens and tests can rely on it. */
import { addDays, addMonths, type Day, dayIn } from './dates'

export interface DemoTx {
	account: 'bank' | 'card'
	on: Day
	chargedOn: Day
	amount: number
	description: string
	installment?: [number, number]
}

const random = (seed: number) => () => {
	seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff
	return seed / 0x7fffffff
}

export const demoTransactions = (today: Day): DemoTx[] => {
	const next = random(42)
	const out: DemoTx[] = []
	const year = Number(today.slice(0, 4))
	const month = Number(today.slice(5, 7)) - 1
	const cardDay = 10
	const push = (
		account: 'bank' | 'card',
		on: Day,
		shekels: number,
		description: string,
		installment?: [number, number],
	) => {
		if (on > today) return
		const here = dayIn(Number(on.slice(0, 4)), Number(on.slice(5, 7)) - 1, cardDay)
		out.push({
			account,
			on,
			chargedOn: account === 'bank' ? on : on < here ? here : addMonths(here, 1, cardDay),
			amount: Math.round(shekels * 100),
			description,
			...(installment ? { installment } : {}),
		})
	}
	for (let back = 13; back >= 0; back--) {
		const on = (dom: number) => dayIn(year, month - back, dom)
		push('bank', on(1), 14_850, 'משכורת - אופק תוכנה בע"מ')
		push('bank', on(1), -5_200, 'הוראת קבע שכר דירה')
		push('bank', on(5), -(back % 2 === 0 ? 420 + Math.round(next() * 160) : 0) || 0, 'חברת החשמל')
		push('bank', on(12), -(back % 2 === 1 ? 640 : 0) || 0, 'עיריית גבעתיים ארנונה')
		push('bank', on(15), -238, 'כללית מושלם')
		push('bank', on(20), 1_800 + Math.round(next() * 5_200), 'סליקה payme עסק')
		push('bank', on(2), -(18 + Math.round(next() * 12)), 'עמלות ערוץ ישיר')
		if (back % 3 !== 2) push('bank', on(25), 340, 'ביטוח לאומי קצבת ילדים')
		push('card', on(3), -(back > 1 ? 54.9 : 69.9), 'NETFLIX.COM')
		push('card', on(7), -23.9, 'SPOTIFY')
		push('card', on(9), -11.9, 'APPLE.COM/BILL')
		push('card', on(17), -39.9, 'APPLE.COM/BILL')
		push('card', on(11), -99, 'פרטנר תקשורת')
		push('card', on(14), -129, 'בזק בינלאומי אינטרנט')
		push('card', on(6), -219, 'הולמס פלייס')
		if (back === 8) push('card', on(18), -3_480, 'ביטוח רכב מקיף הראל')
		if (back === 11 || back === 0) push('card', on(16), -1_190, 'אגרת רישוי רכב')
		for (let week = 0; week < 4; week++) {
			push(
				'card',
				on(2 + week * 7 + Math.floor(next() * 3)),
				-(260 + Math.round(next() * 310)),
				week % 2 ? 'שופרסל דיל גבעתיים' : 'רמי לוי שיווק השקמה',
			)
			push(
				'card',
				on(3 + week * 7 + Math.floor(next() * 4)),
				-(48 + Math.round(next() * 90)),
				['וולט', 'קפה לנדוור', 'ארומה', 'פיצה פאצה'][week] as string,
			)
			push(
				'card',
				on(1 + week * 7 + Math.floor(next() * 5)),
				-(180 + Math.round(next() * 90)),
				week % 2 ? 'פז תחנת דלק' : 'סונול',
			)
		}
		push(
			'card',
			on(8 + Math.floor(next() * 12)),
			-(120 + Math.round(next() * 380)),
			['זארה', 'KSP מחשבים', 'סופר פארם', 'איקאה'][back % 4] as string,
		)
	}
	for (let i = 1; i <= 7; i++) {
		const on = addMonths(today, i - 7, 10)
		out.push({
			account: 'card',
			on: addMonths(today, -7, 19),
			chargedOn: on,
			amount: -41_650,
			description: 'מחסני חשמל',
			installment: [i, 12],
		})
	}
	const twice = addDays(today, -2)
	push('card', twice, -189, 'דקטלון')
	push('card', twice, -189, 'דקטלון')
	return out.filter(tx => tx.amount !== 0)
}
