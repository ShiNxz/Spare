'use client'

import { BRAND_NAME } from 'core'
import {
	Bell,
	ChartNoAxesColumn,
	Eye,
	EyeOff,
	Flag,
	House,
	List,
	Menu,
	Plus,
	Repeat,
	Settings,
	ShoppingBasket,
	Sparkles,
	Users,
	UsersRound,
	WalletCards,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { type ReactNode, useState } from 'react'
import { useAct } from '@/lib/client'
import { AddTransaction } from './add-transaction'
import { Art, Avatar } from './art'
import { useMe } from './me'
import { Button, cx, IconButton, Sheet } from './ui'

const MAIN = [
	{ href: '/', label: 'בית', icon: House },
	{ href: '/transactions', label: 'תנועות', icon: List },
	{ href: '/recurring', label: 'קבועים', icon: Repeat },
	{ href: '/budgets', label: 'תקציב', icon: WalletCards },
	{ href: '/goals', label: 'יעדים', icon: Flag },
	{ href: '/trends', label: 'מגמות', icon: ChartNoAxesColumn },
]
const MORE = [
	{ href: '/house', label: 'הבית', icon: Users },
	{ href: '/groups', label: 'קבוצות', icon: UsersRound },
	{ href: '/shopping', label: 'רשימת קניות', icon: ShoppingBasket },
	{ href: '/manager', label: 'מנהל הכספים', icon: Sparkles },
	{ href: '/settings', label: 'הגדרות', icon: Settings },
]
const TABS = [MAIN[0], MAIN[1], null, MAIN[2]] as const

const useCurrent = () => {
	const path = usePathname()
	return (href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`))
}

export const HideAmounts = ({ className }: { className?: string }) => {
	const { hidden, toggleHidden } = useMe()
	return (
		<IconButton label={hidden ? 'להציג סכומים' : 'להסתיר סכומים'} onClick={toggleHidden} className={className}>
			{hidden ? <EyeOff size={22} /> : <Eye size={22} />}
		</IconButton>
	)
}
export const AlertsButton = ({ className }: { className?: string }) => {
	const { me } = useMe()
	return (
		<Link
			href="/alerts"
			aria-label={me.unread ? `התראות, ${me.unread} חדשות` : 'התראות'}
			className={cx(
				'relative flex size-[46px] shrink-0 items-center justify-center rounded-full bg-white text-act hover:bg-act-soft',
				className,
			)}
		>
			<Bell size={22} />
			{me.unread ? (
				<span className="num absolute -top-0.5 -left-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-bad-fill px-1 text-xs font-bold text-white">
					{me.unread > 99 ? '99+' : me.unread}
				</span>
			) : null}
		</Link>
	)
}

const DemoBar = () => {
	const { me } = useMe()
	const { act, busy } = useAct()
	if (!me.demo) return null
	return (
		<div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[22px] bg-warn-soft px-4 py-3">
			<p className="min-w-0 flex-1 text-[15px]">
				<strong>נתוני הדגמה.</strong> שום דבר כאן לא אמיתי.
			</p>
			<Button
				size="sm"
				variant="primary"
				busy={busy}
				onClick={() =>
					act(api => api.me.demo.delete(), { done: 'נתוני ההדגמה נמחקו' }).then(
						done => done && window.location.assign('/onboarding'),
					)
				}
			>
				לעבור לנתונים שלי
			</Button>
		</div>
	)
}

/** Every signed-in page: a side menu on a computer, tabs at the bottom of a phone with everything else under "עוד". */
export const Shell = ({ children }: { children: ReactNode }) => {
	const { me } = useMe()
	const is = useCurrent()
	const [more, setMore] = useState(false)
	const [adding, setAdding] = useState(false)
	const link = (item: (typeof MAIN)[number]) => (
		<Link
			key={item.href}
			href={item.href}
			aria-current={is(item.href) ? 'page' : undefined}
			onClick={() => setMore(false)}
			className={cx(
				'flex min-h-12 items-center gap-3 rounded-2xl px-3.5 font-medium transition-colors',
				is(item.href) ? 'bg-act-soft font-bold text-act' : 'text-ink hover:bg-bg',
			)}
		>
			<item.icon size={21} aria-hidden="true" />
			{item.label}
		</Link>
	)
	return (
		<>
			<a
				href="#main"
				className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:right-3 focus:z-50 focus:rounded-xl focus:bg-white focus:p-3"
			>
				לתוכן
			</a>
			<aside className="fixed inset-y-0 right-0 z-20 hidden w-60 flex-col gap-1 overflow-y-auto bg-white p-4 shadow-card lg:flex">
				<Link href="/" className="mb-3 flex items-center gap-2.5 px-2 py-1 text-xl font-bold">
					<Art name="pig" size={36} />
					{BRAND_NAME}
				</Link>
				<Button variant="primary" onClick={() => setAdding(true)} className="mb-3">
					<Plus size={20} aria-hidden="true" />
					הוספת הוצאה
				</Button>
				<nav aria-label="ניווט ראשי" className="flex flex-col gap-0.5">
					{MAIN.map(link)}
					<div className="my-2 h-px bg-line" />
					{MORE.map(link)}
				</nav>
				<Link href="/settings" className="mt-auto flex items-center gap-3 rounded-2xl p-2 hover:bg-bg">
					<Avatar name={me.name} size={38} />
					<span className="min-w-0">
						<span className="block truncate font-semibold">{me.name}</span>
						{me.household ? <span className="block truncate text-[13px] text-mute">{me.household.name}</span> : null}
					</span>
				</Link>
			</aside>
			<main
				id="main"
				className="mx-auto w-full max-w-[680px] px-[18px] pt-[max(1.25rem,env(safe-area-inset-top))] pb-32 lg:mr-60 lg:w-auto lg:max-w-none lg:px-8 lg:pt-7 lg:pb-12"
			>
				<div className="mx-auto max-w-[1160px]">
					<DemoBar />
					{children}
				</div>
			</main>
			<nav
				aria-label="ניווט ראשי"
				className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-around rounded-t-[26px] bg-white px-2.5 pt-2 pb-[max(.6rem,env(safe-area-inset-bottom))] shadow-nav lg:hidden"
			>
				{TABS.map((item, i) =>
					item ? (
						<Link
							key={item.href}
							href={item.href}
							aria-current={is(item.href) ? 'page' : undefined}
							className={cx(
								'flex min-h-[52px] min-w-[62px] flex-col items-center justify-center gap-0.5 text-[12.5px]',
								is(item.href) ? 'font-bold text-act' : 'font-medium text-mute',
							)}
						>
							<item.icon size={24} aria-hidden="true" />
							{item.label}
						</Link>
					) : (
						<button
							key={i}
							type="button"
							aria-label="הוספת הוצאה"
							onClick={() => setAdding(true)}
							className="flex size-[58px] items-center justify-center rounded-full bg-act text-white active:scale-95"
						>
							<Plus size={28} strokeWidth={2.6} />
						</button>
					),
				)}
				<button
					type="button"
					aria-haspopup="dialog"
					onClick={() => setMore(true)}
					className={cx(
						'flex min-h-[52px] min-w-[62px] flex-col items-center justify-center gap-0.5 text-[12.5px]',
						[...MAIN.slice(3), ...MORE].some(item => is(item.href)) ? 'font-bold text-act' : 'font-medium text-mute',
					)}
				>
					<Menu size={24} aria-hidden="true" />
					עוד
				</button>
			</nav>
			<Sheet open={more} onClose={() => setMore(false)} title="עוד">
				<nav aria-label="עוד" className="grid grid-cols-2 gap-1">
					{[...MAIN.slice(3), ...MORE].map(link)}
				</nav>
			</Sheet>
			<AddTransaction open={adding} onClose={() => setAdding(false)} />
		</>
	)
}
