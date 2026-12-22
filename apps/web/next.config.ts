import path from 'node:path'
import type { NextConfig } from 'next'

const monorepoRoot = path.resolve(import.meta.dirname, '../..')

const dev = process.env.NODE_ENV !== 'production'
/**
 * No one else's code runs here and no site may frame us: scripts from this origin only (Next's own inline bootstrap
 * included) and calls to this origin only, so an injected script can neither load more nor send what it reads
 * elsewhere. Location is asked for only by the shopping list, on a tap.
 */
const headers = [
	{
		key: 'Content-Security-Policy',
		value: [
			"default-src 'self'",
			"frame-ancestors 'none'",
			"base-uri 'self'",
			"object-src 'none'",
			"frame-src 'none'",
			`script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
			"style-src 'self' 'unsafe-inline'",
			"img-src 'self' data: blob:",
			"font-src 'self'",
			`connect-src 'self'${dev ? ' ws: wss:' : ''}`,
			"worker-src 'self'",
			"manifest-src 'self'",
		].join('; '),
	},
	{ key: 'X-Frame-Options', value: 'DENY' },
	{ key: 'X-Content-Type-Options', value: 'nosniff' },
	{ key: 'Referrer-Policy', value: 'same-origin' },
	{ key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self), payment=(), usb=()' },
	{ key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
	...(dev ? [] : [{ key: 'Strict-Transport-Security', value: 'max-age=15552000' }]),
]

const nextConfig: NextConfig = {
	// Each stack has its own build folder, so two Next servers never share one.
	distDir: process.env.NEXT_DIST_DIR || '.next',
	// The image runs Next's standalone server (apps/web/Dockerfile).
	output: 'standalone',
	turbopack: { root: monorepoRoot },
	outputFileTracingRoot: monorepoRoot,
	// Next 16.3's `next dev` writes AGENTS.md and CLAUDE.md into the app; the repo's own CLAUDE.md rules.
	agentRules: false,
	experimental: { agentUpgrade: false },
	images: { unoptimized: true },
	poweredByHeader: false,
	devIndicators: false,
	headers: async () => [{ source: '/:path*', headers }],
}

export default nextConfig
