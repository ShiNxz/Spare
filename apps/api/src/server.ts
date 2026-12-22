/** The whole API under /api. The web serves it on its own origin (its proxy forwards /api/*), so the cookie stays there. */
import { errorBody } from 'core'
import { sql } from 'db'
import { Elysia } from 'elysia'
import type { Deps } from './deps'
import { errorsPlugin } from './plugins/errors'
import { aiRoutes } from './routes/ai'
import { bankRoutes } from './routes/banks'
import { houseRoutes } from './routes/house'
import { intakeRoutes } from './routes/intake'
import { mcpRoutes } from './routes/mcp'
import { meRoutes } from './routes/me'
import { moneyRoutes } from './routes/money'
import { oauthRoutes } from './routes/oauth'
import { shoppingRoutes } from './routes/shopping'

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
/** Called with a token or guarded by Better Auth itself. Everything else rides on the cookie, so other sites are refused. */
const TOKEN_ROUTES = /^\/api\/(auth|mcp|intake)(\/|$)/

export const createApp = (deps: Deps) => {
	const webOrigin = new URL(deps.env.webUrl).origin
	return (
		new Elysia({ prefix: '/api' })
			.use(errorsPlugin(deps.logger))
			.onRequest(({ request, set }) => {
				if (!UNSAFE.has(request.method)) return
				const path = new URL(request.url).pathname
				if (TOKEN_ROUTES.test(path)) return
				const site = request.headers.get('sec-fetch-site')
				const origin = request.headers.get('origin')
				const type = request.headers.get('content-type') ?? ''
				const foreign =
					site === 'cross-site' ||
					(origin !== null && origin !== webOrigin) ||
					(request.headers.has('content-length') &&
						request.headers.get('content-length') !== '0' &&
						!type.includes('application/json'))
				if (!foreign) return
				set.status = 403
				return errorBody('FORBIDDEN', 'Cross-site requests are refused')
			})
			.get('/healthz', async () => {
				await deps.db.execute(sql`select 1`)
				return { ok: true as const }
			})
			// Better Auth under /auth, and OAuth for AI apps around it (discovery, sign-in, the consent page).
			.use(oauthRoutes(deps))
			.use(meRoutes(deps))
			.use(moneyRoutes(deps))
			.use(bankRoutes(deps))
			.use(houseRoutes(deps))
			.use(shoppingRoutes(deps))
			.use(aiRoutes(deps))
			.use(intakeRoutes(deps))
			.use(mcpRoutes(deps))
	)
}
