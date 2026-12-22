import { createHash } from 'node:crypto'

/**
 * AI apps connect to the MCP server with OAuth (Better Auth's oauth-provider through @better-auth/mcp, set up in
 * auth.ts). The addresses and scopes the rest of the API shares.
 */
export const SCOPE_READ = 'mcp:read'
export const SCOPE_WRITE = 'mcp:write'
export const SCOPE_OFFLINE = 'offline_access'
export const OAUTH_SCOPES = [SCOPE_READ, SCOPE_WRITE, SCOPE_OFFLINE]

/** Tokens start with these, so a leaked one is easy to spot in logs and secret scanners. */
export const ACCESS_TOKEN_PREFIX = 'yitra_at_'
export const REFRESH_TOKEN_PREFIX = 'yitra_rt_'

/** The MCP server's address: the resource every token is for. */
export const mcpResource = (webUrl: string) => `${webUrl}/api/mcp`
export const resourceMetadataUrl = (webUrl: string) => `${webUrl}/.well-known/oauth-protected-resource/api/mcp`
export const oauthIssuer = (webUrl: string) => `${webUrl}/api/auth`

/** How Better Auth stores an opaque token: SHA-256, base64url without padding. */
export const storedTokenHash = (token: string) => createHash('sha256').update(token).digest('base64url')

const SIGNING_PARAMS = ['sig', 'exp', 'ba_iat', 'ba_pl', 'ba_param']

/** Only the signed part of a query the consent page got (anything added on the way would break the signature). */
export const signedQuery = (search: string) => {
	const params = new URLSearchParams(search.replace(/^\?/, ''))
	const names = new Set(params.getAll('ba_param'))
	if (!params.has('sig') || !names.size) return null
	const out = new URLSearchParams()
	for (const [key, value] of params) if (key === 'sig' || key === 'ba_param' || names.has(key)) out.append(key, value)
	return out.toString()
}

/** The authorization request again, after signing in: without the signing parts, prompt=login and max_age. */
export const authorizeAgain = (search: string) => {
	const params = new URLSearchParams(search.replace(/^\?/, ''))
	for (const name of SIGNING_PARAMS) params.delete(name)
	params.delete('max_age')
	const prompt = (params.get('prompt') ?? '')
		.split(' ')
		.filter(p => p && p !== 'login' && p !== 'create')
		.join(' ')
	if (prompt) params.set('prompt', prompt)
	else params.delete('prompt')
	return `/api/auth/oauth2/authorize?${params}`
}

/** RFC 7636: 43 to 128 unreserved characters. */
const CODE_CHALLENGE = /^[A-Za-z0-9._~-]{43,128}$/
const SHORT_TEXT = /^[\x21-\x7e]{1,2000}$/

/**
 * The authorization request to hand Better Auth, or null to answer it ourselves: a code flow with PKCE (S256), and
 * only the parameters an MCP client sends, so nothing Better Auth would refuse by redirecting to the app's address is
 * left. Both MCP scopes are always asked for (the consent page narrows them), plus offline_access; `resource` is our
 * MCP server, the only one there is.
 */
export const authorizeRequest = (url: URL, webUrl: string): URL | null => {
	const query = url.searchParams
	const one = (name: string) => (query.getAll(name).length > 1 ? null : query.get(name))
	const prompt = one('prompt')
	const state = one('state')
	const nonce = one('nonce')
	if (
		one('response_type') !== 'code' ||
		!one('client_id') ||
		!one('redirect_uri') ||
		!CODE_CHALLENGE.test(one('code_challenge') ?? '') ||
		one('code_challenge_method') !== 'S256' ||
		(prompt !== null && !/^(consent|login|create)( (consent|login|create))*$/.test(prompt)) ||
		(state !== null && !SHORT_TEXT.test(state)) ||
		(nonce !== null && !SHORT_TEXT.test(nonce))
	)
		return null
	const asked = (query.get('scope') ?? '').split(/\s+/).filter(Boolean)
	const forward = new URL(url.origin + url.pathname)
	for (const name of ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method'])
		forward.searchParams.set(name, query.get(name) ?? '')
	forward.searchParams.set(
		'scope',
		[...new Set([...asked.filter(s => OAUTH_SCOPES.includes(s)), ...OAUTH_SCOPES])].join(' '),
	)
	forward.searchParams.set('resource', mcpResource(webUrl))
	if (state !== null) forward.searchParams.set('state', state)
	if (nonce !== null) forward.searchParams.set('nonce', nonce)
	if (prompt !== null) forward.searchParams.set('prompt', prompt)
	return forward
}

export const normalizeResource = (params: URLSearchParams, webUrl: string, fill = false) => {
	const resource = mcpResource(webUrl)
	const origin = new URL(webUrl).origin
	const values = params.getAll('resource')
	if (!values.length) {
		if (fill) params.set('resource', resource)
		return params
	}
	params.delete('resource')
	for (const value of new Set(
		values.map(v => {
			try {
				return new URL(v).origin === origin ? resource : v
			} catch {
				return v
			}
		}),
	))
		params.append('resource', value)
	return params
}

export const normalizeRegistration = (body: Record<string, unknown>) => {
	if (typeof body.scope !== 'string') return body
	const kept = body.scope.split(/\s+/).filter(s => OAUTH_SCOPES.includes(s))
	const { scope: _dropped, ...rest } = body
	return kept.length ? { ...rest, scope: kept.join(' ') } : rest
}

/**
 * "claude.ai" from "https://claude.ai/api/mcp/auth_callback". Only https proves a site, so an app's own scheme is all we
 * say of "cursor://claude.ai/...", and a program on this device is "http://127.0.0.1:3000".
 */
export const hostOf = (uri: string | null | undefined) => {
	if (!uri) return null
	try {
		const url = new URL(uri)
		if (url.protocol === 'https:') return url.host
		return url.protocol === 'http:' ? url.origin : `${url.protocol}//`
	} catch {
		return null
	}
}
