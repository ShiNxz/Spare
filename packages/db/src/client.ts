import { BRAND_SLUG } from 'core'
import type { ExtractTablesWithRelations } from 'drizzle-orm'
import { drizzle, type NodePgDatabase, type NodePgQueryResultHKT } from 'drizzle-orm/node-postgres'
import type { PgDatabase, PgTransaction } from 'drizzle-orm/pg-core'
import pg from 'pg'
import { DB_CASING } from './casing'
import * as schema from './schema/index'

export type Schema = typeof schema
export type Database = NodePgDatabase<Schema> & { $client: pg.Pool }

/**
 * What a query helper runs on: the shared database or an open transaction.
 * Helpers take one of these so callers can compose them inside a transaction.
 */
export type Executor = PgDatabase<NodePgQueryResultHKT, Schema, ExtractTablesWithRelations<Schema>>

/**
 * An open transaction, and nothing else. Helpers whose correctness depends on
 * transaction scope (an advisory xact lock, for one) take this instead of an
 * Executor, so handing them the pool-backed `db` is a type error: there, each
 * statement is its own transaction and the lock is gone before the next one.
 */
export type Transaction = PgTransaction<NodePgQueryResultHKT, Schema, ExtractTablesWithRelations<Schema>>

export interface DatabaseOptions {
	connectionString: string
	/** Per process. Every API instance holds its own pool. */
	max?: number
	/** Shown in pg_stat_activity, so a stuck query names the service that sent it. */
	applicationName?: string
	/** Enforced by the server, which actually cancels the query. */
	statementTimeoutMs?: number
	/**
	 * How long to wait for a connection, and for a free client on a busy pool.
	 * 10s by default; a far database (the owner's remote dev one) may need more.
	 */
	connectionTimeoutMs?: number
	/** Where connection errors (idle or checked-out clients) go. Defaults to console.error. */
	onError?: (error: Error) => void
	/**
	 * Retry a read once when its connection fails (on by default). Only single
	 * statements on the pool that change nothing (a SELECT or WITH with no
	 * write, lock or sequence in it); never a write, never a statement inside
	 * a transaction (those run on a checked-out client). See `retryingQuery`.
	 */
	retryReads?: boolean
	/** Told about each retry, for the log (the statement text is never passed: it can carry nothing secret, but it is noise). */
	onRetry?: (error: Error) => void
}

export const DEFAULT_POOL_MAX = 10
export const DEFAULT_STATEMENT_TIMEOUT_MS = 30_000
export const DEFAULT_CONNECTION_TIMEOUT_MS = 10_000
/** A read that lost its connection waits this long before its one retry: long enough for a reset to clear. */
export const READ_RETRY_DELAY_MS = 250

/**
 * Connection failures, not query failures: the socket was reset or refused,
 * the connect timed out, or the server went away (SQLSTATE class 08,
 * 57P01-57P03). A statement that never reached the server is safe to
 * send again when it only reads. A statement timeout (57014) is not one of
 * these: the server ran it.
 */
export const isConnectionError = (error: unknown): boolean => {
	if (!(error instanceof Error)) return false
	const code = (error as { code?: unknown }).code
	if (typeof code === 'string') {
		if (['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH'].includes(code))
			return true
		if (code.startsWith('08') || code === '57P01' || code === '57P02' || code === '57P03') return true
	}
	return /connection terminated|timeout exceeded when trying to connect|connection error and is not queryable|connection ended unexpectedly|socket hang up/i.test(
		error.message.slice(0, 500),
	)
}

// Anything that writes, locks, takes a sequence value or has a side effect makes a statement unsafe to repeat.
const NOT_A_PURE_READ =
	/\b(?:insert|update|delete|merge|truncate|copy|alter|create|drop|grant|revoke|lock|call|do|nextval|setval|pg_advisory_\w{1,30}|set_config|refresh|vacuum|analyze|notify|listen|unlisten|prepare|execute|discard|reset|set)\b|\bfor\s{1,5}(?:no\s{1,5}key\s{1,5})?update\b|\bfor\s{1,5}(?:key\s{1,5})?share\b/i

/** Whether a statement only reads, so sending it twice is the same as sending it once. */
export const isIdempotentRead = (text: string): boolean => {
	// Our own SQL, but still bounded: the checks run on at most 20k characters, and longer statements aren't retried.
	if (text.length > 20_000) return false
	const head = text.replace(/^(?:\s|--[^\n]{0,500}\n|\/\*[^*]{0,500}\*\/)+/, '')
	if (!/^(?:select|with)\b/i.test(head)) return false
	return !NOT_A_PURE_READ.test(text)
}

const statementText = (query: unknown): string | null => {
	if (typeof query === 'string') return query
	const text = (query as { text?: unknown } | null)?.text
	return typeof text === 'string' ? text : null
}

type PoolQuery = pg.Pool['query']

/**
 * `pool.query` with one retry for reads whose connection failed. Only the
 * promise form (Drizzle's): a callback caller gets the original behaviour.
 * Writes are never retried, even on a reset: the server may have committed
 * before the socket died, and a second insert or charge is worse than an
 * error.
 */
export const retryingQuery = (
	query: PoolQuery,
	options: { delayMs?: number; onRetry?: (error: Error) => void } = {},
): PoolQuery =>
	((...args: unknown[]) => {
		const run = () => (query as (...values: unknown[]) => unknown)(...args)
		if (args.some(arg => typeof arg === 'function')) return run()
		const text = statementText(args[0])
		const first = run() as Promise<unknown>
		if (!text || !isIdempotentRead(text)) return first
		return first.catch(async (error: unknown) => {
			if (!isConnectionError(error)) throw error
			options.onRetry?.(error as Error)
			await new Promise(resolve => setTimeout(resolve, options.delayMs ?? READ_RETRY_DELAY_MS))
			return run()
		})
	}) as PoolQuery

export const poolConfig = (options: DatabaseOptions): pg.PoolConfig => ({
	connectionString: options.connectionString,
	max: options.max ?? DEFAULT_POOL_MAX,
	application_name: options.applicationName ?? BRAND_SLUG,
	// Without it, connecting to a host that does not answer waits on the OS TCP
	// timeout (over a minute), and every request queues behind it. pg-pool also
	// applies it to checking a client out, so it caps waiting on a busy pool.
	connectionTimeoutMillis: options.connectionTimeoutMs ?? DEFAULT_CONNECTION_TIMEOUT_MS,
	idleTimeoutMillis: 30_000,
	// Load balancers and NAT drop idle TCP connections silently; keepalive finds
	// out before a query is sent down a dead socket.
	keepAlive: true,
	keepAliveInitialDelayMillis: 10_000,
	// Recycle connections so a failover or DNS change is picked up, and server
	// backends do not grow forever.
	maxLifetimeSeconds: 30 * 60,
	statement_timeout: options.statementTimeoutMs ?? DEFAULT_STATEMENT_TIMEOUT_MS,
	// A transaction left open holds its locks and blocks everything behind it.
	idle_in_transaction_session_timeout: 60_000,
})

/** The pool settings the env may set (all optional; the apps also declare them in their env schemas). */
export interface PoolEnv {
	DATABASE_POOL_MAX?: string | number | undefined
	DATABASE_CONNECT_TIMEOUT_MS?: string | number | undefined
	DATABASE_STATEMENT_TIMEOUT_MS?: string | number | undefined
}

const positiveInt = (name: string, raw: string | number | undefined, max: number): number | undefined => {
	if (raw === undefined || raw === '') return undefined
	const value = Number(raw)
	if (!Number.isInteger(value) || value < 1 || value > max) {
		throw new Error(`${name} must be a positive integer, at most ${max}, got "${raw}".`)
	}
	return value
}

/**
 * Pool size and timeouts from the env: `DATABASE_POOL_MAX`,
 * `DATABASE_CONNECT_TIMEOUT_MS` (connecting and waiting for a free client;
 * 10 s by default, raise it for a far database) and
 * `DATABASE_STATEMENT_TIMEOUT_MS` (the server cancels a statement past it;
 * 30 s by default).
 */
export const poolOptionsFromEnv = (
	env: PoolEnv,
): Pick<DatabaseOptions, 'max' | 'connectionTimeoutMs' | 'statementTimeoutMs'> => {
	const max = positiveInt('DATABASE_POOL_MAX', env.DATABASE_POOL_MAX, 500)
	const connectionTimeoutMs = positiveInt('DATABASE_CONNECT_TIMEOUT_MS', env.DATABASE_CONNECT_TIMEOUT_MS, 120_000)
	const statementTimeoutMs = positiveInt('DATABASE_STATEMENT_TIMEOUT_MS', env.DATABASE_STATEMENT_TIMEOUT_MS, 600_000)
	return {
		...(max !== undefined ? { max } : {}),
		...(connectionTimeoutMs !== undefined ? { connectionTimeoutMs } : {}),
		...(statementTimeoutMs !== undefined ? { statementTimeoutMs } : {}),
	}
}

/** Reads and checks the env at first use, never at import. */
export const databaseOptionsFromEnv = (env: Record<string, string | undefined> = process.env): DatabaseOptions => {
	const connectionString = env.DATABASE_URL
	if (!connectionString) throw new Error('DATABASE_URL is not set. The database client needs a Postgres URL.')
	return { connectionString, ...poolOptionsFromEnv(env) }
}

const logPoolError = (error: Error) => console.error('[db] connection error:', error.message)

export const createDatabase = (options: DatabaseOptions): { db: Database; pool: pg.Pool } => {
	const pool = new pg.Pool(poolConfig(options))

	// Postgres restarting, the network blinking, or the server ending a session
	// (idle_in_transaction_session_timeout above) surfaces as 'error' on the
	// client. An EventEmitter 'error' with no listener throws: in cs2watch a
	// two-second database blip killed the API for good, and under Bun 1.4 it is
	// reported as uncaught and the process exits 1 at shutdown.
	//
	// The pool's own 'error' event only covers IDLE clients: pg-pool removes its
	// listener while a client is checked out, e.g. held by a transaction. So every
	// client also gets a permanent listener of its own. Whatever query was
	// running still rejects with the real error; this only stops the emitter from
	// throwing. An idle client triggers both listeners, hence the dedupe.
	const onError = options.onError ?? logPoolError
	const reported = new WeakSet<Error>()
	const report = (error: Error) => {
		if (reported.has(error)) return
		reported.add(error)
		onError(error)
	}
	pool.on('error', report)
	pool.on('connect', client => client.on('error', report))

	// One retry for reads that lost their connection (a restarting server); never for writes.
	if (options.retryReads !== false) {
		pool.query = retryingQuery(pool.query.bind(pool), options.onRetry ? { onRetry: options.onRetry } : {})
	}

	return { db: drizzle(pool, { schema, casing: DB_CASING }), pool }
}

let shared: { db: Database; pool: pg.Pool } | null = null

/** The process-wide database, created on first call. pg connects on the first query, not here. */
export const getDb = (): Database => {
	shared ??= createDatabase(databaseOptionsFromEnv())
	return shared.db
}

export const getPool = (): pg.Pool => getDb().$client

export const isDbOpen = (): boolean => shared !== null

/** For graceful shutdown and tests. The next getDb() opens a fresh pool. */
export const closeDb = async (): Promise<void> => {
	const current = shared
	shared = null
	await current?.pool.end()
}

/**
 * The shared database as a plain import. Nothing is created until a property is
 * read, so importing this package (tests, types, drizzle-kit) needs no
 * DATABASE_URL.
 *
 * Reads forward to the real instance and methods run with the proxy as `this`,
 * which forwards again, so it behaves like the drizzle object, instanceof
 * included. Hand `getDb()` to anything that keys on object identity.
 */
export const db: Database = new Proxy({} as Database, {
	get: (_, key) => Reflect.get(getDb(), key),
	has: (_, key) => Reflect.has(getDb(), key),
	getPrototypeOf: () => Reflect.getPrototypeOf(getDb()),
})
