/**
 * Sealed secrets at rest: bank logins (AAD `connection/<id>`).
 *
 * AES-256-GCM through Web Crypto, a fresh 12-byte IV per seal, and the row's
 * id as additional authenticated data, so a ciphertext copied into another
 * row doesn't open. Format: `v1:<kid>:<iv>:<ct+tag>`, base64url parts.
 *
 * Keys come from `SEAL_KEYS` (`kid:base64key,...`): the first seals, every one
 * opens, which is how a key is rotated without re-sealing everything at once.
 *
 * Server-only: imported as `core/crypto`, never through core's barrel, so no
 * browser bundle carries it. Errors never carry the plaintext, the key or the
 * ciphertext.
 */

export const SEAL_VERSION = 'v1'
const IV_BYTES = 12
const KEY_BYTES = 32
/** GCM's tag, appended to the ciphertext by Web Crypto. */
const TAG_BYTES = 16
const KID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/

export interface SealKey {
	kid: string
	/** 32 raw bytes. */
	key: Uint8Array
}

export type SealErrorCode = 'KEYS_INVALID' | 'SEALED_MALFORMED' | 'SEAL_KEY_UNKNOWN' | 'SEAL_OPEN_FAILED'

export class SealError extends Error {
	readonly code: SealErrorCode
	constructor(code: SealErrorCode, message: string) {
		super(message)
		this.name = 'SealError'
		this.code = code
	}
}

// base64 and base64url, without Buffer so the module stays runtime-neutral ------------

const bytesToBinary = (bytes: Uint8Array): string => {
	let out = ''
	for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
	return out
}

const binaryToBytes = (binary: string): Uint8Array => {
	const out = new Uint8Array(binary.length)
	for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
	return out
}

export const toBase64Url = (bytes: Uint8Array): string =>
	btoa(bytesToBinary(bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** Strict: only the base64url alphabet, no padding. Null for anything else. */
export const fromBase64Url = (text: string): Uint8Array | null => {
	if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null
	const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4)
	try {
		return binaryToBytes(atob(padded))
	} catch {
		return null
	}
}

/**
 * A key as `openssl rand -base64 32` prints it, or base64url without padding
 * (what Node's `randomBytes(32).toString('base64url')` gives; the dev .env has
 * one). Both decode to the same 32 bytes.
 */
const fromBase64 = (text: string): Uint8Array | null => {
	if (/^[A-Za-z0-9+/]*={0,2}$/.test(text) && text.length % 4 === 0) {
		try {
			return binaryToBytes(atob(text))
		} catch {
			return null
		}
	}
	return fromBase64Url(text.replace(/=+$/, ''))
}

/**
 * Parses `kid:base64key,kid:base64key`. Throws `KEYS_INVALID` on an empty
 * list, a duplicate kid, or a key that isn't exactly 32 bytes: a boot that
 * can't seal must fail, not store tokens in the clear.
 */
export const parseSealKeys = (value: string): SealKey[] => {
	const entries = value
		.split(',')
		.map(part => part.trim())
		.filter(Boolean)
	if (entries.length === 0) throw new SealError('KEYS_INVALID', 'No sealing keys configured')
	const seen = new Set<string>()
	return entries.map((entry, index) => {
		const separator = entry.indexOf(':')
		const kid = separator > 0 ? entry.slice(0, separator) : ''
		const key = separator > 0 ? fromBase64(entry.slice(separator + 1)) : null
		if (!KID_PATTERN.test(kid)) throw new SealError('KEYS_INVALID', `Sealing key ${index + 1} has no valid kid`)
		if (seen.has(kid)) throw new SealError('KEYS_INVALID', `Sealing key id ${kid} appears twice`)
		if (!key || key.length !== KEY_BYTES) {
			throw new SealError('KEYS_INVALID', `Sealing key ${kid} must be ${KEY_BYTES} bytes of base64`)
		}
		seen.add(kid)
		return { kid, key }
	})
}

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

const imported = new WeakMap<Uint8Array, Promise<CryptoKey>>()

const cryptoKey = (key: Uint8Array): Promise<CryptoKey> => {
	let promise = imported.get(key)
	if (!promise) {
		promise = crypto.subtle.importKey('raw', key as Uint8Array<ArrayBuffer>, { name: 'AES-GCM' }, false, [
			'encrypt',
			'decrypt',
		])
		imported.set(key, promise)
	}
	return promise
}

export interface SealOptions {
	keys: readonly SealKey[]
	/** The row the secret belongs to (the proxy id, or `number_id/type/key_id`). Required: never empty. */
	aad: string
}

const checkOptions = (options: SealOptions): void => {
	if (options.keys.length === 0) throw new SealError('KEYS_INVALID', 'No sealing keys configured')
	if (!options.aad) throw new SealError('KEYS_INVALID', 'Sealing needs the owning row id as AAD')
}

/** Seals with the first key. */
export const sealSecret = async (plain: string, options: SealOptions): Promise<string> => {
	checkOptions(options)
	const { kid, key } = options.keys[0] as SealKey
	const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
	const sealed = await crypto.subtle.encrypt(
		{ name: 'AES-GCM', iv, additionalData: encoder.encode(options.aad), tagLength: TAG_BYTES * 8 },
		await cryptoKey(key),
		encoder.encode(plain),
	)
	return `${SEAL_VERSION}:${kid}:${toBase64Url(iv)}:${toBase64Url(new Uint8Array(sealed))}`
}

export interface ParsedSealed {
	version: string
	kid: string
	iv: Uint8Array
	ciphertext: Uint8Array
}

/** The parts of a sealed value, or null when it isn't one. Never decrypts. */
export const parseSealed = (sealed: string): ParsedSealed | null => {
	const parts = sealed.split(':')
	if (parts.length !== 4) return null
	const [version, kid, ivText, ctText] = parts as [string, string, string, string]
	if (version !== SEAL_VERSION || !KID_PATTERN.test(kid)) return null
	const iv = fromBase64Url(ivText)
	const ciphertext = fromBase64Url(ctText)
	if (!iv || iv.length !== IV_BYTES || !ciphertext || ciphertext.length < TAG_BYTES) return null
	return { version, kid, iv, ciphertext }
}

/** The key id a value was sealed with, for the rotation sweep ("re-seal everything not on the first key"). */
export const sealedKeyId = (sealed: string): string | null => parseSealed(sealed)?.kid ?? null

/**
 * Opens a sealed value with whichever configured key sealed it. Throws
 * `SEALED_MALFORMED`, `SEAL_KEY_UNKNOWN` (the kid was removed from env) or
 * `SEAL_OPEN_FAILED` (wrong AAD, tampering, or a different key under the same kid).
 */
export const openSecret = async (sealed: string, options: SealOptions): Promise<string> => {
	checkOptions(options)
	const parsed = parseSealed(sealed)
	if (!parsed) throw new SealError('SEALED_MALFORMED', 'Not a sealed value')
	const entry = options.keys.find(k => k.kid === parsed.kid)
	if (!entry) throw new SealError('SEAL_KEY_UNKNOWN', `No sealing key with id ${parsed.kid}`)
	let plain: ArrayBuffer
	try {
		plain = await crypto.subtle.decrypt(
			{
				name: 'AES-GCM',
				iv: parsed.iv as Uint8Array<ArrayBuffer>,
				additionalData: encoder.encode(options.aad),
				tagLength: TAG_BYTES * 8,
			},
			await cryptoKey(entry.key),
			parsed.ciphertext as Uint8Array<ArrayBuffer>,
		)
	} catch {
		throw new SealError('SEAL_OPEN_FAILED', 'The sealed value did not open')
	}
	try {
		return decoder.decode(plain)
	} catch {
		throw new SealError('SEAL_OPEN_FAILED', 'The sealed value did not open')
	}
}

/** Whether a value should be re-sealed: sealed with a key other than the current first one. */
export const needsReseal = (sealed: string, keys: readonly SealKey[]): boolean => {
	const kid = sealedKeyId(sealed)
	return kid !== null && kid !== keys[0]?.kid
}
