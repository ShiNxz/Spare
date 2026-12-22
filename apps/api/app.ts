/**
 * Entry point: load the environment, migrate in production, build the app, listen, shut down in order.
 * `App` feeds the web app's typed client (packages/backend-api).
 */
import { BRAND_SLUG } from 'core'
import { appliedLabel, createDatabase, runMigrations } from 'db'
import { createDeps } from './src/deps'
import { EnvError, loadEnv } from './src/env'
import { createApp } from './src/server'

const env = (() => {
	try {
		return loadEnv(process.env)
	} catch (error) {
		if (error instanceof EnvError) console.error(`[api] ${error.message}`)
		else console.error('[api] could not read the environment')
		process.exit(1)
	}
})()

if (env.production) {
	const { applied } = await runMigrations({ connectionString: env.databaseUrl })
	console.log(`[api] migrations: ${appliedLabel(applied)}`)
}
const { db, pool } = createDatabase({ connectionString: env.databaseUrl, applicationName: `${BRAND_SLUG}-api` })
const deps = createDeps(env, { db })

export const app = createApp(deps).listen({
	port: env.port,
	hostname: env.production ? '0.0.0.0' : '127.0.0.1',
	idleTimeout: 60,
	// Bun's default is 128 MB. The largest body is a backup being restored.
	maxRequestBodySize: 25 * 1024 * 1024,
})
deps.logger.info('listening', { url: `http://localhost:${app.server?.port}` })

let stopping = false
const shutdown = async (signal: string) => {
	if (stopping) return
	stopping = true
	deps.logger.info('shutting down', { signal })
	await app.stop(false).catch(() => undefined)
	await pool.end().catch(() => undefined)
	process.exit(0)
}
process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))

export type App = typeof app
