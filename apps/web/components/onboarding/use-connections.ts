'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { clientApi } from '@/lib/client'
import type { Connection } from './types'

const EVERY_MS = 3_000

/** Something is still happening there. `needs_otp` with an error stopped, and waits for the person. */
export const isActive = (c: Pick<Connection, 'status' | 'error'>) =>
	c.status === 'queued' || c.status === 'syncing' || (c.status === 'needs_otp' && !c.error)

const stamp = (list: readonly Connection[]) => list.map(c => `${c.id}:${c.status}:${c.transactions}`).join()

/** The person's connections, asked again every few seconds while one is being read and the page is on screen. */
export const useConnections = (initial: Connection[]) => {
	const router = useRouter()
	const [list, setList] = useState(initial)
	const [offline, setOffline] = useState(false)
	const last = useRef(stamp(initial))
	useEffect(() => {
		setList(initial)
		last.current = stamp(initial)
	}, [initial])

	const active = list.some(isActive)
	useEffect(() => {
		if (!active) return
		let timer: ReturnType<typeof setTimeout> | undefined
		let gone = false
		const ask = async () => {
			clearTimeout(timer)
			if (gone || document.hidden) return
			try {
				const res = await clientApi().connections.get()
				if (gone) return
				setOffline(!!res.error)
				if (res.data) {
					setList(res.data)
					if (stamp(res.data) !== last.current) {
						last.current = stamp(res.data)
						router.refresh()
					}
				}
			} catch {
				if (!gone) setOffline(true)
			}
			if (!gone && !document.hidden) timer = setTimeout(ask, EVERY_MS)
		}
		timer = setTimeout(ask, EVERY_MS)
		document.addEventListener('visibilitychange', ask)
		return () => {
			gone = true
			clearTimeout(timer)
			document.removeEventListener('visibilitychange', ask)
		}
	}, [active, router])

	return { list, active, offline: offline && active }
}
