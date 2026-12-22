'use client'

import { useEffect, useRef } from 'react'
import { Toaster, useSonner } from 'sonner'

/**
 * The toasts, in the browser's top layer: an open <dialog> covers everything outside it, so each new toast lifts this
 * box above whatever sheet is open.
 */
export const Toasts = () => {
	const { toasts } = useSonner()
	const box = useRef<HTMLDivElement>(null)
	const newest = toasts[0]?.id
	useEffect(() => {
		const element = box.current
		if (!element?.showPopover) return
		if (element.matches(':popover-open')) element.hidePopover()
		if (newest !== undefined) element.showPopover()
	}, [newest])
	return (
		<div ref={box} popover="manual" className="toasts">
			<Toaster
				dir="rtl"
				position="top-center"
				richColors
				toastOptions={{ style: { fontFamily: 'inherit', borderRadius: 18, fontSize: 15 } }}
			/>
		</div>
	)
}
