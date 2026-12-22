import pg from 'pg'
import { createDatabase, type Database } from './client'
import { type MigrateResult, runMigrations } from './migrate'
import { connectionTarget, isLoopbackDatabaseUrl } from './target'

/**
 * A throwaway database for integration tests (INTEGRATION=1): created
 * as `yitra_t_<label>_<random>` on the server in TEST_DATABASE_URL (or
 * DATABASE_URL), migrated on demand and dropped by `drop()`. That is the
 * project's own Postgres (`bun infra:up`, 127.0.0.1:5470), reached through its
 * maintenance database:
 *
 *   INTEGRATION=1 DATABASE_URL=postgres://yitra@127.0.0.1:5470/postgres bun test packages/db
 *
 * It never touches `yitra` or `yitra_agent` (dev data) or another machine:
 * tools/test-setup.ts refuses those as DATABASE_URL, and this refuses them as
 * the admin connection too, reading the host and name pg will really use
 * (target.ts).
 *
 * Not exported from the package: tests import it by path.
 */

const DEV_DATABASES = new Set(['yitra', 'yitra_agent'])

export interface TestDatabase {
	name: string
	url: string
	db: Database
	pool: pg.Pool
	migrate: () => Promise<MigrateResult>
	drop: () => Promise<void>
}

export const testAdminUrl = (): string => {
	const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL
	if (!url) throw new Error('INTEGRATION=1 needs TEST_DATABASE_URL or DATABASE_URL')
	if (!isLoopbackDatabaseUrl(url)) throw new Error('Refusing a test admin connection that is not on this machine')
	const name = connectionTarget(url)?.database ?? ''
	if (DEV_DATABASES.has(name)) throw new Error(`Refusing the dev database "${name}" as the test admin connection`)
	return url
}

const withClient = async <T>(url: string, work: (client: pg.Client) => Promise<T>): Promise<T> => {
	const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10_000 })
	await client.connect()
	try {
		return await work(client)
	} finally {
		await client.end().catch(() => {})
	}
}

export const createTestDatabase = async (label: string): Promise<TestDatabase> => {
	if (!/^[a-z][a-z0-9_]{0,20}$/.test(label)) throw new Error(`Unusual test database label: ${label}`)
	const adminUrl = testAdminUrl()
	const name = `yitra_t_${label}_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`
	await withClient(adminUrl, client => client.query(`create database ${name}`))

	const url = new URL(adminUrl)
	url.pathname = `/${name}`
	const { db, pool } = createDatabase({ connectionString: url.toString(), max: 4, onError: () => {} })

	const drop = async () => {
		await pool.end().catch(() => {})
		await withClient(adminUrl, client => client.query(`drop database if exists ${name} with (force)`))
	}

	const migrate = () => runMigrations({ connectionString: url.toString(), pollMs: 50 })

	return { name, url: url.toString(), db, pool, migrate, drop }
}
