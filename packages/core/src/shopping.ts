/** Where a shopping list is cheapest, and whether the trip is worth it. */
import { median } from './money'

export interface Point {
	lat: number
	lon: number
}

/** Kilometers in a straight line. */
export const distanceKm = (a: Point, b: Point): number => {
	const rad = Math.PI / 180
	const h =
		Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
		Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2
	return 2 * 6371 * Math.asin(Math.sqrt(h))
}

export interface BasketItem {
	id: string
	barcode: string
	qty: number
}
export interface PricedStore {
	id: string
	km: number
	/** agorot by barcode */
	prices: ReadonlyMap<string, number>
}

export interface StoreQuote {
	storeId: string
	km: number
	/** What the found items cost there. */
	total: number
	found: number
	/** Items this branch has no price for. */
	missing: string[]
	/** `total` plus the usual price elsewhere of what is missing, so branches compare fairly. */
	comparable: number
	/** `comparable` plus the drive there and back. */
	withTrip: number
}

export interface BasketResult {
	quotes: StoreQuote[]
	cheapest: string | null
	nearest: string | null
	recommended: string | null
}

/** Driving there and back, per kilometer from home: about 1.6 shekels a km of fuel and wear, both ways, on roads 1.3 times the straight line. */
export const TRIP_AGOROT_PER_KM = 420

export const compareBasket = (
	items: readonly BasketItem[],
	stores: readonly PricedStore[],
	tripPerKm = TRIP_AGOROT_PER_KM,
): BasketResult => {
	const usual = new Map<string, number>()
	for (const item of items) {
		const seen = stores.map(s => s.prices.get(item.barcode)).filter((p): p is number => p !== undefined)
		if (seen.length) usual.set(item.barcode, median(seen))
	}
	const priced = items.filter(item => usual.has(item.barcode))
	const quotes: StoreQuote[] = stores.map(store => {
		let total = 0
		let fill = 0
		const missing: string[] = []
		for (const item of priced) {
			const price = store.prices.get(item.barcode)
			if (price === undefined) {
				missing.push(item.id)
				fill += Math.round((usual.get(item.barcode) ?? 0) * item.qty)
			} else total += Math.round(price * item.qty)
		}
		const comparable = total + fill
		return {
			storeId: store.id,
			km: Math.round(store.km * 10) / 10,
			total,
			found: priced.length - missing.length,
			missing,
			comparable,
			withTrip: comparable + Math.round(store.km * tripPerKm),
		}
	})
	// A branch with under 60% of the list is not an answer to "where should I shop".
	const real = quotes.filter(q => priced.length > 0 && q.found >= priced.length * 0.6)
	const least = (key: 'comparable' | 'km' | 'withTrip') =>
		real.reduce<StoreQuote | null>((a, b) => (!a || b[key] < a[key] ? b : a), null)?.storeId ?? null
	return {
		quotes: quotes.sort((a, b) => a.withTrip - b.withTrip),
		cheapest: least('comparable'),
		nearest: least('km'),
		recommended: least('withTrip'),
	}
}
