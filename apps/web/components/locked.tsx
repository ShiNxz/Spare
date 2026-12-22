import { cookies } from 'next/headers'
import type { ReactNode } from 'react'
import { AppLock, LockHint } from './app-lock'
import { LOCK_COOKIE } from './settings/lock-cookie'

/** The app lock around everything a signed-in person can open. Without a lock on this device it changes nothing. */
export const Locked = async ({ children }: { children: ReactNode }) => (
	<LockHint on={(await cookies()).has(LOCK_COOKIE)}>
		<AppLock>{children}</AppLock>
	</LockHint>
)
