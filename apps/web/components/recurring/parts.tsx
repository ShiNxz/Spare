import type { Day } from 'core'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { Disc } from '@/components/art'
import { Money, Row } from '@/components/ui'
import { artOf, countdown, dateOf, type Item, type Tab, TABS } from './model'

/** The kit's `cx` lives in a client file, and these also render on the server. */
const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ')

/** Names come from banks in two directions: each keeps its own. */
export const Name = ({ children }: { children: string }) => <bdi>{children}</bdi>

export const Tabs = ({ current }: { current: Tab }) => (
	<nav aria-label="תצוגה" className="flex gap-1 rounded-[20px] bg-track p-[5px] lg:max-w-xl">
		{TABS.map(tab => (
			<Link
				key={tab.value}
				href={tab.value === 'month' ? '/recurring' : `/recurring?tab=${tab.value}`}
				aria-current={tab.value === current ? 'page' : undefined}
				scroll={false}
				className={cx(
					'flex min-h-[46px] flex-1 items-center justify-center rounded-2xl px-1 text-[15px] font-semibold transition-colors',
					tab.value === current ? 'bg-act text-white' : 'text-ink hover:bg-white/60',
				)}
			>
				{tab.label}
			</Link>
		))}
	</nav>
)

/** An amount at the end of a row, with a small line under it. Expenses without a sign, income green with one. */
export const EndAmount = ({
	value,
	sub,
	exact,
	about,
}: {
	value: number
	sub?: ReactNode
	exact?: boolean
	about?: boolean
}) => (
	<>
		<span className={cx('text-[17px] font-bold', value > 0 && 'text-good')}>
			{about ? <span className="text-[13.5px] font-normal text-mute">בערך </span> : null}
			<Money value={value > 0 ? value : -value} sign={value > 0} exact={exact} />
		</span>
		{sub ? <span className="block text-[13.5px] text-mute">{sub}</span> : null}
	</>
)

/** One automatic payment in a list: opens its page. */
export const ItemRow = ({
	item,
	today,
	sub,
	end,
	tone,
}: {
	item: Item
	today: Day
	sub?: ReactNode
	end?: ReactNode
	tone?: 'bad'
}) => (
	<Row
		href={`/recurring/${item.id}`}
		start={<Disc name={artOf(item)} />}
		title={<Name>{item.name}</Name>}
		sub={sub ?? item.account ?? (item.typed ? 'נרשם ידנית' : null)}
		tone={tone}
		end={
			end ?? (
				<EndAmount
					value={item.amount}
					about={item.variable}
					sub={`${dateOf(item.nextOn, today)}, ${countdown(item.nextOn, today)}`}
				/>
			)
		}
	/>
)

export const Stat = ({ label, children, className }: { label: string; children: ReactNode; className?: string }) => (
	<div className={cx('min-w-0', className)}>
		<dt className="text-sm text-mute">{label}</dt>
		<dd className="text-[17px] font-bold">{children}</dd>
	</div>
)
