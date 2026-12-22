'use client'

import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui'
import { useAct } from '@/lib/client'

type Kind = 'payment' | 'recurring'

/** The two answers to "is this the same payment?". */
export const SameActions = ({ kind, typed, bank }: { kind: Kind; typed: string; bank: string }) => {
	const { act, busy } = useAct()
	const router = useRouter()
	const yes = async () => {
		const done = await act(
			api =>
				kind === 'payment'
					? api.transactions({ id: typed }).same.post({ with: bank })
					: api.recurring({ id: typed }).same.post({ with: bank }),
			{ done: 'נספר פעם אחת' },
		)
		// The typed automatic payment has no page of its own any more.
		if (done && window.location.pathname === `/recurring/${typed}`) router.replace(`/recurring/${bank}`)
	}
	return (
		<div className="flex gap-2 sm:max-w-sm">
			<Button size="sm" variant="primary" disabled={busy} className="min-h-11 flex-1" onClick={yes}>
				כן
			</Button>
			<Button
				size="sm"
				variant="outline"
				disabled={busy}
				className="min-h-11 flex-1"
				onClick={() =>
					act(
						api =>
							kind === 'payment'
								? api.transactions({ id: typed }).apart.post({ with: bank })
								: api.recurring({ id: typed }).apart.post({ with: bank }),
						{ done: 'שניהם נספרים' },
					)
				}
			>
				לא
			</Button>
		</div>
	)
}

/** Takes the answer back: both are real, and both count from now on. */
export const NotSame = ({ kind, id }: { kind: Kind; id: string }) => {
	const { act, busy } = useAct()
	return (
		<button
			type="button"
			disabled={busy}
			onClick={() =>
				act(api => (kind === 'payment' ? api.transactions({ id }).apart.post() : api.recurring({ id }).apart.post()), {
					done: 'שני התשלומים נספרים',
				})
			}
			className="-my-2 py-2 font-semibold text-act underline-offset-2 hover:underline disabled:opacity-60"
		>
			אלה שני תשלומים שונים
		</button>
	)
}
