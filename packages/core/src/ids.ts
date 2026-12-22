/**
 * Prefixed ids: `<prefix>_<base58 body>`, 22 characters of body (about 128 bits). A raw id in a log, a URL
 * or a support message says what it is, and base58 keeps it double-click selectable and free of look-alikes.
 */
export const ID_PREFIXES = {
	// Better Auth's models (its generateId maps them here)
	user: 'usr',
	session: 'ses',
	account: 'acc',
	verification: 'ver',
	oauth: 'oau',
	household: 'hhd',
	invite: 'inv',
	connection: 'con',
	bankAccount: 'bac',
	transaction: 'txn',
	rule: 'rul',
	recurring: 'rec',
	budget: 'bud',
	goal: 'gol',
	deposit: 'dep',
	comment: 'cmt',
	alert: 'alr',
	settlement: 'stl',
	group: 'grp',
	member: 'mem',
	expense: 'exp',
	listItem: 'itm',
	message: 'msg',
	access: 'log',
	pushDevice: 'pdv',
} as const

export type IdEntity = keyof typeof ID_PREFIXES
export type IdPrefix = (typeof ID_PREFIXES)[IdEntity]

export const ID_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
export const ID_LENGTH = 22

/** Rejection sampling keeps the distribution flat across the 58-character alphabet. */
export const randomBase58 = (length: number): string => {
	const out: string[] = []
	const bytes = new Uint8Array(length * 2)
	while (out.length < length) {
		crypto.getRandomValues(bytes)
		for (const byte of bytes) {
			if (out.length === length) break
			// 232 = 4 * 58, the largest multiple of 58 below 256.
			if (byte < 232) out.push(ID_ALPHABET[byte % 58] as string)
		}
	}
	return out.join('')
}

export const newId = (entity: IdEntity): string => `${ID_PREFIXES[entity]}_${randomBase58(ID_LENGTH)}`

const ID_BODY = `[${ID_ALPHABET}]{${ID_LENGTH}}`

/** `^pay_[base58]{22}$` for TypeBox and route params. */
export const idPattern = (entity: IdEntity): string => `^${ID_PREFIXES[entity]}_${ID_BODY}$`

export const isId = (entity: IdEntity, value: unknown): value is string =>
	typeof value === 'string' && new RegExp(idPattern(entity)).test(value)

/** Better Auth's model names to our prefixes: its generateId receives the model. */
export const authModelEntity = (model: string): IdEntity => {
	switch (model) {
		case 'user':
		case 'users':
			return 'user'
		case 'session':
		case 'sessions':
			return 'session'
		case 'account':
		case 'accounts':
			return 'account'
		case 'verification':
		case 'verifications':
			return 'verification'
		default:
			return 'oauth'
	}
}
