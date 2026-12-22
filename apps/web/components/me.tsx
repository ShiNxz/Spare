'use client'

import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react'
import { clientApi } from '@/lib/client'
import type { Me } from '@/lib/server'

const Context = createContext<{ me: Me; hidden: boolean; toggleHidden: () => void } | null>(null)

/** The signed-in person for client components, and whether amounts are hidden (blurred everywhere through <Money>). */
export const MeProvider = ({ me, children }: { me: Me; children: ReactNode }) => {
	const [hidden, setHidden] = useState(me.settings.hideAmounts)
	useEffect(() => setHidden(me.settings.hideAmounts), [me.settings.hideAmounts])
	// For sheets and toasts, which are drawn outside the div below.
	useEffect(() => {
		document.documentElement.toggleAttribute('data-hide-amounts', hidden)
	}, [hidden])
	const toggleHidden = useCallback(() => {
		setHidden(now => {
			void clientApi().me.patch({ hideAmounts: !now })
			return !now
		})
	}, [])
	return (
		<Context value={{ me, hidden, toggleHidden }}>
			{/* In the server's HTML too, so amounts are hidden before the scripts run and if they never do. */}
			<div className="contents" data-hide-amounts={hidden || undefined}>
				{children}
			</div>
		</Context>
	)
}
export const useMe = () => {
	const value = useContext(Context)
	if (!value) throw new Error('useMe outside MeProvider')
	return value
}
