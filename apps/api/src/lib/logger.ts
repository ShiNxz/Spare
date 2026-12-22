/**
 * A small structured logger: one line per call, JSON in production, readable in dev. Fields only; callers never
 * pass request bodies, keys, MPLs, buyer keys or client secrets.
 */
import { redactDbError } from 'db'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface Logger {
	debug(message: string, fields?: Record<string, unknown>): void
	info(message: string, fields?: Record<string, unknown>): void
	warn(message: string, fields?: Record<string, unknown>): void
	error(message: string, fields?: Record<string, unknown>): void
}

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 }

const plain = (value: unknown): unknown => {
	if (value instanceof Error) {
		// A database error's own message holds the values of the query: names, amounts.
		const { name, message } = redactDbError(value)
		return { name, message: message.slice(0, 500) }
	}
	return value
}

export const createLogger = (options: { json: boolean; level?: LogLevel; service: string }): Logger => {
	const min = ORDER[options.level ?? 'info']
	const write = (level: LogLevel, message: string, fields: Record<string, unknown> = {}) => {
		if (ORDER[level] < min) return
		const clean = Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, plain(value)]))
		const out = level === 'error' || level === 'warn' ? console.error : console.log
		if (options.json)
			out(JSON.stringify({ level, service: options.service, message, ...clean, at: new Date().toISOString() }))
		else {
			const rest = Object.keys(clean).length ? ` ${JSON.stringify(clean)}` : ''
			out(`[${options.service}] ${level} ${message}${rest}`)
		}
	}
	return {
		debug: (message, fields) => write('debug', message, fields),
		info: (message, fields) => write('info', message, fields),
		warn: (message, fields) => write('warn', message, fields),
		error: (message, fields) => write('error', message, fields),
	}
}

/** For tests: nothing printed. */
export const silentLogger: Logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} }
