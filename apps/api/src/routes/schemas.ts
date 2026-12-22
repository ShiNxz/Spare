/** Request schemas shared by the routes, from core's closed sets. */
import type { TUnsafe } from '@sinclair/typebox'
import { ACCOUNT_KINDS, INCOME_KIND_KEYS, SPEND_CATEGORIES, SPLIT_MODES, VISIBILITIES } from 'core'
import { t } from 'elysia'

/**
 * One of a list of strings. Not `t.UnionEnum`: it sets `default` to the first value, so an optional filter left out
 * arrives as that value. Typed as `T` (a union over a mapped array is `never` to Eden).
 */
export const oneOf = <const T extends string>(values: readonly T[]) =>
	t.Union(values.map(value => t.Literal(value))) as unknown as TUnsafe<T>

/** Whole numbers by id. Typed by hand: a record over a string schema is `{}` to TypeScript. */
export const NumbersT = t.Record(
	t.String({ maxLength: 40 }),
	t.Integer({ minimum: -1_000_000_000, maximum: 1_000_000_000 }),
	{ maxProperties: 10 },
) as unknown as TUnsafe<Record<string, number>>

export const IdT = t.String({ minLength: 4, maxLength: 40, pattern: '^[a-z]{2,4}_[1-9A-HJ-NP-Za-km-z]{22}$' })
export const DayT = t.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' })
export const NameT = t.String({ minLength: 1, maxLength: 80 })
/** agorot, up to ten million shekels */
export const AmountT = t.Integer({ minimum: -1_000_000_000, maximum: 1_000_000_000 })
export const PositiveT = t.Integer({ minimum: 1, maximum: 1_000_000_000 })
export const CategoryT = oneOf(SPEND_CATEGORIES)
export const IncomeKindT = oneOf(INCOME_KIND_KEYS)
export const VisibilityT = oneOf(VISIBILITIES)
export const SplitModeT = oneOf(SPLIT_MODES)
export const AccountKindT = oneOf(ACCOUNT_KINDS)
export const LatT = t.Number({ minimum: 29, maximum: 34 })
export const LonT = t.Number({ minimum: 34, maximum: 36.5 })
