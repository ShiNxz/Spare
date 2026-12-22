import type { Point } from 'core'
import localities from './localities.json' with { type: 'json' }
import type { Fetch } from './feeds'

/** Every settlement in Israel (CBS, 2023): code, name, center, people. Ordered by size. */
const LIST = localities as unknown as [number, string, number, number, number][]
const byCode = new Map(LIST.map(row => [row[0], row]))
const clean = (name: string) =>
	name
		.replace(/["״'׳]/g, '')
		.replace(/[-־–]/g, ' ')
		.replace(/יי/g, 'י')
		.replace(/\s+/g, ' ')
		.trim()
const byName = new Map(LIST.map(row => [clean(row[1]), row]))
byName.set('תל אביב', byCode.get(5000) as (typeof LIST)[number])
// Shopping centers at road junctions, by the settlement beside them.
byName.set('שער בנימין', byCode.get(3763) as (typeof LIST)[number])
byName.set('גוש עציון', byCode.get(3604) as (typeof LIST)[number])

/** A chain's city field: a CBS code or a name. */
export const cityOf = (value: string): ({ name: string } & Point) | null => {
	const row = /^\d+$/.test(value.trim()) ? byCode.get(Number(value)) : byName.get(clean(value))
	return row ? { name: row[1], lat: row[2], lon: row[3] } : null
}

/** The city of a branch: its city field, or a city its name or address ends with (some chains send city "0"). */
export const cityOfStore = (store: { name: string; address: string; city: string }) => {
	const direct = cityOf(store.city)
	if (direct) return direct
	for (const text of [store.address, store.name]) {
		const words = clean(text.replace(/[,()]/g, ' ')).split(' ')
		for (let size = Math.min(3, words.length); size > 0; size--)
			for (let i = words.length - size; i >= 0; i--) {
				const row = byName.get(words.slice(i, i + size).join(' '))
				// A one-word match in a small place is more likely a street name.
				if (row && (size > 1 || row[4] > 15_000)) return { name: row[1], lat: row[2], lon: row[3] }
			}
	}
	return null
}

export const searchCities = (query: string, limit = 8): ({ name: string } & Point)[] => {
	const q = clean(query)
	if (!q) return []
	const starts = LIST.filter(row => clean(row[1]).startsWith(q))
	const has = LIST.filter(row => !clean(row[1]).startsWith(q) && clean(row[1]).includes(q))
	return [...starts, ...has].slice(0, limit).map(row => ({ name: row[1], lat: row[2], lon: row[3] }))
}

/**
 * A street address to a point, through OpenStreetMap's public search. Only the address is sent. At most one request a
 * second (their rule); the callers keep the answer.
 */
let last = 0
export const geocode = async (address: string, fetcher: Fetch = fetch): Promise<Point | null> => {
	const wait = last + 1_100 - Date.now()
	last = Math.max(Date.now(), last + 1_100)
	if (wait > 0) await new Promise(done => setTimeout(done, wait))
	const url = `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ format: 'json', limit: '1', countrycodes: 'il', q: address })}`
	try {
		const response = await fetcher(url, {
			headers: { 'user-agent': 'price-compare/1.0' },
			signal: AbortSignal.timeout(15_000),
		})
		if (!response.ok) return null
		const [hit] = (await response.json()) as { lat: string; lon: string }[]
		return hit ? { lat: Number(hit.lat), lon: Number(hit.lon) } : null
	} catch {
		return null
	}
}
