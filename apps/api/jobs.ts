/**
 * The jobs process: reading banks, supermarket prices, the daily round, the money manager's review, push and pruning,
 * each on its own loop. Every loop runs under a Postgres advisory lock, so two jobs processes never run the same loop
 * at once (a deploy overlapping the old one is fine). It needs Node and Chromium beside it (jobs.Dockerfile).
 */
import { BRAND_SLUG } from 'core'
import { accessLog, aiMessages, alerts, createDatabase, lt } from 'db'
import { createCore } from './src/deps'
import { EnvError, loadEnv } from './src/env'
import { reviewDue } from './src/lib/ai'
import { dailyRound, israelHour, pushAlerts } from './src/lib/digest'
import { refreshMarket } from './src/lib/market'
import { pruneOAuth } from './src/lib/mcp/connections'
import { resealConnections, resumeCut, syncNext } from './src/lib/sync'
import { pruneUsage } from './src/lib/usage'

const env = (() => {
	try {
		return loadEnv(process.env)
	} catch (error) {
		if (error instanceof EnvError) console.error(`[jobs] ${error.message}`)
		else console.error('[jobs] could not read the environment')
		process.exit(1)
	}
})()

const { db, pool } = createDatabase({ connectionString: env.databaseUrl, applicationName: `${BRAND_SLUG}-jobs` })
const core = createCore(env, 'jobs', db)
const { logger } = core

/** Advisory lock keys, one per loop. */
const LOCKS = {
	banks: 5_470_001,
	market: 5_470_002,
	daily: 5_470_003,
	manager: 5_470_004,
	push: 5_470_005,
	retention: 5_470_006,
	codes: 5_470_007,
} as const

const withLock = async (key: number, run: () => Promise<void>) => {
	const client = await pool.connect()
	try {
		const { rows } = await client.query<{ ok: boolean }>('select pg_try_advisory_lock($1) as ok', [key])
		if (!rows[0]?.ok) return
		try {
			await run()
		} finally {
			await client.query('select pg_advisory_unlock($1)', [key]).catch(() => undefined)
		}
	} finally {
		client.release()
	}
}

let stopping = false
const loop = (name: keyof typeof LOCKS, everyMs: number, run: () => Promise<void>) => {
	const tick = async () => {
		if (stopping) return
		try {
			await withLock(LOCKS[name], run)
		} catch (error) {
			logger.error(`${name} failed`, { error })
		}
		if (!stopping) setTimeout(tick, everyMs)
	}
	setTimeout(tick, 1_000)
}

const syncDeps = { db, secrets: core.secrets, logger }
// One login at a time: a browser takes a few hundred megabytes. (The banks in `codes` need none.)
loop('banks', 3_000, async () => {
	await resumeCut(syncDeps)
	await syncNext(syncDeps, 'banks')
})
loop('codes', 3_000, () => syncNext(syncDeps, 'codes'))
loop('market', 60_000, async () => {
	const done = await refreshMarket({ db, logger })
	if (done.stores || done.prices) logger.info('supermarkets', done)
})
let lastDaily = ''
loop('daily', 10 * 60_000, async () => {
	const day = new Date().toISOString().slice(0, 10)
	if (lastDaily === day || israelHour() < 9) return
	const sent = await dailyRound({ db, logger })
	lastDaily = day
	logger.info('daily round', { sent })
})
// The money manager reads each person's money every other day, in the morning.
loop('manager', 15 * 60_000, async () => {
	const { claude } = core
	if (!claude || israelHour() < 8 || israelHour() > 20) return
	await reviewDue({ db, claude, logger, budget: env.aiBudget })
})
loop('push', 5_000, async () => {
	await pushAlerts({ db, push: core.push, logger })
})
loop('retention', 6 * 3_600_000, async () => {
	const ago = (days: number) => new Date(Date.now() - days * 86_400_000)
	await db.delete(accessLog).where(lt(accessLog.createdAt, ago(180)))
	await db.delete(aiMessages).where(lt(aiMessages.createdAt, ago(90)))
	await db.delete(alerts).where(lt(alerts.createdAt, ago(400)))
	await pruneUsage(db)
	await resealConnections(syncDeps)
	await pruneOAuth(db)
})
logger.info('jobs running', { loops: Object.keys(LOCKS) })

const shutdown = async (signal: string) => {
	if (stopping) return
	stopping = true
	logger.info('shutting down', { signal })
	setTimeout(() => process.exit(0), 10_000).unref()
	await pool.end().catch(() => undefined)
	process.exit(0)
}
process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))
