import { ArrowRight } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { cx } from '../ui'

export const STEPS = 5
export const stepHref = (step: number) => `/onboarding?step=${step}`

/** One step: the progress bar, the way back, the title, the content, and the main action that stays in reach. */
export const Frame = ({
	step,
	back,
	title,
	sub,
	children,
	aside,
	footer,
	wide,
	flow,
}: {
	step: number
	back?: string
	title: ReactNode
	sub?: ReactNode
	children: ReactNode
	/** Beside the content on a computer, after it on a phone. */
	aside?: ReactNode
	footer?: ReactNode
	wide?: boolean
	/** The action comes after the content instead of staying on screen: for a page that must be read first. */
	flow?: boolean
}) => (
	<main
		className={cx(
			'mx-auto flex min-h-dvh w-full max-w-[560px] flex-col px-[22px] pt-[max(1.25rem,env(safe-area-inset-top))] lg:px-8 lg:pt-10',
			wide ? 'lg:max-w-[1120px]' : 'lg:max-w-[960px]',
		)}
	>
		<div className="flex min-h-11 items-center gap-3">
			{back ? (
				<Link
					href={back}
					aria-label="לשלב הקודם"
					className="-ms-2.5 flex size-11 shrink-0 items-center justify-center rounded-full text-act hover:bg-act-soft"
				>
					<ArrowRight size={22} aria-hidden="true" />
				</Link>
			) : null}
			<div role="img" aria-label={`שלב ${step} מתוך ${STEPS}`} className="flex flex-1 gap-1.5">
				{Array.from({ length: STEPS }, (_, i) => (
					<span key={i} className={cx('h-[7px] flex-1 rounded', i < step ? 'bg-act' : 'bg-act-pale/70')} />
				))}
			</div>
		</div>
		<header className="mt-4 mb-5">
			<h1 className="text-[29px] leading-tight font-bold">{title}</h1>
			{sub ? <p className="mt-2 text-mute">{sub}</p> : null}
		</header>
		<div
			className={cx(
				// What gets the focus must not end up under the action that stays at the bottom.
				'flex flex-col gap-4 pb-6 [&_a]:scroll-mb-32 [&_button]:scroll-mb-32 [&_input]:scroll-mb-32 [&_select]:scroll-mb-32',
				!!aside && 'lg:grid lg:items-start lg:gap-6',
				!!aside && (wide ? 'lg:grid-cols-[1.35fr_1fr]' : 'lg:grid-cols-[1.5fr_1fr]'),
			)}
		>
			<div className="flex min-w-0 flex-col gap-4">{children}</div>
			{aside ? <div className="flex min-w-0 flex-col gap-4">{aside}</div> : null}
		</div>
		{footer ? (
			<div
				className={cx(
					'z-10 -mx-[22px] mt-auto flex flex-col gap-2 bg-bg px-[22px] pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center lg:-mx-8 lg:mt-0 lg:items-start lg:px-8 lg:pb-8 lg:[&>*]:w-auto lg:[&>*]:min-w-72',
					flow ? '' : 'sticky bottom-0',
				)}
			>
				{footer}
			</div>
		) : null}
	</main>
)
