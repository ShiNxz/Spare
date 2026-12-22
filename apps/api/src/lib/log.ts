import { accessLog, and, desc, type Executor, eq, gte } from 'db'

/** Writes who did or saw what. `quietMinutes`: the same line is not repeated within that time. */
export const logAccess = async (db: Executor, userId: string, actor: string, action: string, quietMinutes = 0) => {
	if (quietMinutes) {
		const [recent] = await db
			.select({ id: accessLog.id })
			.from(accessLog)
			.where(
				and(
					eq(accessLog.userId, userId),
					eq(accessLog.actor, actor),
					eq(accessLog.action, action),
					gte(accessLog.createdAt, new Date(Date.now() - quietMinutes * 60_000)),
				),
			)
			.limit(1)
		if (recent) return
	}
	await db.insert(accessLog).values({ userId, actor, action })
}

export const readLog = async (db: Executor, userId: string) =>
	(
		await db.select().from(accessLog).where(eq(accessLog.userId, userId)).orderBy(desc(accessLog.createdAt)).limit(200)
	).map(row => ({ ...row, createdAt: row.createdAt.toISOString() }))
