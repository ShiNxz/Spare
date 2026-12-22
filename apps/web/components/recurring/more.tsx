'use client'

import { ChevronDown } from 'lucide-react'
import { Children, type ReactNode, useState } from 'react'
import { Button, Rows } from '@/components/ui'

/** A list that starts short, with a button for the rest. */
export const More = ({ first, children }: { first: number; children: ReactNode }) => {
	const [open, setOpen] = useState(false)
	const rows = Children.toArray(children)
	// One hidden row would only trade a row for a button.
	const rest = rows.length > first + 1 ? rows.length - first : 0
	return (
		<>
			<Rows>{open || !rest ? rows : rows.slice(0, first)}</Rows>
			{rest ? (
				<Button
					variant="quiet"
					size="sm"
					wide
					aria-expanded={open}
					onClick={() => setOpen(v => !v)}
					className="min-h-11"
				>
					{open ? 'להציג פחות' : `להציג עוד ${rest}`}
					<ChevronDown size={18} aria-hidden="true" className={open ? 'rotate-180' : ''} />
				</Button>
			) : null}
		</>
	)
}
