/**
 * One error shape for everything the API answers: `{ error: { code, message, params? } }` (core's errorBody), after
 * Elysia's defaults leak: a validation error echoes the value and the schema, and an
 * unhandled error sends its message, which for a database error holds the query and its parameters. Here:
 * - AppError -> its status and code;
 * - VALIDATION -> 422 INVALID with the paths that failed, never the values;
 * - NOT_FOUND -> 404, PARSE -> 422;
 * - anything else -> 500 INTERNAL, logged (redacted for database errors).
 */
import { AppError, errorBody } from 'core'
import { redactDbError } from 'db'
import { Elysia, ValidationError } from 'elysia'
import type { Logger } from '../lib/logger'

const pathsOf = (error: ValidationError): string[] => {
	try {
		const all = error.all as { path?: string }[]
		return [...new Set(all.map(issue => (issue.path ?? '').replace(/^\//, '').replaceAll('/', '.') || 'root'))].slice(
			0,
			20,
		)
	} catch {
		return ['root']
	}
}

export const errorsPlugin = (logger: Logger) =>
	new Elysia({ name: 'errors' }).onError({ as: 'global' }, ({ code, error, request, status }) => {
		if (typeof code === 'number') return
		if (error instanceof AppError) return status(error.status, error.body())
		switch (code) {
			case 'VALIDATION': {
				if (error instanceof ValidationError && error.type !== 'response')
					return status(422, errorBody('INVALID', undefined, { fields: pathsOf(error).join(',') }))
				logger.error('response failed its own schema', { method: request.method })
				return status(500, errorBody('INTERNAL'))
			}
			case 'NOT_FOUND':
				return status(404, errorBody('NOT_FOUND'))
			case 'PARSE':
				return status(422, errorBody('INVALID', 'The body could not be read'))
			default: {
				logger.error('unhandled error', {
					method: request.method,
					path: new URL(request.url).pathname,
					error: redactDbError(error),
				})
				return status(500, errorBody('INTERNAL'))
			}
		}
	})
