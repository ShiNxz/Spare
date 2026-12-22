import { type Api, api } from 'backend-api'
import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { cache } from 'react'
import { signInFor } from './next-path'

const API_URL = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4601'

/** The typed client for server components: it forwards the visitor's cookie to the API. One per request. */
export const serverApi = cache(async (): Promise<Api> => {
	const cookie = (await cookies()).toString()
	return api(API_URL, () => ({ cookie }))
})

type Result<T> = { data: T | null; error: { status: unknown; value: unknown } | null }

/** The signed-in person, or null when signed out. Once per request. */
export const getMe = cache(async () => {
	const res = await (await serverApi()).me.get()
	if (res.error) {
		if (Number(res.error.status) === 401) return null
		throw new Error(`API ${String(res.error.status)} on /me`)
	}
	return res.data
})
export type Me = NonNullable<Awaited<ReturnType<typeof getMe>>>

/** The signed-in person, or sign-in that comes back to `path`. */
export const requireMe = async (path: string): Promise<Me> => {
	const me = await getMe()
	if (!me) redirect(signInFor(path))
	return me
}

/**
 * Data, or the page that fits the error: sign-in for 401 (coming back to `path`), the 404 page for anything the viewer
 * cannot see or an id that is not one (422). Anything else is a real failure for the error page.
 */
export const must = <T>(res: Result<T>, path: string): T => {
	if (res.error) {
		const status = Number(res.error.status)
		if (status === 401) redirect(signInFor(path))
		if (status === 404 || status === 422) notFound()
		throw new Error(`API ${status} on ${path}`)
	}
	return res.data as T
}

export type Search = Record<string, string | string[] | undefined>
/** A search param as one string. */
export const one = (value: string | string[] | undefined): string | undefined =>
	typeof value === 'string' && value ? value : undefined
