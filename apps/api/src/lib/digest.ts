/** The weekly digest, the month's summary, and pushing alerts to phones. */
import { addDays, CATEGORIES, daysBetween, formatIls, inCycle, countsOn, netSpend, today, weekday } from 'core'
import {
	alerts,
	and,
	asc,
	type Database,
	desc,
	eq,
	gte,
	inArray,
	isNotNull,
	isNull,
	lte,
	or,
	profiles,
	pushDevices,
	sql,
} from 'db'
import { addAlerts, loadBook, overviewOf, refreshAlerts, trendsOf } from './finance'
import type { Logger } from './logger'
import type { PushSender } from './push'

export const israelHour = (now = new Date()): number =>
	Number(
		new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hourCycle: 'h23' }).format(now),
	)

/** Once a day after nine: what changes with the calendar alone (a payment that did not come, a yearly one near). */
export const dailyRound = async (deps: { db: Database; logger: Logger }, now = new Date()): Promise<number> => {
	if (israelHour(now) < 9) return 0
	const { db, logger } = deps
	const day = today(now)
	const people = await db.select().from(profiles).where(isNotNull(profiles.onboardedAt))
	let sent = 0
	for (const profile of people) {
		try {
			sent += await refreshAlerts(db, profile.userId, day)
			const book = await loadBook(db, profile.userId, day)
			if (book.rows.length === 0) continue
			if (profile.weeklyDigest && weekday(day) === 0) {
				const from = addDays(day, -7)
				const week = book.txs.filter(tx => tx.bookedOn >= from && tx.bookedOn < day)
				const o = await overviewOf(db, profile.userId, day)
				const next = o.expectedBills.filter(b => daysBetween(day, b.on) <= 7)
				sent += await addAlerts(db, profile.userId, [
					{
						kind: 'weekly',
						key: `week:${day}`,
						level: 'low',
						url: '/',
						title: 'השבוע שלך',
						body: `הוצאת ${formatIls(-netSpend(week))} בשבוע האחרון. ${o.free >= 0 ? `נשאר פנוי ${formatIls(o.free)} עד סוף החודש` : `החודש חורג כרגע ב-${formatIls(-o.free)}`}.${next.length ? ` בשבוע הקרוב יורדים ${next.length === 1 ? next[0]?.name : `${next.length} תשלומים`} בסך ${formatIls(-next.reduce((a, b) => a + b.amount, 0))}.` : ''}`,
					},
				])
			}
			// Three days in, so late card charges of the closed month are there.
			if (daysBetween(book.cycle.start, day) === 3 && book.txs.some(tx => inCycle(countsOn(tx), book.previous))) {
				const last = (await trendsOf(db, profile.userId, 2))[0]
				const top = last?.categories[0]
				if (last)
					sent += await addAlerts(db, profile.userId, [
						{
							kind: 'month_summary',
							key: `month:${last.cycle.start}`,
							level: 'low',
							url: '/trends',
							title: 'סיכום החודש שנגמר',
							body: `נכנסו ${formatIls(last.income)} ויצאו ${formatIls(last.spent)}. ${last.income >= last.spent ? `נשארו ${formatIls(last.income - last.spent)}` : `יצאו ${formatIls(last.spent - last.income)} יותר ממה שנכנס`}.${top ? ` הכי הרבה הלך על ${CATEGORIES[top.category]}: ${formatIls(top.amount)}.` : ''}`,
						},
					])
			}
		} catch (error) {
			logger.error('daily round failed', { userId: profile.userId, error })
		}
	}
	return sent
}

const PUSHED_LOW = ['weekly', 'month_summary', 'ai', 'comment'] as const

/** So many of one person's alerts in a round: whoever has many waiting does not hold the others up. */
const ROUND_EACH = 10

/** Sends waiting alerts. At night only the urgent ones go; the rest wait for the morning. */
export const pushAlerts = async (
	deps: { db: Database; push: PushSender; logger: Logger },
	now = new Date(),
): Promise<number> => {
	const { db, push } = deps
	const hour = israelHour(now)
	const night = hour >= 22 || hour < 8
	const urgent = eq(alerts.level, 'high')
	// Only what may go now takes a place: rows that are never pushed would fill the round and hide the rest.
	const waiting = db
		.select({
			id: alerts.id,
			place: sql<number>`row_number() over (partition by ${alerts.userId} order by ${urgent} desc, ${alerts.createdAt})`
				.mapWith(Number)
				.as('place'),
		})
		.from(alerts)
		.where(
			and(
				isNull(alerts.pushedAt),
				isNull(alerts.readAt),
				gte(alerts.createdAt, new Date(now.getTime() - 20 * 3_600_000)),
				night ? urgent : or(urgent, inArray(alerts.kind, [...PUSHED_LOW])),
			),
		)
		.as('waiting')
	const ready = (
		await db
			.select({ alert: alerts })
			.from(alerts)
			.innerJoin(waiting, eq(waiting.id, alerts.id))
			.where(lte(waiting.place, ROUND_EACH))
			.orderBy(desc(urgent), asc(waiting.place), asc(alerts.createdAt))
			.limit(100)
	).map(row => row.alert)
	if (!ready.length) return 0
	const devices = push.publicKey
		? await db
				.select()
				.from(pushDevices)
				.where(inArray(pushDevices.userId, [...new Set(ready.map(a => a.userId))]))
		: []
	const hidden = new Set(
		(await db.select({ id: profiles.userId }).from(profiles).where(eq(profiles.hideAmounts, true))).map(p => p.id),
	)
	let sent = 0
	for (const alert of ready) {
		const mine = devices.filter(d => d.userId === alert.userId)
		// Amounts hidden in the app stay hidden on the lock screen.
		const say = (text: string) =>
			hidden.has(alert.userId) ? text.replace(/-?[\d,.]+\s?₪|₪\s?-?[\d,.]+/g, '•••') : text
		const result = mine.length
			? await push.send(mine, () => ({ title: say(alert.title), body: say(alert.body), url: alert.url, tag: alert.id }))
			: { sent: 0, retry: false }
		sent += result.sent
		if (!result.retry) await db.update(alerts).set({ pushedAt: now }).where(eq(alerts.id, alert.id))
	}
	return sent
}
