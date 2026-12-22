/**
 * bun run setup: writes the root .env for local work when there is none, with keys made on this machine. Prints no
 * secret. Without VERIFLY_TOKEN the sign-in code in development is the fixed one packages/verifly documents.
 */
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const file = join(import.meta.dir, '..', '.env')
if (existsSync(file)) {
	console.log('setup: .env is already there; left as it is')
	process.exit(0)
}
const random = (bytes: number) => Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString('base64')
writeFileSync(
	file,
	[
		'DATABASE_URL=postgres://yitra@127.0.0.1:5470/yitra',
		'WEB_URL=http://localhost:4600',
		'API_INTERNAL_URL=http://127.0.0.1:4601',
		'API_PORT=4601',
		`BETTER_AUTH_SECRET=${random(32)}`,
		`SEAL_KEYS=k1:${random(32)}`,
		'# SMS codes (verifly). Empty in development: the code is fixed.',
		'VERIFLY_TOKEN=',
		'# The money manager. Empty: it says it is not set up.',
		'ANTHROPIC_API_KEY=',
		'# Chrome or Chromium for reading banks.',
		'CHROMIUM_PATH=',
		'',
	].join('\n'),
	{ mode: 0o600 },
)
console.log('setup: .env written. Next: bun push:keys, bun infra:up, bun db:migrate')
