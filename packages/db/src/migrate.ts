import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import pg from 'pg'
import { DB_CASING } from './casing'
import { assertJournalInOrder, readMigrationWhens, readMissingMigrations } from './journal'
import { describeTarget } from './target'

/**
 * Applies drizzle/ to the database. Callers: a production api at
 * boot (apps/api lib/boot-migrations.ts), `bun db:migrate` (the owner's remote
 * dev database, which passes --shared), `bun db:migrate:agent` (the sandbox's
 * yitra_agent) and createTestDatabase's `migrate()`.
 *
 * Two of them can run at once: two agents migrating the sandbox, or an old and
 * a new api during a deploy. Drizzle's migrator takes no lock, and
 * concurrent runs against a fresh database fail every time, even on
 * `CREATE SCHEMA IF NOT EXISTS "drizzle"`. With the advisory lock the others
 * wait, then find nothing left to do.
 */

export const MIGRATIONS_FOLDER = fileURLToPath(new URL('../drizzle', import.meta.url))

/**
 * Any fixed bigint works. It only has to be the same in every process that
 * migrates this database, so it is a constant, not derived from a name that
 * could change between two versions of a rolling deploy.
 */
export const MIGRATION_LOCK_KEY = '4301431054702026'

/** How long a run waits for the lock before it gives up. */
export const MIGRATION_LOCK_TIMEOUT_MS = 5 * 60_000

export interface LockClient {
	query: (text: string, values?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>
}

export interface LockOptions {
	timeoutMs?: number
	pollMs?: number
	log?: (message: string) => void
}

/**
 * Polls pg_try_advisory_lock instead of blocking in pg_advisory_lock, so the
 * wait has a deadline and says what it is waiting for. A plain blocking lock
 * behind a crashed deploy that still holds its connection hangs with no output.
 */
export const acquireMigrationLock = async (client: LockClient, options: LockOptions = {}): Promise<void> => {
	const { timeoutMs = MIGRATION_LOCK_TIMEOUT_MS, pollMs = 1_000, log = () => {} } = options
	const deadline = Date.now() + timeoutMs
	let announced = false

	for (;;) {
		const { rows } = await client.query('select pg_try_advisory_lock($1::bigint) as locked', [MIGRATION_LOCK_KEY])
		if (rows[0]?.locked === true) return

		if (Date.now() + pollMs > deadline) {
			throw new Error(
				`Timed out after ${timeoutMs}ms waiting for the migration lock. Another process is migrating, or died holding it (see pg_locks where locktype = 'advisory').`,
			)
		}
		if (!announced) {
			log('Another process is migrating this database, waiting for it to finish.')
			announced = true
		}
		await new Promise(resolve => setTimeout(resolve, pollMs))
	}
}

export interface MigrateOptions extends LockOptions {
	connectionString: string
	migrationsFolder?: string
}

export interface MigrateDeps {
	/** Opens the migration session. Tests pass a fake; everything else uses pg. */
	createClient?: (config: pg.ClientConfig) => pg.Client
}

export interface MigrateResult {
	/** Migrations this run applied: 0 when the database already had them all (another process got there first). */
	applied: number
}

/** Rows in drizzle's own table, 0 before the first migration (no such table yet). Read under the lock. */
const countApplied = async (client: LockClient): Promise<number> => {
	const { rows } = await client.query("select to_regclass('drizzle.__drizzle_migrations') is not null as present")
	if (rows[0]?.present !== true) return 0
	const counted = await client.query('select count(*)::int as count from drizzle.__drizzle_migrations')
	return Number(counted.rows[0]?.count ?? 0)
}

/**
 * How many of `whens` (this build's journal) the database lacks, or null when it can't say yet: no readable journal,
 * or no migration table (a database never migrated). Read before the lock, with SELECT only.
 */
const missingFrom = async (client: LockClient, whens: readonly number[] | null): Promise<number | null> => {
	if (!whens) return null
	const { rows } = await client.query("select to_regclass('drizzle.__drizzle_migrations') is not null as present")
	if (rows[0]?.present !== true) return null
	return readMissingMigrations(client, whens)
}

/** Whether drizzle-kit has generated anything yet: the journal appears with the first migration. */
export const hasMigrations = (folder: string = MIGRATIONS_FOLDER): boolean =>
	existsSync(join(folder, 'meta', '_journal.json'))

export const runMigrations = async (options: MigrateOptions, deps: MigrateDeps = {}): Promise<MigrateResult> => {
	const { connectionString, migrationsFolder = MIGRATIONS_FOLDER, log = () => {} } = options
	const { createClient = config => new pg.Client(config) } = deps

	// Before the first `bun db:generate` there is nothing to apply, and drizzle would throw on the missing
	// journal. Said out loud, so an empty run is never mistaken for a migrated database.
	if (!hasMigrations(migrationsFolder)) {
		log(`no migrations generated yet (${migrationsFolder} has no meta/_journal.json)`)
		return { applied: 0 }
	}

	// Before anything connects: drizzle would skip an entry whose `when` is older than the last applied one,
	// and say nothing (journal.ts). Refused here, the api's start fails in plain sight with nothing applied.
	assertJournalInOrder(migrationsFolder)

	// One dedicated connection, not the pool: an advisory lock belongs to a
	// session, so the lock and every migration statement share it.
	const client = createClient({
		connectionString,
		application_name: 'migrate',
		connectionTimeoutMillis: 10_000,
		// DDL waiting on a table lock queues every later query on that table behind
		// it. Better for the migration to fail and be retried than to stall the app.
		lock_timeout: 10_000,
	})
	client.on('error', error => log(`connection error: ${error.message}`))

	await client.connect()
	try {
		// Every migration of this build already in, the usual api start: done before anything that needs more than
		// SELECT (the lock, drizzle's CREATE SCHEMA IF NOT EXISTS "drizzle"), so a role that may only read and write
		// rows still boots a production api (apps/api lib/boot-migrations.ts). Anything else takes the lock and lets
		// drizzle decide, a fresh database included.
		if ((await missingFrom(client, readMigrationWhens(migrationsFolder))) === 0) return { applied: 0 }
		await acquireMigrationLock(client, options)
		try {
			const before = await countApplied(client)
			await migrate(drizzle(client, { casing: DB_CASING }), { migrationsFolder })
			return { applied: (await countApplied(client)) - before }
		} finally {
			// A failure here must not replace the migration's own error. If the
			// connection is gone, so is the session, and the lock went with it.
			await client
				.query('select pg_advisory_unlock($1::bigint)', [MIGRATION_LOCK_KEY])
				.catch(error => log(`could not release the migration lock: ${error.message}`))
		}
	} finally {
		await client.end().catch(() => {})
	}
}

/** The database name in a connection string, for the log line (never the whole URL: it may carry a password). */
export const databaseNameOf = (connectionString: string): string | null => {
	try {
		return decodeURIComponent(new URL(connectionString).pathname.replace(/^\//, '')) || null
	} catch {
		return null
	}
}

/** `nothing to apply`, `1 applied`, `3 applied`: the end of a migration's log line. */
export const appliedLabel = (applied: number): string => (applied > 0 ? `${applied} applied` : 'nothing to apply')

if (import.meta.main) {
	const started = Date.now()
	const connectionString = process.env.DATABASE_URL
	if (!connectionString) {
		console.error('[migrate] DATABASE_URL is not set.')
		process.exit(1)
	}
	// The root .env points at the owner's remote dev database. A bare `bun db:migrate` from an agent
	// or a test run must never apply an in-progress migration there: only `bun db:migrate` (the
	// owner's root script, which passes --shared) may. The host is the one pg will dial (target.ts),
	// so a `?host=` param cannot make a remote database look local.
	const target = describeTarget(connectionString)
	if (!target.local && !process.argv.includes('--shared')) {
		console.error(
			`[migrate] refusing to migrate ${target.label}: it is not on this machine. Pass --shared to migrate the shared database.`,
		)
		process.exit(1)
	}
	try {
		console.log(`[migrate] migrating database ${target.label}`)
		const { applied } = await runMigrations({ connectionString, log: message => console.log(`[migrate] ${message}`) })
		console.log(`[migrate] done in ${Date.now() - started}ms (${appliedLabel(applied)})`)
	} catch (error) {
		console.error('[migrate] failed:', error instanceof Error ? error.message : error)
		process.exit(1)
	}
}
