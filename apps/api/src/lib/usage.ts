/** Limits that must hold across restarts and processes (packages/db usage_counters). Fixed windows. */
import { type Database, lt, sql, usageCounters } from 'db'

export const HOUR = 3_600_000
export const DAY = 24 * HOUR

const windowOf = (windowMs: number, now: number) => new Date(Math.floor(now / windowMs) * windowMs)

/** When an allowance used up at `now` opens again. */
export const opensAt = (windowMs: number, now = Date.now()): string =>
	new Date(windowOf(windowMs, now).getTime() + windowMs).toISOString()

/**
 * Takes `amount` from an allowance before the thing is done, in one statement, so requests side by side cannot both
 * pass on the last one. False, and nothing taken, when it would go over `max`.
 */
export const reserve = async (
	db: Database,
	key: string,
	limit: { windowMs: number; max: number },
	amount = 1,
	now = Date.now(),
): Promise<boolean> => {
	if (amount > limit.max) return false
	const rows = await db
		.insert(usageCounters)
		.values({ key, windowStart: windowOf(limit.windowMs, now), used: amount })
		.onConflictDoUpdate({
			target: [usageCounters.key, usageCounters.windowStart],
			set: { used: sql`${usageCounters.used} + ${amount}` },
			setWhere: sql`${usageCounters.used} + ${amount} <= ${limit.max}`,
		})
		.returning({ used: usageCounters.used })
	return rows.length > 0
}

/** Adds what was really used, with no limit (tokens are known only after the answer). */
export const record = async (db: Database, key: string, windowMs: number, amount: number, now = Date.now()) => {
	await db
		.insert(usageCounters)
		.values({ key, windowStart: windowOf(windowMs, now), used: amount })
		.onConflictDoUpdate({
			target: [usageCounters.key, usageCounters.windowStart],
			set: { used: sql`${usageCounters.used} + ${amount}` },
		})
}

export const usedIn = async (db: Database, key: string, windowMs: number, now = Date.now()): Promise<number> => {
	const row = await db.query.usageCounters.findFirst({
		where: (t, { and, eq }) => and(eq(t.key, key), eq(t.windowStart, windowOf(windowMs, now))),
	})
	return row?.used ?? 0
}

export const pruneUsage = (db: Database) =>
	db.delete(usageCounters).where(lt(usageCounters.windowStart, new Date(Date.now() - 3 * DAY)))
