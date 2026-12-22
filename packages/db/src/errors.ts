/**
 * Database errors that are safe to log and to keep around.
 *
 * drizzle wraps every failed query in an error whose message is
 * `Failed query: <sql>\nparams: <every bound value>`, and those values include
 * session tokens, OAuth tokens and invite token hashes. pg's own error adds
 * `detail`, which quotes key values ("Key (token)=(...) already exists") and
 * whole rows ("Failing row contains (...)"). Logging either one, or returning
 * its message, leaks them.
 *
 * `redactDbError` keeps what a person debugging needs: the SQL text (with $1
 * placeholders), the SQLSTATE, and the constraint, table and column names.
 */
export class DbError extends Error {
	override name = 'DbError'
	/** SQLSTATE, e.g. '23505' for a unique violation. */
	readonly code: string | undefined
	readonly constraint: string | undefined
	readonly table: string | undefined
	readonly column: string | undefined
	/** The SQL text. Never the parameters. */
	readonly query: string | undefined

	constructor(
		message: string,
		fields: { code?: string; constraint?: string; table?: string; column?: string; query?: string } = {},
	) {
		super(message)
		this.code = fields.code
		this.constraint = fields.constraint
		this.table = fields.table
		this.column = fields.column
		this.query = fields.query
	}
}

interface PgErrorLike {
	code: string
	message: string
	constraint?: string
	table?: string
	column?: string
}

interface QueryErrorLike {
	query: string
	params: readonly unknown[]
}

const SQLSTATE = /^[0-9A-Z]{5}$/

// pg's DatabaseError always has a severity; a Node system error ('EPIPE') has a
// five-letter code too, but no severity.
const isPgError = (value: unknown): value is PgErrorLike => {
	if (value instanceof DbError) return value.code !== undefined
	if (typeof value !== 'object' || value === null) return false
	const candidate = value as { code?: unknown; severity?: unknown; message?: unknown }
	return (
		typeof candidate.code === 'string' &&
		SQLSTATE.test(candidate.code) &&
		typeof candidate.severity === 'string' &&
		typeof candidate.message === 'string'
	)
}

// drizzle's DrizzleQueryError, matched by shape: it has no entityKind, and an
// app on a second copy of drizzle-orm would fail an instanceof check.
const isQueryError = (value: unknown): value is QueryErrorLike =>
	typeof value === 'object' &&
	value !== null &&
	typeof (value as QueryErrorLike).query === 'string' &&
	Array.isArray((value as QueryErrorLike).params)

/** The error and its causes, outermost first. Better Auth and others wrap the driver's error. */
const causeChain = (error: unknown): unknown[] => {
	const chain: unknown[] = []
	let current = error
	while (current !== null && current !== undefined && chain.length < 8 && !chain.includes(current)) {
		chain.push(current)
		current = typeof current === 'object' ? (current as { cause?: unknown }).cause : undefined
	}
	return chain
}

/** Shorter values are not worth hiding, and would mangle ordinary words in the message. */
const MIN_REDACTED_LENGTH = 4

const secretsIn = (params: readonly unknown[]): string[] => {
	const found = new Set<string>()
	const visit = (value: unknown, depth: number) => {
		if (value === null || value === undefined || depth > 4) return
		if (typeof value === 'string') {
			if (value.length >= MIN_REDACTED_LENGTH) found.add(value)
		} else if (typeof value === 'number' || typeof value === 'bigint') {
			visit(String(value), depth)
		} else if (Array.isArray(value)) {
			for (const item of value) visit(item, depth + 1)
		} else if (typeof value === 'object' && !(value instanceof Date)) {
			// jsonb goes to pg as a JSON string.
			visit(JSON.stringify(value), depth)
			for (const item of Object.values(value)) visit(item, depth + 1)
		}
	}
	for (const param of params) visit(param, 0)
	// Longest first, so a value containing another is removed whole.
	return [...found].sort((a, b) => b.length - a.length)
}

const redactText = (text: string, secrets: readonly string[], code: string | undefined): string => {
	let out = text
	for (const secret of secrets) out = out.replaceAll(secret, '[redacted]')
	// Data exceptions (class 22) quote the offending input in the message itself:
	// `invalid input syntax for type integer: "<value>"`. The value may be a
	// param we never saw (a raw pg query), so every quoted part goes.
	if (code?.startsWith('22')) out = out.replace(/"(?:[^"]|"")*"/g, '"[redacted]"')
	return out
}

const stackFrames = (stack: unknown): string =>
	typeof stack === 'string'
		? stack
				.split('\n')
				.filter(line => /^\s+at /.test(line))
				.join('\n')
		: ''

/**
 * A copy of a database error that is safe to log or attach to a response:
 * bound parameters and pg's `detail` are gone, the SQL text, SQLSTATE and
 * constraint stay. Errors that did not come from the database are returned
 * unchanged. Idempotent.
 */
export const redactDbError = (error: unknown): Error => {
	if (error instanceof DbError) return error

	const chain = causeChain(error)
	const pgError = chain.find(isPgError)
	const queryError = chain.find(isQueryError)

	if (!pgError && !queryError) return error instanceof Error ? error : new Error(String(error))

	const secrets = queryError ? secretsIn(queryError.params) : []
	// Prefer pg's message. Without one (the connection failed), the first cause
	// below the query wrapper says why.
	const reason =
		pgError?.message ??
		chain
			.slice(chain.indexOf(queryError) + 1)
			.map(link => (link instanceof Error ? link.message : undefined))
			.find(message => Boolean(message)) ??
		'Database query failed'

	// Strings only: under Bun every Error also carries a numeric `line` and
	// `column` (its source position), which is not the pg column name.
	const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : undefined)
	const code = pgError?.code
	const constraint = text(pgError?.constraint)
	const tags = [code, constraint].filter(Boolean).join(', ')
	const query = queryError?.query
	const message = `${redactText(reason, secrets, code)}${tags ? ` (${tags})` : ''}${query ? `\nquery: ${query}` : ''}`

	const redacted = new DbError(message, {
		code,
		constraint,
		table: text(pgError?.table),
		column: text(pgError?.column),
		query,
	})
	// The stack starts with the message, and the original message holds the
	// params. Keep only the frames.
	const frames = stackFrames(error instanceof Error ? error.stack : undefined)
	redacted.stack = `${redacted.name}: ${message}${frames ? `\n${frames}` : ''}`
	return redacted
}

/** The SQLSTATE of a database error anywhere in the cause chain, e.g. '23503' for a foreign key violation. */
export const dbErrorCode = (error: unknown): string | undefined => causeChain(error).find(isPgError)?.code

/**
 * A unique violation, optionally on one named constraint (`user_handle_unique`).
 * Works on the raw drizzle error, the pg error, or a redacted one.
 */
export const isUniqueViolation = (error: unknown, constraint?: string): boolean =>
	causeChain(error).some(
		link => isPgError(link) && link.code === '23505' && (constraint === undefined || link.constraint === constraint),
	)
