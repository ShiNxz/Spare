'use client'

import { ChevronLeft } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useLockMinutes } from '@/components/app-lock'
import { cx, Row, Rows } from '@/components/ui'
import { type SettingArt, SettingDisc } from './drawings'

export interface NavItem {
	href: string
	label: string
	art: SettingArt
	sub: string
	bad?: boolean
}

const useItems = (groups: NavItem[][]) => {
	const minutes = useLockMinutes()
	// Only the device knows this one.
	return groups.map(group =>
		group.map(item => (item.href === '/settings/lock' && minutes ? { ...item, sub: 'נעולה במכשיר הזה' } : item)),
	)
}

/** The hub on a phone: every part of the settings with where it stands. */
export const SettingsHub = ({ groups }: { groups: NavItem[][] }) =>
	useItems(groups).map((group, i) => (
		<div key={i} className="card px-4 py-1">
			<Rows>
				{group.map(item => (
					<Row
						key={item.href}
						href={item.href}
						start={<SettingDisc name={item.art} />}
						title={item.label}
						sub={item.sub}
						{...(item.bad ? { tone: 'bad' as const } : {})}
						end={<ChevronLeft size={20} aria-hidden="true" className="text-mute" />}
					/>
				))}
			</Rows>
		</div>
	))

/** The same list at the side on a computer. */
export const SettingsSide = ({ groups }: { groups: NavItem[][] }) => {
	const path = usePathname()
	return (
		<nav aria-label="הגדרות" className="card sticky top-7 hidden flex-col gap-0.5 p-3 lg:flex">
			{useItems(groups)
				.flat()
				.map(item => {
					const here = path === item.href || (item.href === '/settings/profile' && path === '/settings')
					return (
						<Link
							key={item.href}
							href={item.href}
							aria-current={here ? 'page' : undefined}
							className={cx(
								'flex min-h-15 items-center gap-3 rounded-2xl px-2.5 py-1.5 transition-colors',
								here ? 'bg-act-soft' : 'hover:bg-bg',
							)}
						>
							<SettingDisc name={item.art} size={38} />
							<span className="min-w-0">
								<span className={cx('block truncate text-[15px]', here ? 'font-bold text-act' : 'font-semibold')}>
									{item.label}
								</span>
								<span className={cx('block truncate text-[13px]', item.bad ? 'text-bad' : 'text-mute')}>
									{item.sub}
								</span>
							</span>
						</Link>
					)
				})}
		</nav>
	)
}
