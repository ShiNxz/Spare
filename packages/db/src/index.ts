/**
 * Drizzle schema, the database factory, migrations and safe database errors. Migrations live in drizzle/ and are
 * applied by `bun db:migrate` (the local cluster) or by the api at boot in production. test-database.ts is not
 * exported: integration tests import it by path.
 */
export * from './casing'
export * from './client'
export * from './errors'
export {
	acquireMigrationLock,
	appliedLabel,
	hasMigrations,
	type MigrateOptions,
	type MigrateResult,
	MIGRATION_LOCK_KEY,
	MIGRATIONS_FOLDER,
	runMigrations,
} from './migrate'
export * from './schema/index'
export { connectionTarget, describeTarget, isLoopbackDatabaseUrl } from './target'

// The query operators, re-exported so apps build queries against this package's copy of drizzle-orm. Under the
// isolated linker an app importing drizzle-orm itself must declare it, and can end up on a second copy.
export {
	type AnyColumn,
	and,
	asc,
	count,
	desc,
	eq,
	exists,
	getTableColumns,
	gt,
	gte,
	ilike,
	inArray,
	isNotNull,
	isNull,
	lt,
	lte,
	notExists,
	ne,
	not,
	notInArray,
	or,
	type SQL,
	sql,
	sum,
} from 'drizzle-orm'
