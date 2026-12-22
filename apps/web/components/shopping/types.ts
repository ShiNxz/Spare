import type { Api } from 'backend-api'

export type List = NonNullable<Awaited<ReturnType<Api['shopping']['list']['get']>>['data']>
export type Item = List['items'][number]
export type Product = NonNullable<Awaited<ReturnType<Api['shopping']['products']['get']>>['data']>[number]
export type Comparison = NonNullable<Awaited<ReturnType<Api['shopping']['compare']['post']>>['data']>
export type Quote = Comparison['quotes'][number]

export const NAME_MAX = 80
export const QTY_MAX = 99
/** On screen before the server has given it an id: it cannot be changed yet. */
export const isNew = (item: Item) => item.id.startsWith('new:')

/** "תנובה, 1 ליטר". Some files write dashes where there is no maker. */
export const detailOf = (product: { maker: string; size: string } | null) =>
	[product?.maker, product?.size].filter(text => text && /[\p{L}\d]/u.test(text)).join(', ')
