/**
 * The MCP endpoint, `POST /api/mcp` with `Authorization: Bearer yitra_at_...` (an OAuth access token from
 * Better Auth's provider, auth.ts). Every call looks its token up (so disconnecting works at once), then runs as the
 * person who connected it.
 */
import { and, eq, oauthAccessTokens, oauthClients, oauthConsents, users } from 'db'
import { Elysia } from 'elysia'
import type { Deps } from '../deps'
import { readCapped } from '../lib/body'
import { logAccess } from '../lib/log'
import { PERSON_LIMIT } from '../lib/rate-limit'
import {
	ACCESS_TOKEN_PREFIX,
	mcpResource,
	resourceMetadataUrl,
	SCOPE_READ,
	SCOPE_WRITE,
	storedTokenHash,
} from '../lib/mcp/oauth'
import { TOOLS } from '../lib/mcp/tools'
import { handleMessage, type McpSession, PROTOCOL_VERSIONS, RPC, rpcError } from '../lib/mcp/server'

const MAX_BODY = 1_000_000

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
	new Response(body === null ? null : JSON.stringify(body), {
		status,
		headers: {
			...(body === null ? {} : { 'content-type': 'application/json' }),
			'cache-control': 'no-store',
			...headers,
		},
	})

export const mcpRoutes = (deps: Deps) => {
	const { db, env } = deps
	const endpoint = mcpResource(env.webUrl)
	const metadataUrl = resourceMetadataUrl(env.webUrl)
	const webOrigin = new URL(env.webUrl).origin

	const challenge = (message: string, invalid = false) =>
		json(rpcError(null, RPC.refused, message), 401, {
			'www-authenticate': `Bearer resource_metadata="${metadataUrl}", scope="${SCOPE_READ}"${invalid ? ', error="invalid_token"' : ''}`,
		})

	const authenticate = async (request: Request): Promise<McpSession | Response> => {
		const token = /^Bearer\s+(\S{10,300})\s*$/i.exec(request.headers.get('authorization') ?? '')?.[1]
		if (!token) return challenge(`Sign in to connect this app to ${new URL(env.webUrl).host}.`)
		if (!token.startsWith(ACCESS_TOKEN_PREFIX))
			return challenge('This token is not valid. Connect the app again.', true)
		const [row] = await db
			.select({ token: oauthAccessTokens, client: { disabled: oauthClients.disabled, name: oauthClients.name } })
			.from(oauthAccessTokens)
			.innerJoin(oauthClients, eq(oauthClients.clientId, oauthAccessTokens.clientId))
			.where(eq(oauthAccessTokens.token, storedTokenHash(token.slice(ACCESS_TOKEN_PREFIX.length))))
			.limit(1)
		const found = row?.token
		if (!found || found.revoked || !found.expiresAt || found.expiresAt <= new Date())
			return challenge('This token expired or was revoked. Connect the app again.', true)
		if (!found.resources?.includes(endpoint)) return challenge('This token is not for this server.', true)
		if (!found.userId || row.client.disabled) return challenge('This token is not valid. Connect the app again.', true)
		const [consent] = await db
			.select({ id: oauthConsents.id, lastUsedAt: oauthConsents.lastUsedAt, scopes: oauthConsents.scopes })
			.from(oauthConsents)
			.where(and(eq(oauthConsents.clientId, found.clientId), eq(oauthConsents.userId, found.userId)))
			.limit(1)
		if (!consent) return challenge('This app was disconnected. Connect it again.', true)
		// The connected apps list says when each was last used; a minute is close enough and spares a write a call.
		if (!consent.lastUsedAt || Date.now() - consent.lastUsedAt.getTime() > 60_000)
			await db.update(oauthConsents).set({ lastUsedAt: new Date() }).where(eq(oauthConsents.id, consent.id))
		const [user] = await db.select().from(users).where(eq(users.id, found.userId))
		if (!user) return challenge('The user who connected this app is gone.', true)
		const app = row.client.name?.trim() || 'AI app'
		return {
			db,
			user,
			by: 'user' as const,
			// Both: a refresh keeps the token's first scopes, so reconnecting read-only takes write away through the consent.
			canWrite: found.scopes.includes(SCOPE_WRITE) && consent.scopes.includes(SCOPE_WRITE),
			logged: (tool, ok, error) => {
				deps.logger.info('mcp call', { tool, ok, userId: user.id, ...(error ? { problem: error.slice(0, 200) } : {}) })
				const title = TOOLS.find(t => t.name === tool)
				if (ok && title)
					logAccess(db, user.id, app, title.name, title.access === 'read' ? 60 : 0).catch(problem =>
						deps.logger.error('access log failed', { error: problem }),
					)
			},
		}
	}

	const answer = async (request: Request): Promise<Response> => {
		const origin = request.headers.get('origin')
		if (origin && origin !== webOrigin)
			return json(rpcError(null, RPC.invalidRequest, 'This origin may not call the MCP server'), 403)
		const version = request.headers.get('mcp-protocol-version')
		if (version && !PROTOCOL_VERSIONS.includes(version))
			return json(
				rpcError(null, RPC.unsupportedVersion, 'Unsupported protocol version', { supported: PROTOCOL_VERSIONS }),
				400,
			)
		const session = await authenticate(request)
		if (session instanceof Response) return session
		const allowed = deps.limiter.take(`mcp:${session.user.id}`, null, PERSON_LIMIT)
		if (!allowed.ok)
			return json(rpcError(null, RPC.refused, 'Too many requests. Wait a minute.'), 429, {
				'retry-after': String(allowed.retryAfter),
			})
		const raw = await readCapped(request, MAX_BODY)
		if (raw === null) return json(rpcError(null, RPC.invalidRequest, 'Request too large'), 413)
		let body: unknown
		try {
			body = JSON.parse(raw)
		} catch {
			return json(rpcError(null, RPC.parse, 'Parse error'), 400)
		}
		// A failure answers its own message only: a change earlier in a batch happened, and the app must see that it did
		// rather than one error for the whole batch, which it would retry.
		const one = (message: unknown) =>
			deps
				.turns(session.user.id, () => handleMessage(message, session, version))
				.catch(error => {
					deps.logger.error('mcp message failed', { error })
					const id = (message as { id?: unknown } | null)?.id
					return rpcError(
						typeof id === 'string' || typeof id === 'number' ? id : null,
						RPC.internal,
						'Something went wrong. Try again.',
					)
				})
		if (!Array.isArray(body)) {
			const reply = await one(body)
			return reply ? json(reply) : json(null, 202)
		}
		if (body.length === 0 || body.length > 20)
			return json(rpcError(null, RPC.invalidRequest, 'A batch has 1 to 20 messages'), 400)
		const replies: object[] = []
		for (const message of body) {
			const reply = await one(message)
			if (reply) replies.push(reply)
		}
		return replies.length ? json(replies) : json(null, 202)
	}

	const notAllowed = () => json(rpcError(null, RPC.invalidRequest, 'Use POST'), 405, { allow: 'POST' })

	return new Elysia()
		.post(
			'/mcp',
			async ({ request }) =>
				answer(request).catch(error => {
					deps.logger.error('mcp request failed', { error })
					return json(rpcError(null, RPC.internal, 'Something went wrong. Try again.'), 500)
				}),
			{ parse: 'none' },
		)
		.get('/mcp', notAllowed)
		.delete('/mcp', notAllowed)
}
