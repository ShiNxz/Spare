import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * The console sender's guard has to hold in a bundled build, not only under
 * `bun test`. `bun build` replaces `process.env.NODE_ENV` with a constant, and
 * the old guard, built with NODE_ENV unset like the old apps/api build script,
 * came out as "development": the production binary accepted 123456 for every
 * phone number. The unit tests ran unbundled source and could not see it.
 *
 * So this bundles a tiny app entry exactly that way and runs the output with
 * NODE_ENV=production.
 */

const SRC = import.meta.dir
let dir = ''
let bundle = ''

/** Mirrors how apps/api gets its environment: loadEnv reads the env object passed in, which no bundler rewrites. */
const ENTRY = `
import { createConsoleOtp, pickOtpSender } from ${JSON.stringify(join(SRC, 'index.ts'))}

const loadEnv = (source: Record<string, string | undefined>) => ({ NODE_ENV: source.NODE_ENV })
const environment = loadEnv(process.env).NODE_ENV as never

const attempt = (run: () => unknown) => {
	try {
		run()
		return 'allowed'
	} catch {
		return 'refused'
	}
}

console.log(JSON.stringify({
	// A plain read, to prove this build inlines it (the hazard is real here).
	inlined: process.env.NODE_ENV ?? null,
	environment: environment ?? null,
	console: attempt(() => createConsoleOtp({ environment, log: () => {} })),
	picked: attempt(() => pickOtpSender({ token: undefined, environment, console: { log: () => {} } })),
}))
`

const withoutNodeEnv = (): Record<string, string> => {
	const env: Record<string, string> = {}
	for (const [key, value] of Object.entries(process.env)) {
		if (key !== 'NODE_ENV' && value !== undefined) env[key] = value
	}
	return env
}

const run = (nodeEnv: string | undefined) => {
	const env = withoutNodeEnv()
	if (nodeEnv !== undefined) env.NODE_ENV = nodeEnv
	const result = Bun.spawnSync({ cmd: [process.execPath, bundle], env, stdout: 'pipe', stderr: 'pipe' })
	expect(result.stderr.toString()).toBe('')
	expect(result.exitCode).toBe(0)
	return JSON.parse(result.stdout.toString().trim()) as Record<string, string | null>
}

beforeAll(() => {
	dir = mkdtempSync(join(tmpdir(), 'verifly-guard-'))
	const entry = join(dir, 'entry.ts')
	bundle = join(dir, 'out.js')
	writeFileSync(entry, ENTRY)

	// The old apps/api build flags, minus --compile (same define step, no 60 MB binary), with NODE_ENV unset.
	const build = Bun.spawnSync({
		cmd: [process.execPath, 'build', '--target', 'bun', '--minify', '--outfile', bundle, entry],
		env: withoutNodeEnv(),
		stdout: 'pipe',
		stderr: 'pipe',
	})
	if (build.exitCode !== 0) throw new Error(`bun build failed: ${build.stderr.toString()}`)
})

afterAll(() => {
	if (dir) rmSync(dir, { recursive: true, force: true })
})

describe('the console sender guard in a bundled build', () => {
	test('refuses production at runtime although NODE_ENV was unset at build time', () => {
		const out = run('production')
		// If this ever fails, Bun stopped inlining NODE_ENV and the canary can go; the checks below still matter.
		expect(out.inlined).toBe('development')
		expect(out.environment).toBe('production')
		expect(out.console).toBe('refused')
		expect(out.picked).toBe('refused')
	})

	test('refuses when the runtime environment is missing', () => {
		const out = run(undefined)
		expect(out.console).toBe('refused')
		expect(out.picked).toBe('refused')
	})

	test('still runs in development, so the refusals above are not a broken bundle', () => {
		const out = run('development')
		expect(out.console).toBe('allowed')
		expect(out.picked).toBe('allowed')
	})
})

test('no source file in this package reads the environment itself', () => {
	// Guards take the environment as an argument. A direct read would be inlined by `bun build` again.
	const sources = readdirSync(SRC).filter(name => name.endsWith('.ts') && !name.endsWith('.test.ts'))
	expect(sources.length).toBeGreaterThan(0)
	for (const name of sources) {
		// Comments may explain the rule; only code counts.
		const text = readFileSync(join(SRC, name), 'utf8')
			.replace(/\/\*[\s\S]*?\*\//g, '')
			.replace(/\/\/.*$/gm, '')
		expect({ name, reads: /\b(process\.env|Bun\.env|import\.meta\.env)\b/.test(text) }).toEqual({ name, reads: false })
	}
})
