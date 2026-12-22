/**
 * A Web Push (VAPID) key pair for the app's notifications: a P-256 pair, base64url, as `web-push` makes them.
 *
 *   bun push:keys           writes VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY into the root .env when it has none,
 *                           and prints nothing secret
 *   bun push:keys --print   prints a new pair, for the owner to paste into the api's and the jobs' env in Seylo
 *
 * Changing the pair later stops every device until it turns notifications on again (a subscription is bound to the
 * public key it was made with), so production keeps its first pair.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const pair = async () => {
	const keys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
	const publicKey = Buffer.from(await crypto.subtle.exportKey('raw', keys.publicKey)).toString('base64url')
	const jwk = await crypto.subtle.exportKey('jwk', keys.privateKey)
	if (!jwk.d) throw new Error('no private key')
	return { publicKey, privateKey: jwk.d }
}

const { publicKey, privateKey } = await pair()

if (process.argv.includes('--print')) {
	console.log(`VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}`)
	process.exit(0)
}

const file = join(import.meta.dir, '..', '.env')
if (!existsSync(file)) {
	console.error('push:keys: no .env at the repository root (copy .env.example first)')
	process.exit(1)
}
const lines = readFileSync(file, 'utf8').split('\n')
const has = (name: string) => lines.some(line => new RegExp(`^${name}=\\S`).test(line))
if (has('VAPID_PUBLIC_KEY') || has('VAPID_PRIVATE_KEY')) {
	console.log('push:keys: .env already has VAPID keys; left as they are')
	process.exit(0)
}
const kept = lines.filter(line => !/^VAPID_(PUBLIC|PRIVATE)_KEY=/.test(line))
while (kept.length && kept[kept.length - 1] === '') kept.pop()
kept.push(`VAPID_PUBLIC_KEY=${publicKey}`, `VAPID_PRIVATE_KEY=${privateKey}`, '')
writeFileSync(file, kept.join('\n'), { mode: 0o600 })
console.log('push:keys: VAPID keys written to .env (restart the api and the jobs)')
