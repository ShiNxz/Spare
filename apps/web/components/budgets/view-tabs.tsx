'use client'

import Link from 'next/link'
import { cx } from '../ui'
import { type View, VIEWS } from './model'

/** The page's three views, as links so that each has its own address. */
export const ViewTabs = ({ view }: { view: View }) => (
	<nav aria-label="תצוגות התקציב" className="flex gap-1 rounded-[20px] bg-track p-[5px] lg:max-w-lg">
		{VIEWS.map(item => (
			<Link
				key={item.value}
				href={item.value === 'month' ? '/budgets' : `/budgets?view=${item.value}`}
				aria-current={item.value === view ? 'page' : undefined}
				scroll={false}
				className={cx(
					'flex min-h-11 flex-auto items-center justify-center rounded-2xl px-2.5 text-[15px] font-semibold transition-colors',
					item.value === view ? 'bg-act text-white' : 'text-ink hover:bg-white/60',
				)}
			>
				{item.label}
			</Link>
		))}
	</nav>
)
