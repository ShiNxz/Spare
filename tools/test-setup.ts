/**
 * Preloaded by `bun test` from the repo root (see bunfig.toml).
 *
 * Unit tests are hermetic: DATABASE_URL points at a closed port and Verifly is blanked.
 * Integration tests (`*.integration.test.ts`, INTEGRATION=1) build their own
 * throwaway database (`yitra_t_<label>_<random>` on the local cluster, dropped after) through packages/db's
 * createTestDatabase, and never touch `yitra` (the dev stack's data) or another machine.
 */
process.env.NODE_ENV ??= 'test'
process.env.TZ ??= 'UTC'

// No SMS from a test, whatever the shell exported.
process.env.VERIFLY_TOKEN = ''

const CLOSED_DATABASE_URL = 'postgres://test:test@127.0.0.1:1/test-not-used'

const DEV_DATABASES = new Set(['yitra', 'yitra_agent'])

if (process.env.INTEGRATION !== '1') {
	// Unit tests: a closed port, so a test that reaches for Postgres fails instead of passing by accident.
	process.env.DATABASE_URL = CLOSED_DATABASE_URL
	process.env.TEST_DATABASE_URL = CLOSED_DATABASE_URL
} else {
	// Only this machine's cluster (`bun infra:up`, 127.0.0.1:5470). The host and name are the ones pg will use
	// (packages/db/src/target.ts), so `?host=` cannot point a loopback-looking URL elsewhere.
	const { connectionTarget, isLoopbackDatabaseUrl } = await import('db/target')
	for (const key of ['DATABASE_URL', 'TEST_DATABASE_URL'] as const) {
		const value = process.env[key]
		if (!value) continue
		if (!isLoopbackDatabaseUrl(value)) {
			throw new Error(
				`test-setup: ${key} is not on this machine. Integration tests run only on the local cluster ` +
					'(bun infra:up: Postgres 127.0.0.1:5470).',
			)
		}
		const name = connectionTarget(value)?.database ?? ''
		if (DEV_DATABASES.has(name)) {
			throw new Error(
				`test-setup: ${key} points at the dev database "${name}". ` +
					'Integration tests create their own (yitra_t_<label>_<random>) and drop it after.',
			)
		}
	}
}
