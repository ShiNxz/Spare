import known from './known-stores.json' with { type: 'json' }
import type { ParsedStore } from './parse'

/**
 * Rami Levi and Osher Ad publish their branch list only now and then, and the portal keeps a file for about three days.
 * This is each chain's last published list (November-December 2026), limited to the branches with a price file: what to
 * start from until the next one is published. Two branches at road junctions carry the settlement beside them.
 */
export const knownStores = (chainId: string): ParsedStore[] =>
	((known as Record<string, string[][]>)[chainId] ?? []).map(([code = '', name = '', address = '', city = '']) => ({
		code,
		name,
		address,
		city,
	}))
