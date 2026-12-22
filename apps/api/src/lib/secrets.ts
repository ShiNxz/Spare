/**
 * Secrets at rest (core/crypto's seal), each bound to the row it belongs to by its AAD, so a sealed value copied to
 * another row does not open there.
 */
import { createHmac } from 'node:crypto'
import { needsReseal, openSecret, type SealKey, sealSecret } from 'core/crypto'

export const AAD = { connection: (id: string) => `connection/${id}` }

export interface Secrets {
	seal(plain: string, aad: string): Promise<string>
	open(sealed: string, aad: string): Promise<string>
	/** The same secret under the newest key, or null when it is already there. */
	reseal(sealed: string, aad: string): Promise<string | null>
	/** A keyed hash: a counter's key can name a bank login or a phone, and the database alone cannot tell which. */
	tag(value: string): string
}

export const createSecrets = (keys: readonly SealKey[]): Secrets => ({
	seal: (plain, aad) => sealSecret(plain, { keys, aad }),
	open: (sealed, aad) => openSecret(sealed, { keys, aad }),
	reseal: async (sealed, aad) =>
		needsReseal(sealed, keys) ? sealSecret(await openSecret(sealed, { keys, aad }), { keys, aad }) : null,
	tag: value =>
		createHmac('sha256', keys[0]?.key ?? '')
			.update(`tag/${value}`)
			.digest('hex'),
})

/** SHA-256 hex, for API keys and client secrets (stored hashed, looked up by hash). */
export const sha256 = (value: string): string => new Bun.CryptoHasher('sha256').update(value).digest('hex')

/** Constant-time comparison of two hex digests. */
export const sameHash = (a: string, b: string): boolean => {
	if (a.length !== b.length) return false
	let diff = 0
	for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
	return diff === 0
}
