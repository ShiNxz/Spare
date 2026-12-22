import { type IdEntity, newId } from 'core'
import { type SQL, sql } from 'drizzle-orm'
import { type AnyPgColumn, text, timestamp } from 'drizzle-orm/pg-core'

/**
 * Column helpers shared by every table file. Not
 * re-exported from the schema barrel, which only carries tables, relations
 * and row types.
 */

/** Every timestamp carries its zone. A bare `timestamp` shifts by the server's TZ. */
export const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' })

/** A prefixed id from core (`pay_...`), generated in the app so a row's id is known before the insert. */
export const id = (entity: IdEntity) =>
	text('id')
		.primaryKey()
		.$defaultFn(() => newId(entity))

export const createdAt = () => timestamptz('created_at').notNull().defaultNow()

/**
 * Both values come from the database clock: with the app's clock behind the
 * database's, an update stamped with `new Date()` was
 * EARLIER than the row's creation.
 */
export const updatedAt = () =>
	timestamptz('updated_at')
		.notNull()
		.defaultNow()
		.$onUpdate(() => sql`now()`)

const SAFE_LITERAL = /^[A-Za-z0-9_:.-]+$/

/**
 * `column IN ('a', 'b')` for a CHECK, built from core's constants so the
 * database and the types cannot drift; drizzle-kit sees a changed list and
 * generates the migration. Only for closed sets that guard access or meaning
 * (roles, plans, statuses).
 */
export const oneOf = (column: AnyPgColumn, values: readonly (string | number)[]): SQL => {
	for (const value of values) {
		// The list goes into DDL as raw SQL. Constants only, never user input.
		if (typeof value === 'number' ? !Number.isSafeInteger(value) : !SAFE_LITERAL.test(value)) {
			throw new Error(`Unsafe CHECK literal: ${value}`)
		}
	}
	const literals = values.map(value => (typeof value === 'number' ? String(value) : `'${value}'`))
	return sql`${column} in (${sql.raw(literals.join(', '))})`
}

/** An integer for a CHECK bound, from a constant. Spliced into DDL as a literal: DDL takes no parameters. */
export const intLiteral = (value: number): SQL => {
	if (!Number.isSafeInteger(value)) throw new Error(`Unsafe CHECK integer: ${value}`)
	return sql.raw(String(value))
}

/** `char_length(column) between min and max`, for names and texts with a design limit. */
export const lengthBetween = (column: AnyPgColumn, min: number, max: number): SQL =>
	sql`char_length(${column}) between ${intLiteral(min)} and ${intLiteral(max)}`

/**
 * `column ~ 'pattern'` for a CHECK, from a constant (core's HANDLE_PATTERN,
 * for one), so the database and the TypeBox `pattern` share one source. The
 * pattern goes into DDL as a literal; a quote or backslash-quote would end it.
 */
export const matches = (column: AnyPgColumn, pattern: string): SQL => {
	if (pattern.includes("'")) throw new Error(`Unsafe CHECK pattern: ${pattern}`)
	return sql`${column} ~ ${sql.raw(`'${pattern}'`)}`
}

/**
 * Addresses are stored lowercased (Better Auth's internal adapter lowercases
 * every email it writes), so a unique index on them is case-insensitive.
 */
export const lowercaseEmail = (column: AnyPgColumn, maxLength: number): SQL =>
	sql`${column} = lower(${column}) and char_length(${column}) between 3 and ${intLiteral(maxLength)}`

/** E.164 with the `+`, as Verifly's toE164 writes it. */
export const E164_PATTERN = '^\\+[1-9][0-9]{6,14}$'

/** What `jsonb_typeof` answers, JSON null aside (a missing value is SQL null, never JSON null). */
export type JsonbType = 'object' | 'array' | 'string' | 'number' | 'boolean'

const JSONB_TYPES: readonly JsonbType[] = ['object', 'array', 'string', 'number', 'boolean']

/**
 * The jsonb rule: the right JSON type and a size cap, so a bug that writes a
 * whole payload into a small column fails loudly. A nullable column passes
 * when null. A list of types is for a value whose type depends on another
 * column (site_settings: one row per setting, each its own type).
 */
export const jsonbShape = (
	column: AnyPgColumn,
	type: JsonbType | readonly JsonbType[],
	maxBytes: number,
	{ nullable = false }: { nullable?: boolean } = {},
): SQL => {
	const types = typeof type === 'string' ? [type] : type
	if (types.length === 0 || types.some(candidate => !JSONB_TYPES.includes(candidate))) {
		throw new Error(`Unsafe jsonb type: ${types.join(', ')}`)
	}
	// One type keeps the `=` form every existing CHECK was generated with, so no table sees a migration for it.
	const typeRule =
		types.length === 1
			? sql`jsonb_typeof(${column}) = ${sql.raw(`'${types[0]}'`)}`
			: sql`jsonb_typeof(${column}) in (${sql.raw(types.map(candidate => `'${candidate}'`).join(', '))})`
	const rule = sql`${typeRule} and pg_column_size(${column}) < ${intLiteral(maxBytes)}`
	return nullable ? sql`${column} is null or (${rule})` : rule
}
