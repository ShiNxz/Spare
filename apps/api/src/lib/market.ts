/** Supermarket prices: which branches are near home, keeping their prices fresh, and comparing the list. */
import { compareBasket, distanceKm, type Point } from 'core'
import {
	and,
	type Database,
	eq,
	type Executor,
	inArray,
	isNotNull,
	isNull,
	listItems,
	or,
	profiles,
	households,
	sql,
	superChains,
	superPrices,
	superProducts,
	superStores,
	type SuperStore,
	desc,
	notInArray,
} from 'db'
import { archivedStores, CHAINS, cityOfStore, geocode, parsePrices, parseStores, portalOf } from 'supermarkets'
import { householdOf, profileOf } from './finance'
import type { Logger } from './logger'

export const RADIUS_KM = 15
const PER_CHAIN = 4
/**
 * A branch known only by its city sits on the city's center, which is also where a home given as a city sits: without a
 * floor it would look zero kilometers away and win every comparison.
 */
const UNKNOWN_KM = 2
const STORES_EVERY_MS = 22 * 3_600_000
const PRICES_EVERY_MS = 20 * 3_600_000
/** After a list or a price file was not there or did not load: the loop runs every minute, the portals are not ours. */
const RETRY_MS = 3_600_000

export const homeOf = async (db: Executor, userId: string): Promise<(Point & { label: string }) | null> => {
	const profile = await profileOf(db, userId)
	if (profile.homeLat !== null && profile.homeLon !== null)
		return { lat: profile.homeLat, lon: profile.homeLon, label: profile.homeLabel ?? 'הבית' }
	const household = await householdOf(db, userId)
	if (household && household.homeLat !== null && household.homeLon !== null)
		return { lat: household.homeLat, lon: household.homeLon, label: household.homeLabel ?? 'הבית' }
	return null
}

/** The closest branches of each chain, so one chain with many branches does not fill the list. */
export const nearStores = (stores: readonly SuperStore[], home: Point) => {
	const near = stores
		.filter((s): s is SuperStore & { lat: number; lon: number } => s.lat !== null && s.lon !== null)
		.map(store => ({ store, km: distanceKm(home, store) }))
		.filter(s => s.km <= RADIUS_KM)
		.sort((a, b) => a.km - b.km)
	const taken = new Map<string, number>()
	return near.filter(({ store }) => {
		const count = taken.get(store.chainId) ?? 0
		taken.set(store.chainId, count + 1)
		return count < PER_CHAIN
	})
}

export const shoppingScope = async (db: Executor, userId: string) => {
	const household = await householdOf(db, userId)
	return {
		householdId: household?.id ?? null,
		where: household
			? eq(listItems.householdId, household.id)
			: and(eq(listItems.userId, userId), isNull(listItems.householdId)),
	}
}

export const searchProducts = async (db: Executor, query: string, limit = 20) => {
	const words = query.trim().split(/\s+/).filter(Boolean).slice(0, 5)
	if (!words.length) return []
	if (/^\d{8,14}$/.test(query.trim()))
		return db
			.select()
			.from(superProducts)
			.where(eq(superProducts.barcode, query.trim().replace(/^0+/, '')))
	const like = (word: string) => `%${word.replace(/[\\%_]/g, '\\$&')}%`
	return db
		.select()
		.from(superProducts)
		.where(
			and(
				...words.map(word =>
					or(sql`${superProducts.name} ilike ${like(word)}`, sql`${superProducts.maker} ilike ${like(word)}`),
				),
			),
		)
		.orderBy(
			sql`(${superProducts.name} ilike ${`${words[0]?.replace(/[\\%_]/g, '\\$&')}%`}) desc`,
			desc(superProducts.stores),
			sql`length(${superProducts.name})`,
		)
		.limit(limit)
}

export const compareList = async (db: Executor, userId: string, at?: Point) => {
	const home = at ? { ...at, label: 'המיקום שלי' } : await homeOf(db, userId)
	const { where } = await shoppingScope(db, userId)
	const items = await db
		.select()
		.from(listItems)
		.where(and(where, eq(listItems.done, false)))
	const chains = await db.select().from(superChains)
	const missingLists = chains.filter(c => c.storesAt === null).map(c => c.name)
	if (!home)
		return {
			home: null,
			items: items.length,
			lines: [],
			priced: 0,
			quotes: [],
			cheapest: null,
			nearest: null,
			recommended: null,
			updatedAt: null,
			pendingStores: 0,
			missingLists,
		}
	const near = nearStores(await db.select().from(superStores), home)
	const ready = near.filter(n => n.store.pricesAt)
	const barcodes = items.map(i => i.barcode).filter((b): b is string => b !== null)
	const rows =
		ready.length && barcodes.length
			? await db
					.select()
					.from(superPrices)
					.where(
						and(
							inArray(
								superPrices.storeId,
								ready.map(r => r.store.id),
							),
							inArray(superPrices.barcode, barcodes),
						),
					)
			: []
	const byStore = new Map<string, Map<string, number>>()
	for (const row of rows) byStore.set(row.storeId, (byStore.get(row.storeId) ?? new Map()).set(row.barcode, row.price))
	const result = compareBasket(
		items.filter(i => i.barcode).map(i => ({ id: i.id, barcode: i.barcode as string, qty: i.qty })),
		ready.map(r => ({
			id: r.store.id,
			km: r.store.precision === 'street' ? r.km : Math.max(r.km, UNKNOWN_KM),
			prices: byStore.get(r.store.id) ?? new Map(),
		})),
	)
	const nameOf = new Map(chains.map(c => [c.id, c.name]))
	const info = new Map(ready.map(r => [r.store.id, r.store]))
	const seen = new Set(rows.map(r => r.barcode))
	return {
		home: { label: home.label, lat: home.lat, lon: home.lon },
		items: items.length,
		/** What was compared. `priced` is false when no branch around has a price for it. */
		lines: items.map(i => ({
			id: i.id,
			name: i.name,
			qty: i.qty,
			barcode: i.barcode,
			priced: i.barcode !== null && seen.has(i.barcode),
		})),
		priced: seen.size,
		...result,
		quotes: result.quotes.map(q => {
			const store = info.get(q.storeId) as SuperStore
			return {
				...q,
				/** One unit of each item here, by the item's id. */
				prices: Object.fromEntries(
					items.flatMap(i => {
						const price = i.barcode ? byStore.get(q.storeId)?.get(i.barcode) : undefined
						return price === undefined ? [] : [[i.id, price] as const]
					}),
				),
				chain: nameOf.get(store.chainId) ?? '',
				chainId: store.chainId,
				name: store.name,
				address: store.address,
				city: store.city,
				exact: store.precision === 'street',
				updatedAt: store.pricesAt?.toISOString() ?? null,
			}
		}),
		updatedAt:
			ready
				.map(r => r.store.pricesAt?.toISOString() ?? '')
				.sort()
				.at(0) ?? null,
		pendingStores: near.length - ready.length,
		missingLists,
	}
}

const homes = async (db: Database): Promise<Point[]> => {
	const people = await db
		.select({ lat: profiles.homeLat, lon: profiles.homeLon })
		.from(profiles)
		.where(isNotNull(profiles.homeLat))
	const shared = await db
		.select({ lat: households.homeLat, lon: households.homeLon })
		.from(households)
		.where(isNotNull(households.homeLat))
	return [...people, ...shared].filter((p): p is Point => p.lat !== null && p.lon !== null)
}

const lastAsked = new Map<string, number>()

/** One pass of the jobs loop: branch lists once a day, then the prices of branches near someone's home. */
export const refreshMarket = async (
	deps: { db: Database; logger: Logger },
	sources: { portals: typeof portalOf; archive: typeof archivedStores } = {
		portals: portalOf,
		archive: archivedStores,
	},
	/** When each chain and branch was last asked for, kept between passes. */
	asked: Map<string, number> = lastAsked,
): Promise<{ stores: number; prices: number }> => {
	const { db, logger } = deps
	const places = await homes(db)
	const done = { stores: 0, prices: 0 }
	if (places.length === 0) return done
	const now = Date.now()
	const due = (key: string) => {
		if (now - (asked.get(key) ?? 0) < RETRY_MS) return false
		asked.set(key, now)
		return true
	}
	await db
		.insert(superChains)
		.values(CHAINS.map(({ id, name }) => ({ id, name })))
		.onConflictDoNothing()
	const known = new Map((await db.select().from(superChains)).map(c => [c.id, c]))
	for (const chain of CHAINS) {
		const row = known.get(chain.id)
		const portal = sources.portals(chain)
		if ((!row?.storesAt || now - row.storesAt.getTime() > STORES_EVERY_MS) && due(chain.id)) {
			try {
				const xml = await portal.stores().catch(error => {
					logger.warn('branch list failed at the portal', { chain: chain.id, error })
					return null
				})
				const listed = xml ? parseStores(xml) : []
				// Not in the portal today: the last one it had, from the archive. It may be older than the list we have, and
				// it is somebody else's copy: where there is a list already it only adds branches.
				const onlyAdd = !listed.length && !!row?.storesAt
				const stores = listed.length ? listed : await sources.archive(chain)
				if (stores.length) {
					const values = stores.map(store => {
						const city = cityOfStore(store)
						return {
							id: `${chain.id}-${store.code}`,
							chainId: chain.id,
							code: store.code,
							name: store.name || store.address,
							address: store.address,
							city: city?.name ?? '',
							lat: city?.lat ?? null,
							lon: city?.lon ?? null,
							precision: city ? ('city' as const) : null,
						}
					})
					await db.transaction(async tx => {
						// A branch that moved, or had no known city, is placed again; the rest keep the point their address gave.
						const moved = sql`(${superStores.address} <> excluded.address or ${superStores.city} <> excluded.city or ${superStores.lat} is null)`
						const known = onlyAdd
							? new Set(
									(
										await tx.select({ id: superStores.id }).from(superStores).where(eq(superStores.chainId, chain.id))
									).map(s => s.id),
								)
							: new Set<string>()
						const fresh = values.filter(v => !known.has(v.id))
						for (let i = 0; i < fresh.length; i += 200)
							await tx
								.insert(superStores)
								.values(fresh.slice(i, i + 200))
								.onConflictDoUpdate({
									target: superStores.id,
									set: {
										name: sql`excluded.name`,
										address: sql`excluded.address`,
										city: sql`excluded.city`,
										lat: sql`case when ${moved} then excluded.lat else ${superStores.lat} end`,
										lon: sql`case when ${moved} then excluded.lon else ${superStores.lon} end`,
										precision: sql`case when ${moved} then excluded.precision else ${superStores.precision} end`,
									},
								})
						if (!listed.length) return
						// Closed branches leave with the list. A list cut in half is a broken file, not a wave of closures.
						const kept = values.map(v => v.id)
						const gone = and(eq(superStores.chainId, chain.id), notInArray(superStores.id, kept))
						if ((await tx.$count(superStores, gone)) <= kept.length) await tx.delete(superStores).where(gone)
					})
					await db.update(superChains).set({ storesAt: new Date(), error: null }).where(eq(superChains.id, chain.id))
					done.stores += stores.length
				} else
					await db.update(superChains).set({ error: 'no branch list published' }).where(eq(superChains.id, chain.id))
			} catch (error) {
				logger.warn('branch list failed', { chain: chain.id, error })
				await db.update(superChains).set({ error: 'branch list failed' }).where(eq(superChains.id, chain.id))
			}
		}
		const stores = await db.select().from(superStores).where(eq(superStores.chainId, chain.id))
		const wanted = new Map(places.flatMap(home => nearStores(stores, home)).map(n => [n.store.id, n.store]))
		for (const store of wanted.values()) {
			if (store.precision === 'city' && store.address && store.city) {
				const point = await geocode(`${store.address}, ${store.city}`)
				// A street of the same name in another city is worse than the city's center.
				const ok = point && distanceKm(point, store as Point) < 12
				await db
					.update(superStores)
					.set(ok ? { ...point, precision: 'street' } : { precision: null })
					.where(eq(superStores.id, store.id))
			}
			if (store.pricesAt && now - store.pricesAt.getTime() < PRICES_EVERY_MS) continue
			if (!due(store.id)) continue
			try {
				const xml = await portal.prices(store.code)
				const prices = xml ? parsePrices(xml) : []
				if (prices.length < 100) continue
				await db.transaction(async tx => {
					await tx.delete(superPrices).where(eq(superPrices.storeId, store.id))
					for (let i = 0; i < prices.length; i += 2_000) {
						const part = prices.slice(i, i + 2_000)
						await tx
							.insert(superPrices)
							.values(part.map(p => ({ storeId: store.id, barcode: p.barcode, price: p.price })))
						await tx
							.insert(superProducts)
							.values(part.map(({ price: _price, ...p }) => p))
							.onConflictDoNothing()
					}
					await tx.update(superStores).set({ pricesAt: new Date(), error: null }).where(eq(superStores.id, store.id))
				})
				done.prices++
			} catch (error) {
				logger.warn('prices failed', { store: store.id, error })
				await db.update(superStores).set({ error: 'prices failed' }).where(eq(superStores.id, store.id))
			}
		}
	}
	if (done.prices)
		await db.execute(
			sql`update super_products p set stores = c.n from (select barcode, count(*)::int n from super_prices group by barcode) c where c.barcode = p.barcode and p.stores <> c.n`,
		)
	return done
}
