/**
 * A payment noted by the iPhone the moment Apple Pay is used (a Shortcuts automation posts it). The token can add
 * notes and nothing else. When the card reports the same charge, the note steps aside (lib/finance matchNotes).
 */
import { AppError, currencyOf } from 'core'
import { eq, profiles } from 'db'
import { Elysia, t } from 'elysia'
import type { Deps } from '../deps'
import { addManual } from '../lib/actions'
import { sha256 } from '../lib/secrets'

/** Shortcuts sends the amount as shown: "₪42.90", "42,90 €", "1,234.50". */
export const readAmount = (raw: string | number): { amount: number; currency: string } | null => {
	const text = String(raw).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\s]/g, '')
	let digits = text.replace(/[^\d.,]/g, '')
	// The last separator with one or two digits after it is the decimal point; the others group thousands.
	const decimal = /[.,](\d{1,2})$/.exec(digits)
	digits = decimal
		? `${digits.slice(0, decimal.index).replace(/[.,]/g, '')}.${decimal[1]}`
		: digits.replace(/[.,]/g, '')
	const amount = Math.round(Number(digits) * 100)
	return digits && amount > 0 && amount < 100_000_000 ? { amount, currency: currencyOf(text) } : null
}

export const intakeRoutes = (deps: Deps) =>
	new Elysia().post(
		'/intake/apple-pay',
		async ({ request, body }) => {
			if (!deps.limiter.take('intake', request, { windowMs: 60_000, max: 30 }).ok) throw new AppError('RATE_LIMITED')
			const token = /^Bearer\s+(\S{20,100})$/i.exec(request.headers.get('authorization') ?? '')?.[1]
			const [profile] = token
				? await deps.db
						.select()
						.from(profiles)
						.where(eq(profiles.intakeHash, sha256(token)))
				: []
			if (!profile) throw new AppError('UNAUTHORIZED')
			const read = readAmount(body.amount)
			if (!read) throw new AppError('INVALID', 'The amount could not be read')
			const name = body.merchant?.trim().slice(0, 80) || 'Apple Pay'
			// Another currency has no shekel amount until the card reports it: 0 counts nowhere, and the original is kept.
			const foreign = read.currency !== 'ILS'
			await addManual(deps.db, profile.userId, {
				name,
				amount: foreign ? 0 : -read.amount,
				source: 'apple_pay',
				...(foreign ? { originalAmount: -read.amount, originalCurrency: read.currency } : {}),
			})
			return { ok: true as const }
		},
		{
			body: t.Object({
				amount: t.Union([t.String({ maxLength: 40 }), t.Number()]),
				merchant: t.Optional(t.String({ maxLength: 200 })),
			}),
		},
	)
