/** Connecting banks and cards. Login details go in, sealed, and never come out of any route. */
import { COMPANIES, companyOf } from 'banks'
import { AppError, newId } from 'core'
import { and, bankAccounts, type Connection, connections, count, eq, ne, sql, transactions } from 'db'
import { Elysia, t } from 'elysia'
import { toE164 } from 'verifly'
import { authPlugin } from '../auth'
import type { Deps } from '../deps'
import { refreshPerson } from '../lib/finance'
import { logAccess } from '../lib/log'
import { AAD } from '../lib/secrets'
import { TOO_MANY } from '../lib/sync'
import { DAY, opensAt, reserve } from '../lib/usage'
import { IdT } from './schemas'

const Credentials = t.Record(t.String({ maxLength: 30 }), t.String({ minLength: 1, maxLength: 200 }), {
	maxProperties: 6,
})
const IdParams = t.Object({ id: IdT })
const ok = { ok: true as const }

/** Exactly the fields this company asks for, trimmed (a password is kept as typed). */
const checked = (companyId: string, input: Record<string, string>) => {
	const company = companyOf(companyId)
	if (!company) throw new AppError('NOT_FOUND')
	const out: Record<string, string> = {}
	for (const field of company.fields) {
		const typed = field.secret ? input[field.key] : input[field.key]?.trim()
		// One spelling per phone: the bank asks for +972..., and the limit on codes counts by it.
		const value = field.key === 'phoneNumber' && typed ? toE164(typed, 'IL') : typed
		if (!value || (field.digits && !/^\d{4,10}$/.test(value)))
			throw new AppError('INVALID', `Missing: ${field.key}`, { fields: field.key })
		out[field.key] = value
	}
	return out
}

/** It stopped because the day's logins were used up. */
const dayUsed = (row: Connection) => row.status === 'error' && row.error === TOO_MANY

/**
 * When the person may ask for another read. Ten minutes from the last try, not only the last success: a failed one
 * reached the bank too. Where it stopped to wait for a code, the limit on codes is enough. A used up day is waited out.
 */
const readableAt = (row: Connection) => {
	if (row.status === 'needs_otp') return 0
	const started = row.startedAt?.getTime() ?? 0
	return dayUsed(row)
		? Date.parse(opensAt(DAY, started))
		: Math.max(started, row.lastSyncAt?.getTime() ?? 0) + 10 * 60_000
}

export const bankRoutes = (deps: Deps) => {
	const { db, secrets } = deps
	const mine = async (userId: string, id: string) => {
		const [row] = await db
			.select()
			.from(connections)
			.where(and(eq(connections.id, id), eq(connections.userId, userId)))
		if (!row) throw new AppError('NOT_FOUND')
		return row
	}
	return (
		new Elysia()
			.use(authPlugin(deps))
			.get('/companies', () => COMPANIES, { auth: true })
			.get(
				'/connections',
				async ({ viewer: { user } }) => {
					const rows = await db
						.select()
						.from(connections)
						.where(eq(connections.userId, user.id))
						.orderBy(connections.createdAt)
					// What each connection has brought so far, for the progress screen.
					const read = await db
						.select({
							id: bankAccounts.connectionId,
							accounts: count(sql`distinct ${bankAccounts.id}`),
							transactions: count(transactions.id),
						})
						.from(bankAccounts)
						.leftJoin(transactions, eq(transactions.accountId, bankAccounts.id))
						.where(eq(bankAccounts.userId, user.id))
						.groupBy(bankAccounts.connectionId)
					return rows.map(c => {
						const counts = read.find(r => r.id === c.id)
						return {
							id: c.id,
							company: c.company,
							name: companyOf(c.company)?.name ?? c.company,
							color: companyOf(c.company)?.color ?? '#4B3BD3',
							status: c.status,
							error: c.error,
							lastSyncAt: c.lastSyncAt?.toISOString() ?? null,
							nextSyncAt: c.nextSyncAt?.toISOString() ?? null,
							/** Null when it can be asked for now. */
							waitUntil: readableAt(c) > Date.now() ? new Date(readableAt(c)).toISOString() : null,
							/** The day's logins are used up, so other details would not help either. */
							dayUsed: dayUsed(c),
							accounts: counts?.accounts ?? 0,
							transactions: counts?.transactions ?? 0,
						}
					})
				},
				{ auth: true },
			)
			.post(
				'/connections',
				async ({ viewer: { user }, body }) => {
					const [have] = await db.select({ n: count() }).from(connections).where(eq(connections.userId, user.id))
					if ((have?.n ?? 0) >= 20) throw new AppError('CONFLICT', 'Too many connections')
					const credentials = checked(body.company, body.credentials)
					// Counts the removed ones too: each takes a place in line and a login at a bank.
					if (!(await reserve(db, `bank:add:${user.id}`, { windowMs: DAY, max: 30 })))
						throw new AppError('RATE_LIMITED', 'Too many connections added today', { reason: 'bank_connections' })
					const id = newId('connection')
					await db.insert(connections).values({
						id,
						userId: user.id,
						company: body.company,
						sealed: await secrets.seal(JSON.stringify(credentials), AAD.connection(id)),
					})
					await logAccess(db, user.id, 'אני', `חיבור ${companyOf(body.company)?.name}`)
					return { id }
				},
				{ auth: true, body: t.Object({ company: t.String({ maxLength: 40 }), credentials: Credentials }) },
			)
			/** New login details, after the bank refused the old ones or the password changed. */
			.patch(
				'/connections/:id',
				async ({ viewer: { user }, params, body }) => {
					const row = await mine(user.id, params.id)
					const credentials = checked(row.company, body.credentials)
					await db
						.update(connections)
						.set({
							sealed: await secrets.seal(JSON.stringify(credentials), AAD.connection(row.id)),
							status: 'queued',
							error: null,
							failures: 0,
							nextSyncAt: null,
						})
						.where(eq(connections.id, row.id))
					await logAccess(db, user.id, 'אני', `עדכון פרטי חיבור ${companyOf(row.company)?.name}`)
					return ok
				},
				{ auth: true, params: IdParams, body: t.Object({ credentials: Credentials }) },
			)
			.post(
				'/connections/:id/sync',
				async ({ viewer: { user }, params }) => {
					const row = await mine(user.id, params.id)
					// `needs_otp` with an error is a read that stopped there: this starts it again with the saved details.
					if (row.status === 'syncing' || row.status === 'queued' || (row.status === 'needs_otp' && !row.error))
						return ok
					// The same wrong details again could lock the account at the bank.
					if (row.status === 'bad_credentials') throw new AppError('BAD_CREDENTIALS')
					if (readableAt(row) > Date.now())
						throw new AppError('RATE_LIMITED', dayUsed(row) ? 'Too many logins today' : 'Tried a few minutes ago', {
							reason: dayUsed(row) ? 'bank_day' : 'bank_wait',
							retryAt: new Date(readableAt(row)).toISOString(),
						})
					await db.update(connections).set({ status: 'queued', error: null }).where(eq(connections.id, row.id))
					return ok
				},
				{ auth: true, params: IdParams },
			)
			.post(
				'/connections/:id/otp',
				async ({ viewer: { user }, params, body }) => {
					const row = await mine(user.id, params.id)
					if (row.status !== 'needs_otp' || row.error) throw new AppError('CONFLICT', 'No code is waited for')
					await db
						.update(connections)
						.set({ otpSealed: await secrets.seal(body.code, AAD.connection(row.id)) })
						.where(eq(connections.id, row.id))
					return ok
				},
				{ auth: true, params: IdParams, body: t.Object({ code: t.String({ pattern: '^\\d{4,8}$' }) }) },
			)
			/** Disconnect: the login details are deleted. `keep` leaves the transactions already read. */
			.delete(
				'/connections/:id',
				async ({ viewer: { user }, params, query }) => {
					const row = await mine(user.id, params.id)
					if (query.keep)
						await db
							.update(bankAccounts)
							.set({ connectionId: null })
							.where(and(eq(bankAccounts.connectionId, row.id), ne(bankAccounts.kind, 'cash')))
					await db.delete(connections).where(eq(connections.id, row.id))
					await refreshPerson(db, user.id)
					await logAccess(
						db,
						user.id,
						'אני',
						`ניתוק ${companyOf(row.company)?.name}${query.keep ? '' : ' ומחיקת התנועות'}`,
					)
					return ok
				},
				{ auth: true, params: IdParams, query: t.Object({ keep: t.Optional(t.BooleanString()) }) },
			)
	)
}
