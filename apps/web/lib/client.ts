'use client'

import { type Api, api } from 'backend-api'
import { useRouter } from 'next/navigation'
import { useCallback, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { momentText } from './format'

/** The typed client in the browser: same origin, the proxy forwards /api with the session cookie. */
export const clientApi = (): Api => api(window.location.origin)

const LINES: Record<string, string> = {
	UNAUTHORIZED: 'צריך להיכנס מחדש',
	FORBIDDEN: 'אין לך הרשאה לזה',
	NOT_FOUND: 'זה כבר לא קיים',
	INVALID: 'משהו בפרטים לא תקין. כדאי לבדוק ולנסות שוב',
	CONFLICT: 'זה כבר השתנה. צריך לרענן ולנסות שוב',
	RATE_LIMITED: 'יותר מדי ניסיונות. צריך לחכות דקה ולנסות שוב',
	NOT_CONFIGURED: 'זה עוד לא הוגדר בשרת',
	BAD_CREDENTIALS: 'הבנק לא קיבל את פרטי הכניסה. צריך לעדכן אותם',
	ALREADY_IN_HOUSEHOLD: 'יש לך כבר בית משותף. צריך לצאת ממנו קודם',
	INVITE_INVALID: 'ההזמנה פגה או שכבר השתמשו בה',
	AI_OFF: 'מנהל הכספים כבוי. אפשר להפעיל אותו בהגדרות',
	AI_UNAVAILABLE: 'מנהל הכספים לא ענה. אפשר לנסות שוב בעוד דקה',
	PUSH_UNSUPPORTED: 'הדפדפן הזה לא תומך בהתראות',
}

const bodyOf = (error: unknown) => {
	const value = (error as { value?: unknown } | null)?.value ?? error
	const inner = value && typeof value === 'object' && 'error' in value ? (value as { error: unknown }).error : value
	return inner && typeof inner === 'object' && 'code' in inner
		? (inner as { code: unknown; params?: Record<string, unknown> })
		: null
}
export const errorCode = (error: unknown): string | null => {
	const body = bodyOf(error)
	return body ? String(body.code) : null
}
/** Why a RATE_LIMITED was one, when the API says. */
export const errorReason = (error: unknown): string | null => {
	const reason = bodyOf(error)?.params?.reason
	return typeof reason === 'string' ? reason : null
}

/** The body fields a 422 is about. */
export const errorFields = (error: unknown): string[] => {
	const fields = bodyOf(error)?.params?.fields
	return typeof fields === 'string' ? fields.split(',') : []
}

/** The money manager's allowance for the day is used up, by this person or by everyone here together. */
export const aiBudgetText = (retryAt: string | null) =>
	`מנהל הכספים הגיע למכסה של היום. אפשר לשאול שוב ${retryAt ? momentText(retryAt) : 'מחר'}`

/** The Hebrew line for an API error. The API's own sentence is English, for logs, so it is never shown. */
export const errorText = (error: unknown): string => {
	const code = errorCode(error)
	const at = bodyOf(error)?.params?.retryAt
	const retryAt = typeof at === 'string' ? at : null
	if (errorReason(error) === 'ai_budget') return aiBudgetText(retryAt)
	if (errorReason(error) === 'bank_wait') return 'הבנק נקרא לפני כמה דקות. צריך לחכות עד עשר דקות בין קריאה לקריאה'
	if (errorReason(error) === 'bank_day')
		return `היו יותר מדי ניסיונות כניסה ביום אחד. אפשר לנסות שוב ${retryAt ? momentText(retryAt) : 'מחר'}`
	if (errorReason(error) === 'bank_connections') return 'נוספו היום יותר מדי חיבורים. אפשר להמשיך מחר'
	if (errorReason(error) === 'full') return 'הגענו למספר המרבי שאפשר לשמור כאן. כדי להוסיף צריך קודם למחוק משהו'
	if (code && LINES[code]) return LINES[code]
	const status = Number((error as { status?: unknown } | null)?.status)
	if (status >= 502 && status <= 504) return 'השרת לא זמין כרגע. אפשר לנסות שוב בעוד רגע'
	return 'משהו השתבש. אפשר לנסות שוב'
}

type Reply<T> = { data: T | null; error: unknown }

/**
 * Runs one API call from a tap: `busy` while it runs, a toast when it fails, `done` said when it works, and the
 * server-rendered page refreshed. `lines` says some errors in this screen's own words. Resolves to the data, or null when it failed.
 */
export const useAct = () => {
	const router = useRouter()
	const [running, setRunning] = useState(false)
	const [refreshing, startTransition] = useTransition()
	const act = useCallback(
		async <T>(
			call: (api: Api) => Promise<Reply<T>>,
			options: { done?: string; refresh?: boolean; lines?: Record<string, string> } = {},
		): Promise<T | null> => {
			setRunning(true)
			try {
				const res = await call(clientApi())
				if (res.error) {
					toast.error(options.lines?.[errorCode(res.error) ?? ''] ?? errorText(res.error))
					return null
				}
				if (options.done) toast.success(options.done)
				if (options.refresh !== false) startTransition(() => router.refresh())
				return res.data
			} catch {
				toast.error('אין חיבור לשרת. אפשר לנסות שוב')
				return null
			} finally {
				setRunning(false)
			}
		},
		[router],
	)
	return { act, busy: running || refreshing }
}
