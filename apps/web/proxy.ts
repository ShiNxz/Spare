import { type NextRequest, NextResponse } from 'next/server'

/**
 * One origin serves the pages and the API:
 * - /api/* goes to the API service, so the session cookie never leaves this host;
 * - /.well-known/oauth-* (OAuth discovery for AI apps connecting to the MCP server) goes to the API under /api.
 * Everything else is our own pages.
 */
const API = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4601'
const OAUTH_DISCOVERY = /^\/\.well-known\/oauth-(protected-resource|authorization-server)(\/[a-z0-9/-]*)?$/

const forward = (request: NextRequest, path: string) => {
	const url = request.nextUrl
	const headers = new Headers(request.headers)
	headers.set('x-forwarded-host', request.headers.get('host') ?? '')
	return NextResponse.rewrite(new URL(`${path}${url.search}`, API), { request: { headers } })
}

export const proxy = (request: NextRequest) => {
	const path = request.nextUrl.pathname
	if (path === '/api' || path.startsWith('/api/')) return forward(request, path)
	if (OAUTH_DISCOVERY.test(path)) return forward(request, `/api${path}`)
	// The page asked for, for the layout: it checks the session first, and sign-in must come back to this page.
	const headers = new Headers(request.headers)
	headers.set('x-page', path + request.nextUrl.search)
	return NextResponse.next({ request: { headers } })
}

export const config = {
	matcher: ['/((?!_next/|icons/|.*\\.[a-z0-9]+$).*)', '/api/:path*', '/.well-known/:path*'],
}
