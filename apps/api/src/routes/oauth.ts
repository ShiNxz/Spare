import { verifyOAuthQueryParams } from '@better-auth/oauth-provider'
import { AppError, BRAND_NAME } from 'core'
import { eq, oauthClients } from 'db'
import { Elysia, t } from 'elysia'
import { authPlugin } from '../auth'
import type { Deps } from '../deps'
import { oneOf } from './schemas'
import { readCapped } from '../lib/body'
import { logAccess } from '../lib/log'
import {
	authorizeAgain,
	authorizeRequest,
	hostOf,
	mcpResource,
	normalizeRegistration,
	normalizeResource,
	oauthIssuer,
	SCOPE_OFFLINE,
	SCOPE_READ,
	SCOPE_WRITE,
	signedQuery,
} from '../lib/mcp/oauth'

/** Discovery and the endpoints apps call from other origins answer any origin, without cookies. */
const CORS = {
	'access-control-allow-origin': '*',
	'access-control-allow-methods': 'GET, POST, OPTIONS',
	'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version, dpop',
	'access-control-max-age': '86400',
}

/** The OAuth server's paths apps call. The rest of the plugin's (client and consent admin) stay closed. */
const OPEN_OAUTH = new Set([
	'/api/auth/oauth2/authorize',
	'/api/auth/oauth2/token',
	'/api/auth/oauth2/register',
	'/api/auth/oauth2/revoke',
	'/api/auth/oauth2/introspect',
])
const CROSS_ORIGIN = new Set([
	'/api/auth/oauth2/token',
	'/api/auth/oauth2/register',
	'/api/auth/oauth2/revoke',
	'/api/auth/oauth2/introspect',
])

/** Anyone may call register and token, and what register gets is kept in the database. */
const MAX_BODY = 16_000

const withCors = (response: Response) => {
	const headers = new Headers(response.headers)
	for (const [name, value] of Object.entries(CORS)) headers.set(name, value)
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

const tooLarge = (error: string) =>
	withCors(Response.json({ error, error_description: `Send at most ${MAX_BODY} bytes` }, { status: 413 }))

const metadata = (body: unknown) =>
	new Response(JSON.stringify(body), {
		headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300', ...CORS },
	})

/**
 * OAuth for AI apps (MCP clients), around Better Auth's provider (auth.ts):
 * - Discovery: protected resource metadata (RFC 9728) and the authorization server's (RFC 8414). The web proxies
 *   /.well-known/oauth-* here, under /api.
 * - Better Auth itself under /api/auth, with authorize, register and token taken a little more loosely than apps
 *   send them (lib/mcp/oauth.ts), and only the OAuth paths apps call open.
 * - Sign-in: a signed-out person goes to /api/oauth/sign-in, then the app's sign-in with the request as `next`.
 * - The consent page's data and its answer: read only, or read and change.
 */
export const oauthRoutes = (deps: Deps) => {
	const { db, auth, env } = deps
	const protectedResource = {
		resource: mcpResource(env.webUrl),
		authorization_servers: [oauthIssuer(env.webUrl)],
		scopes_supported: [SCOPE_READ, SCOPE_WRITE],
		bearer_methods_supported: ['header'],
		resource_name: BRAND_NAME,
	}
	const serverMetadata = async () => metadata(await auth.oauthServerMetadata())

	const forAuth = async (request: Request) => {
		const url = new URL(request.url)
		const path = url.pathname
		if ((path.startsWith('/api/auth/oauth2/') && !OPEN_OAUTH.has(path)) || path.startsWith('/api/auth/admin/'))
			return new Response(null, { status: 404 })
		if (request.method === 'OPTIONS' && CROSS_ORIGIN.has(path))
			return new Response(null, { status: 204, headers: CORS })
		if (path === '/api/auth/oauth2/authorize') {
			// Anyone can register an app with any address, and Better Auth delivers an authorize error to that address
			// (RFC 6749 4.1.2.1), so a link to us must not bounce a browser there: only a GET with exactly what an MCP
			// client sends goes on, everything else is answered here. MCP clients always send PKCE.
			if (request.method !== 'GET')
				return new Response(null, { status: 405, headers: { allow: 'GET', 'cache-control': 'no-store' } })
			const forward = authorizeRequest(url, env.webUrl)
			if (!forward)
				return Response.json(
					{
						error: 'invalid_request',
						error_description: 'Send response_type=code, client_id, redirect_uri and PKCE (S256), and no prompt=none',
					},
					{ status: 400, headers: { 'cache-control': 'no-store' } },
				)
			const answer = await auth.handler(new Request(forward.toString(), { method: 'GET', headers: request.headers }))
			await auditSilentGrant(request.headers, forward, answer).catch(error =>
				deps.logger.error('oauth grant audit failed', { error }),
			)
			return answer
		}
		if (path === '/api/auth/oauth2/register' && request.method === 'POST') {
			const raw = await readCapped(request, MAX_BODY)
			if (raw === null) return tooLarge('invalid_client_metadata')
			let body: Record<string, unknown>
			try {
				body = JSON.parse(raw) as Record<string, unknown>
			} catch {
				return withCors(
					Response.json({ error: 'invalid_client_metadata', error_description: 'Send JSON' }, { status: 400 }),
				)
			}
			const headers = new Headers(request.headers)
			headers.delete('content-length')
			return withCors(
				await auth.handler(
					new Request(url.toString(), {
						method: 'POST',
						headers,
						body: JSON.stringify(normalizeRegistration(body ?? {})),
					}),
				),
			)
		}
		if (path === '/api/auth/oauth2/token' && request.method === 'POST') {
			const raw = await readCapped(request, MAX_BODY)
			if (raw === null) return tooLarge('invalid_request')
			const type = request.headers.get('content-type') ?? ''
			const body = type.includes('application/x-www-form-urlencoded')
				? normalizeResource(new URLSearchParams(raw), env.webUrl).toString()
				: raw
			const headers = new Headers(request.headers)
			headers.delete('content-length')
			return withCors(await auth.handler(new Request(url.toString(), { method: 'POST', headers, body })))
		}
		const response = await auth.handler(request)
		return CROSS_ORIGIN.has(path) ? withCors(response) : response
	}

	/**
	 * An app the person approved before gets a code with no consent page: the audit log still says it connected, as
	 * the consent route does for a first approval.
	 */
	const auditSilentGrant = async (headers: Headers, forward: URL, answer: Response) => {
		const location = answer.headers.get('location')
		const redirectUri = forward.searchParams.get('redirect_uri')
		if (!location || !redirectUri || !URL.canParse(location)) return
		const to = new URL(location)
		if (!to.searchParams.has('code') || `${to.origin}${to.pathname}` !== redirectUri.split(/[?#]/)[0]) return
		const session = await auth.getSession(headers)
		const clientId = forward.searchParams.get('client_id') ?? ''
		const [client] = await db.select().from(oauthClients).where(eq(oauthClients.clientId, clientId))
		if (!session || !client) return
		await logAccess(
			db,
			session.user.id,
			'אני',
			`חיבור מחדש של ${client.name?.trim() || hostOf(client.uri) || 'אפליקציית AI'}`,
		)
	}

	/** The signed authorization request the consent page carries, checked, or 404 when it expired or was changed. */
	const verified = async (raw: string) => {
		const query = signedQuery(raw)
		if (!query || !(await verifyOAuthQueryParams(query, env.authSecret)))
			throw new AppError('NOT_FOUND', 'This request expired. Start again from your AI app.')
		const params = new URLSearchParams(query)
		const clientId = params.get('client_id')
		if (!clientId) throw new AppError('NOT_FOUND')
		const [client] = await db.select().from(oauthClients).where(eq(oauthClients.clientId, clientId))
		if (!client || client.disabled) throw new AppError('NOT_FOUND', 'This app is not registered. Start again from it.')
		return { query, params, client }
	}

	return (
		new Elysia()
			.use(authPlugin(deps))
			.all('/auth/*', ({ request }) => forAuth(request), { parse: 'none' })
			.get('/.well-known/oauth-protected-resource', () => metadata(protectedResource))
			.get('/.well-known/oauth-protected-resource/api/mcp', () => metadata(protectedResource))
			.get('/.well-known/oauth-authorization-server', serverMetadata)
			.get('/.well-known/oauth-authorization-server/api/auth', serverMetadata)
			.options('/.well-known/*', () => new Response(null, { status: 204, headers: CORS }))
			/** Better Auth's login page for the OAuth flow: the app's sign-in, then the authorization request again. */
			.get('/oauth/sign-in', ({ request }) => {
				const next = authorizeAgain(new URL(request.url).search)
				return new Response(null, {
					status: 302,
					headers: { location: `/sign-in?next=${encodeURIComponent(next)}`, 'cache-control': 'no-store' },
				})
			})
			/** What the consent page shows: the app as it describes itself, where it sends the person back, what it reaches. */
			.get(
				'/oauth/request',
				async ({ viewer, query }) => {
					const { params, client } = await verified(query.q)
					const asked = (params.get('scope') ?? '').split(' ')
					return {
						app: {
							name: client.name?.trim() || null,
							site: hostOf(client.uri),
							redirectHost: hostOf(params.get('redirect_uri')),
						},
						canAskWrite: asked.includes(SCOPE_WRITE),
						user: { name: viewer.user.name },
					}
				},
				{ auth: true, query: t.Object({ q: t.String({ maxLength: 8000 }) }) },
			)
			/** The answer. Yes: Better Auth records the consent and gives the app's address with a code. No: access_denied. */
			.post(
				'/oauth/consent',
				async ({ viewer, body, request }) => {
					const { query, params, client } = await verified(body.q)
					if (!body.accept) return auth.oauthConsent(request.headers, { accept: false, oauthQuery: query })
					const write = body.access === 'write'
					const asked = (params.get('scope') ?? '').split(' ')
					if (!asked.includes(SCOPE_READ) || (write && !asked.includes(SCOPE_WRITE)))
						throw new AppError('INVALID', 'This app did not ask for that access')
					const scope = [SCOPE_READ, ...(write ? [SCOPE_WRITE] : []), SCOPE_OFFLINE].filter(s => asked.includes(s))
					const { url } = await auth.oauthConsent(request.headers, {
						accept: true,
						scope: scope.join(' '),
						oauthQuery: query,
					})
					if (URL.canParse(url) && new URL(url).searchParams.has('code'))
						await logAccess(
							db,
							viewer.user.id,
							'אני',
							`חיבור ${client.name?.trim() || hostOf(client.uri) || 'אפליקציית AI'} (${write ? 'קריאה ושינוי' : 'קריאה בלבד'})`,
						)
					return { url }
				},
				{
					auth: true,
					body: t.Object({
						q: t.String({ maxLength: 8000 }),
						accept: t.Boolean(),
						access: t.Optional(oneOf(['read', 'write'])),
					}),
				},
			)
	)
}
