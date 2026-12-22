import { cache } from 'react'
import type { NavItem } from '@/components/settings/nav'
import { plural } from '@/lib/format'
import { must, requireMe, serverApi } from '@/lib/server'

const BROKEN = ['bad_credentials', 'change_password', 'needs_otp', 'error']

/** Every part of the settings and where it stands now. Once per request: the side list and the hub both use it. */
export const settingsGroups = cache(async (): Promise<NavItem[][]> => {
	const me = await requireMe('/settings')
	const api = await serverApi()
	const [connections, accounts, devices, apps] = await Promise.all([
		api.connections.get().then(res => must(res, '/settings')),
		api.accounts.get().then(res => must(res, '/settings')),
		api.me.devices.get().then(res => must(res, '/settings')),
		api.me.apps.get().then(res => must(res, '/settings')),
	])
	const broken = connections.filter(c => BROKEN.includes(c.status)).length
	const { settings } = me
	return [
		[
			{
				href: '/settings/profile',
				label: 'פרופיל והחודש שלי',
				art: 'pig',
				sub:
					settings.monthStart === 'salary' ? 'החודש מתחיל עם המשכורת' : `החודש מתחיל ב-${settings.monthStartDay} לחודש`,
			},
			{
				href: '/settings/accounts',
				label: 'בנקים, כרטיסים ומזומן',
				art: 'bank',
				...(broken
					? { sub: broken === 1 ? 'חיבור אחד דורש טיפול' : `${broken} חיבורים דורשים טיפול`, bad: true }
					: { sub: accounts.length ? plural(accounts.length, 'חשבון אחד', 'חשבונות') : 'עוד לא חובר בנק' }),
			},
			{
				href: '/settings/notifications',
				label: 'התראות',
				art: 'bell',
				sub: devices.length ? `פועלות ב${devices.length === 1 ? 'מכשיר אחד' : `-${devices.length} מכשירים`}` : 'כבויות',
			},
			{
				href: '/settings/apple-pay',
				label: 'Apple Pay מהאייפון',
				art: 'phone',
				sub: me.intake ? 'המפתח פעיל' : 'לא מחובר',
			},
		],
		[
			{ href: '/settings/lock', label: 'נעילה וכניסות', art: 'lock', sub: 'Face ID, טביעת אצבע ומכשירים' },
			{
				href: '/manager',
				label: 'מנהל הכספים',
				art: 'spark',
				sub: me.ai ? (settings.aiEnabled ? 'פועל' : 'כבוי') : 'לא הוגדר בשרת',
			},
			{
				href: '/settings/apps',
				label: 'אפליקציות AI',
				art: 'plug',
				sub: apps.apps.length
					? plural(apps.apps.length, 'אפליקציה מחוברת', 'אפליקציות מחוברות')
					: 'אין אפליקציות מחוברות',
			},
		],
		[
			{ href: '/settings/data', label: 'הנתונים שלי', art: 'drawer', sub: 'ייצוא, גיבוי, הדגמה ומחיקה' },
			{ href: '/settings/activity', label: 'יומן פעילות', art: 'log', sub: 'מי ראה ומי שינה' },
		],
	]
})
