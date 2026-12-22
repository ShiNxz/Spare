import Link from 'next/link'
import type { ReactNode } from 'react'
import { Art, type ArtName } from '@/components/art'
import { Money } from '@/components/ui'

/** The kit's `cx` is in a client file, which server components cannot call. */
export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ')

/** Tabs that are links, so the choice lives in the address. */
export const LinkTabs = ({
	label,
	value,
	options,
	className,
}: {
	label: string
	value: string
	options: readonly { value: string; label: string; href: string }[]
	className?: string
}) => (
	<nav aria-label={label} className={cx('flex gap-1 rounded-[20px] bg-track p-[5px]', className)}>
		{options.map(option => (
			<Link
				key={option.value}
				href={option.href}
				scroll={false}
				aria-current={option.value === value ? 'true' : undefined}
				className={cx(
					'flex min-h-[44px] flex-1 items-center justify-center rounded-2xl px-3.5 text-[15px] font-semibold whitespace-nowrap transition-colors',
					option.value === value ? 'bg-act text-white' : 'text-ink hover:bg-white/60',
				)}
			>
				{option.label}
			</Link>
		))}
	</nav>
)

/** A sentence of the summary, with its drawing. */
export const Line = ({ art, children }: { art: ArtName; children: ReactNode }) => (
	<li className="flex gap-3 py-3">
		<Art name={art} size={28} />
		<p className="min-w-0 flex-1 text-[16.5px] leading-snug">{children}</p>
	</li>
)

/** A bar with a mark where the usual month stands. */
export const UsualBar = ({ now, usual, top, color }: { now: number; usual?: number; top: number; color?: string }) => (
	<span aria-hidden="true" className="relative mt-1.5 block h-2.5 rounded-full bg-track">
		<span
			className="absolute inset-y-0 start-0 rounded-full"
			style={{ width: `${Math.min(100, (now / top) * 100)}%`, background: color ?? 'var(--color-act)' }}
		/>
		{usual ? (
			<span
				className="absolute -inset-y-1 w-[3px] rounded-full bg-ink shadow-[0_0_0_2px_#fff]"
				style={{ insetInlineStart: `min(calc(100% - 3px), ${(usual / top) * 100}%)` }}
			/>
		) : null}
	</span>
)

export const Stat = ({ name, value, tone, sub }: { name: string; value: number; tone?: string; sub?: ReactNode }) => (
	<div>
		<dt className="text-[14.5px] text-mute">{name}</dt>
		<dd className={cx('text-[22px] font-bold leading-tight', tone)}>
			<Money value={value} />
		</dd>
		{sub ? <dd className="text-[13px] text-mute">{sub}</dd> : null}
	</div>
)
