/** The shopping list and where it is cheapest. */
import { AppError } from 'core'
import { and, desc, eq, inArray, listItems, superProducts, users } from 'db'
import { Elysia, t } from 'elysia'
import { geocode, searchCities } from 'supermarkets'
import { authPlugin } from '../auth'
import type { Deps } from '../deps'
import { addToList } from '../lib/actions'
import { compareList, searchProducts, shoppingScope } from '../lib/market'
import { IdT, LatT, LonT, NameT } from './schemas'

const ok = { ok: true as const }
const BarcodeT = t.String({ pattern: '^\\d{8,14}$' })
const QtyT = t.Integer({ minimum: 1, maximum: 99 })

export const shoppingRoutes = (deps: Deps) => {
	const { db, limiter } = deps
	return (
		new Elysia({ prefix: '/shopping' })
			.use(authPlugin(deps))
			.get(
				'/list',
				async ({ viewer: { user } }) => {
					const { where, householdId } = await shoppingScope(db, user.id)
					const rows = await db
						.select({ item: listItems, product: superProducts, by: users.name })
						.from(listItems)
						.innerJoin(users, eq(users.id, listItems.userId))
						.leftJoin(superProducts, eq(superProducts.barcode, listItems.barcode))
						.where(where)
						.orderBy(listItems.done, desc(listItems.createdAt))
					return {
						shared: householdId !== null,
						items: rows.map(({ item, product, by }) => ({
							id: item.id,
							name: item.name,
							qty: item.qty,
							done: item.done,
							barcode: item.barcode,
							by: { name: by, me: item.userId === user.id },
							product: product ? { name: product.name, maker: product.maker, size: product.size } : null,
						})),
					}
				},
				{ auth: true },
			)
			.post('/list', async ({ viewer: { user }, body }) => ({ id: (await addToList(db, user.id, body)).id }), {
				auth: true,
				body: t.Object({ name: NameT, barcode: t.Optional(t.Nullable(BarcodeT)), qty: t.Optional(QtyT) }),
			})
			.patch(
				'/list/:id',
				async ({ viewer: { user }, params, body }) => {
					const { where } = await shoppingScope(db, user.id)
					const [row] = await db
						.update(listItems)
						.set(body)
						.where(and(where, eq(listItems.id, params.id)))
						.returning({ id: listItems.id })
					if (!row) throw new AppError('NOT_FOUND')
					return ok
				},
				{
					auth: true,
					params: t.Object({ id: IdT }),
					body: t.Object(
						{
							name: t.Optional(NameT),
							qty: t.Optional(QtyT),
							done: t.Optional(t.Boolean()),
							barcode: t.Optional(t.Nullable(BarcodeT)),
						},
						{ minProperties: 1 },
					),
				},
			)
			.post(
				'/list/remove',
				async ({ viewer: { user }, body }) => {
					const { where } = await shoppingScope(db, user.id)
					await db
						.delete(listItems)
						.where(and(where, body.ids ? inArray(listItems.id, body.ids) : eq(listItems.done, true)))
					return ok
				},
				{ auth: true, body: t.Object({ ids: t.Optional(t.Array(IdT, { minItems: 1, maxItems: 200 })) }) },
			)
			.get('/products', async ({ query }) => searchProducts(db, query.q), {
				auth: true,
				query: t.Object({ q: t.String({ minLength: 2, maxLength: 60 }) }),
			})
			/** The current position, when given, is used for this answer only and is not saved. */
			.post('/compare', async ({ viewer: { user }, body }) => compareList(db, user.id, body.at), {
				auth: true,
				body: t.Object({ at: t.Optional(t.Object({ lat: LatT, lon: LonT })) }),
			})
			.get('/cities', ({ query }) => searchCities(query.q), {
				auth: true,
				query: t.Object({ q: t.String({ minLength: 1, maxLength: 40 }) }),
			})
			/** Only on the person's press of "find": the address goes to OpenStreetMap's search. */
			.post(
				'/geocode',
				async ({ body, request }) => {
					if (!limiter.take('geocode', request, { windowMs: 60_000, max: 10 }).ok) throw new AppError('RATE_LIMITED')
					const point = await geocode(body.address)
					if (!point) throw new AppError('NOT_FOUND', 'The address was not found')
					return point
				},
				{ auth: true, body: t.Object({ address: t.String({ minLength: 3, maxLength: 120 }) }) },
			)
	)
}
