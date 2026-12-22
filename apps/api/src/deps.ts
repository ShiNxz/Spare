/** The API's dependencies, built once at boot (app.ts) or by a test. The jobs process builds the core part alike. */
import { BRAND_SLUG } from 'core'
import { createDatabase, type Database } from 'db'
import { type Auth, createAuth } from './auth'
import type { ApiEnv } from './env'
import { type Claude, createClaude } from './lib/ai'
import { createLogger, type Logger } from './lib/logger'
import { createPushSender, type PushSender } from './lib/push'
import { createRateLimiter, createTurns, type RateLimiter, type Turns } from './lib/rate-limit'
import { createSecrets, type Secrets } from './lib/secrets'

export interface Core {
	env: ApiEnv
	db: Database
	logger: Logger
	secrets: Secrets
	push: PushSender
	/** Null without ANTHROPIC_API_KEY. */
	claude: Claude | null
}
export interface Deps extends Core {
	auth: Auth
	limiter: RateLimiter
	/** For what loads a person's whole book. */
	turns: Turns
}

export const createCore = (env: ApiEnv, service: string, db?: Database): Core => {
	const logger = createLogger({ json: env.production, level: env.production ? 'info' : 'debug', service })
	const database =
		db ??
		createDatabase({
			connectionString: env.databaseUrl,
			applicationName: `${BRAND_SLUG}-${service}`,
			onError: error => logger.error('postgres connection error', { error }),
		}).db
	return {
		env,
		db: database,
		logger,
		secrets: createSecrets(env.sealKeys),
		push: createPushSender({ db: database, vapid: env.vapid, logger }),
		claude: createClaude(env.anthropicKey),
	}
}

export const createDeps = (env: ApiEnv, options: { db?: Database; auth?: Auth; claude?: Claude } = {}): Deps => {
	const core = createCore(env, 'api', options.db)
	return {
		...core,
		...(options.claude ? { claude: options.claude } : {}),
		auth: options.auth ?? createAuth(env, core.db, core.logger, core.secrets),
		limiter: createRateLimiter({ enabled: env.production, trustedProxies: env.trustedProxies }),
		turns: createTurns(),
	}
}
