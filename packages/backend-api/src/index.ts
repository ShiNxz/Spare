/** The typed client of our API (Eden). Days stay strings: `parseDate` off. */
import { treaty } from '@elysiajs/eden'
import type { Treaty } from '@elysiajs/eden'
import type { App } from 'api'

export type Api = Treaty.Create<App>['api']

/**
 * Eden answers any property with another path, `then` included, so an async function that returns this client would
 * have it awaited as a promise that never settles. `then` is held back.
 */
export const api = (url: string, headers?: () => Record<string, string>): Api => {
	const client = (
		treaty<App>(url, {
			fetch: { credentials: 'include' },
			...(headers ? { headers } : {}),
			parseDate: false,
		}) as Treaty.Create<App>
	).api
	return new Proxy(client, { get: (target, name) => (name === 'then' ? undefined : Reflect.get(target, name)) }) as Api
}
