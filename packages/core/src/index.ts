export * from './alerts'
export * from './brand'
export * from './categorize'
export * from './dates'
export * from './demo'
export * from './errors'
export * from './finance-types'
export * from './forecast'
export * from './ids'
export * from './money'
export * from './recurring'
export * from './shopping'
export * from './split'
export * from './vocab'
export interface RateLimit {
	windowMs: number
	max: number
}
/**
 * Browsers' own push services: a subscription's endpoint must be on one, so a send never reaches our network. Only a
 * plain host name: web-push reads the address with the old `url.parse`, which ends the host at a quote.
 */
export const isPushEndpoint = (value: string): boolean => {
	try {
		const { protocol, hostname, port, username, password } = new URL(value)
		return (
			protocol === 'https:' &&
			port === '' &&
			username === '' &&
			password === '' &&
			/^[a-z0-9.-]+$/.test(hostname) &&
			/(^|\.)(fcm\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/.test(hostname)
		)
	} catch {
		return false
	}
}
