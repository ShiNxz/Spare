/** The person: profile, settings, demo mode, devices, AI apps, the activity log, backup, export and deletion. */
import { AppError, CATEGORIES, INCOME_KINDS, isPushEndpoint, today, VERSION } from 'core'
import { and, count, connections, desc, eq, gt, isNull, alerts, ne, profiles, sessions, transactions, users } from 'db'
import { Elysia, t } from 'elysia'
import { authPlugin } from '../auth'
import type { Deps } from '../deps'
import { makeBackup, restoreBackup, whileRestoring } from '../lib/backup'
import { removeDemo, startDemo } from '../lib/demo'
import { householdOf, profileOf, refreshInside } from '../lib/finance'
import { readLog, logAccess } from '../lib/log'
import { disconnectApp, listConnectedApps } from '../lib/mcp/connections'
import { deletePerson } from '../lib/people'
import { deviceLabel, deviceView, listDevices, removeDevices, saveDevice } from '../lib/push'
import { sha256 } from '../lib/secrets'
import { homeOf } from '../lib/market'
import { AmountT, IdT, LatT, LonT, NameT, oneOf } from './schemas'

/** A cell that starts like a formula would run in Excel: a quote keeps it text. */
const cell = (value: string | number | null) => {
	if (typeof value === 'number') return String(value)
	const text = (value ?? '').replace(/^([=+\-@\t\r])/, "'$1")
	return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}
const file = (body: string, name: string, type: string) =>
	new Response(body, {
		headers: {
			'content-type': `${type}; charset=utf-8`,
			'content-disposition': `attachment; filename="${name}"`,
			'cache-control': 'no-store',
		},
	})

export const meRoutes = (deps: Deps) => {
	const { db, turns } = deps
	return (
		new Elysia()
			.use(authPlugin(deps))
			.get('/version', () => ({ version: VERSION }))
			.get(
				'/me',
				async ({ viewer: { user } }) => {
					const profile = await profileOf(db, user.id)
					const [unread] = await db
						.select({ n: count() })
						.from(alerts)
						.where(and(eq(alerts.userId, user.id), isNull(alerts.readAt)))
					const [connected] = await db.select({ n: count() }).from(connections).where(eq(connections.userId, user.id))
					const household = await householdOf(db, user.id)
					return {
						id: user.id,
						name: user.name,
						phone: user.phoneNumber,
						settings: {
							monthStart: profile.monthStart,
							monthStartDay: profile.monthStartDay,
							hideAmounts: profile.hideAmounts,
							floor: profile.floor,
							emergencyMonths: profile.emergencyMonths,
							weeklyDigest: profile.weeklyDigest,
							aiEnabled: profile.aiEnabled,
						},
						home: await homeOf(db, user.id),
						ownHome: profile.homeLat !== null,
						demo: profile.demo,
						onboarded: profile.onboardedAt !== null,
						terms: profile.termsAt !== null,
						intake: profile.intakeHash !== null,
						connections: connected?.n ?? 0,
						unread: unread?.n ?? 0,
						household: household ? { id: household.id, name: household.name } : null,
						ai: deps.claude !== null,
						pushKey: deps.push.publicKey,
						version: VERSION,
					}
				},
				{ auth: true },
			)
			.patch(
				'/me',
				async ({ viewer: { user }, body }) => {
					const { name, home, ...settings } = body
					await profileOf(db, user.id)
					if (name) await db.update(users).set({ name: name.trim() }).where(eq(users.id, user.id))
					const change = {
						...settings,
						...(home === undefined
							? {}
							: { homeLabel: home?.label ?? null, homeLat: home?.lat ?? null, homeLon: home?.lon ?? null }),
					}
					if (Object.keys(change).length) await db.update(profiles).set(change).where(eq(profiles.userId, user.id))
					if (settings.aiEnabled !== undefined)
						await logAccess(db, user.id, 'אני', settings.aiEnabled ? 'הפעלת מנהל הכספים' : 'כיבוי מנהל הכספים')
					return { ok: true as const }
				},
				{
					auth: true,
					body: t.Object({
						name: t.Optional(NameT),
						monthStart: t.Optional(oneOf(['fixed', 'salary'])),
						monthStartDay: t.Optional(t.Integer({ minimum: 1, maximum: 28 })),
						hideAmounts: t.Optional(t.Boolean()),
						floor: t.Optional(AmountT),
						emergencyMonths: t.Optional(t.Integer({ minimum: 1, maximum: 24 })),
						weeklyDigest: t.Optional(t.Boolean()),
						aiEnabled: t.Optional(t.Boolean()),
						home: t.Optional(t.Nullable(t.Object({ label: NameT, lat: LatT, lon: LonT }))),
					}),
				},
			)
			.post(
				'/me/onboarded',
				async ({ viewer: { user } }) => {
					await profileOf(db, user.id)
					await db
						.update(profiles)
						.set({ onboardedAt: new Date() })
						.where(and(eq(profiles.userId, user.id), isNull(profiles.onboardedAt)))
					return { ok: true as const }
				},
				{ auth: true },
			)
			.post(
				'/me/terms',
				async ({ viewer: { user } }) => {
					await profileOf(db, user.id)
					await db.update(profiles).set({ termsAt: new Date() }).where(eq(profiles.userId, user.id))
					return { ok: true as const }
				},
				{ auth: true },
			)
			.post(
				'/me/demo',
				async ({ viewer: { user } }) => {
					await startDemo(db, user.id)
					return { ok: true as const }
				},
				{ auth: true },
			)
			.delete(
				'/me/demo',
				async ({ viewer: { user } }) => {
					await removeDemo(db, user.id)
					return { ok: true as const }
				},
				{ auth: true },
			)
			.get('/me/log', async ({ viewer: { user } }) => readLog(db, user.id), { auth: true })
			.get(
				'/me/apps',
				async ({ viewer: { user } }) => ({
					address: `${deps.env.webUrl}/api/mcp`,
					apps: await listConnectedApps(db, user.id),
				}),
				{ auth: true },
			)
			.delete(
				'/me/apps/:clientId',
				async ({ viewer: { user }, params }) => {
					await disconnectApp(db, { userId: user.id, clientId: params.clientId })
					return { ok: true as const }
				},
				{ auth: true, params: t.Object({ clientId: t.String({ maxLength: 200 }) }) },
			)
			/** The token for the iPhone automation: shown once, stored hashed. */
			.post(
				'/me/intake',
				async ({ viewer: { user } }) => {
					await profileOf(db, user.id)
					const token = `yitra_in_${Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString('base64url')}`
					await db
						.update(profiles)
						.set({ intakeHash: sha256(token) })
						.where(eq(profiles.userId, user.id))
					await logAccess(db, user.id, 'אני', 'יצירת מפתח ל-Apple Pay')
					return { token, url: `${deps.env.webUrl}/api/intake/apple-pay` }
				},
				{ auth: true },
			)
			.delete(
				'/me/intake',
				async ({ viewer: { user } }) => {
					await db.update(profiles).set({ intakeHash: null }).where(eq(profiles.userId, user.id))
					await logAccess(db, user.id, 'אני', 'ביטול המפתח ל-Apple Pay')
					return { ok: true as const }
				},
				{ auth: true },
			)
			/** Where this person is signed in. The session token never leaves the server. */
			.get(
				'/me/sessions',
				async ({ viewer: { user }, request }) => {
					const here = (await deps.auth.getSession(request.headers))?.session.id
					const rows = await db
						.select()
						.from(sessions)
						.where(and(eq(sessions.userId, user.id), gt(sessions.expiresAt, new Date())))
						.orderBy(desc(sessions.updatedAt))
						.limit(100)
					return rows.map(row => ({
						id: row.id,
						label: deviceLabel(row.userAgent, false),
						here: row.id === here,
						signedInAt: row.createdAt.toISOString(),
						seenAt: row.updatedAt.toISOString(),
					}))
				},
				{ auth: true },
			)
			/** Signs out everywhere but here, or one other place with `id`. */
			.delete(
				'/me/sessions',
				async ({ viewer: { user }, query, request }) => {
					const here = (await deps.auth.getSession(request.headers))?.session.id
					if (!here) throw new AppError('UNAUTHORIZED')
					const gone = await db
						.delete(sessions)
						.where(
							and(
								eq(sessions.userId, user.id),
								ne(sessions.id, here),
								query.id ? eq(sessions.id, query.id) : undefined,
							),
						)
						.returning({ id: sessions.id })
					if (gone.length) await logAccess(db, user.id, 'אני', 'יציאה ממכשירים אחרים')
					return { count: gone.length }
				},
				{ auth: true, query: t.Object({ id: t.Optional(t.String({ maxLength: 60 })) }) },
			)
			.get('/me/devices', async ({ viewer: { user } }) => (await listDevices(db, user.id)).map(deviceView), {
				auth: true,
			})
			.post(
				'/me/devices',
				async ({ viewer: { user }, body, request }) => {
					if (!deps.push.publicKey) throw new AppError('NOT_CONFIGURED')
					if (!isPushEndpoint(body.endpoint)) throw new AppError('PUSH_UNSUPPORTED')
					const device = await saveDevice(db, user.id, {
						endpoint: new URL(body.endpoint).href,
						p256dh: body.p256dh,
						auth: body.auth,
						label: deviceLabel(request.headers.get('user-agent'), body.installed),
					})
					await deps.push.send([device], () => ({
						title: 'ההתראות פועלות',
						body: 'מעכשיו נעדכן כשמשהו דורש תשומת לב.',
						url: '/alerts',
						tag: 'hello',
					}))
					return deviceView(device)
				},
				{
					auth: true,
					body: t.Object({
						endpoint: t.String({ maxLength: 1000 }),
						p256dh: t.String({ maxLength: 200 }),
						auth: t.String({ maxLength: 100 }),
						installed: t.Boolean(),
					}),
				},
			)
			.delete(
				'/me/devices/:id',
				async ({ viewer: { user }, params }) => {
					await removeDevices(db, user.id, { ids: [params.id] })
					return { ok: true as const }
				},
				{ auth: true, params: t.Object({ id: IdT }) },
			)
			.post(
				'/me/devices/forget',
				async ({ viewer: { user }, body }) => {
					await removeDevices(db, user.id, { endpoint: body.endpoint })
					return { ok: true as const }
				},
				{ auth: true, body: t.Object({ endpoint: t.String({ maxLength: 1000 }) }) },
			)
			.get(
				'/me/export.csv',
				async ({ viewer: { user } }) =>
					turns(user.id, async () => {
						const rows = await db.query.transactions.findMany({
							where: eq(transactions.userId, user.id),
							orderBy: (tx, { desc }) => desc(tx.bookedOn),
						})
						const head = [
							'תאריך',
							'תאריך חיוב',
							'שם',
							'סכום',
							'קטגוריה',
							'סוג',
							'סוג הכנסה',
							'תשלום',
							'מטבע מקור',
							'סכום מקור',
							'משותף',
							'הערה',
						]
						const kinds = {
							expense: 'הוצאה',
							income: 'הכנסה',
							refund: 'זיכוי',
							transfer: 'העברה בין חשבונות',
							card_payment: 'חיוב כרטיס',
						}
						const lines = rows
							.filter(r => !r.matchedId)
							.map(r =>
								[
									r.bookedOn,
									r.chargedOn,
									r.description,
									r.amount / 100,
									CATEGORIES[r.category],
									kinds[r.kind],
									r.incomeKind ? INCOME_KINDS[r.incomeKind] : '',
									r.installmentTotal ? `${r.installmentNumber} מתוך ${r.installmentTotal}` : '',
									r.originalCurrency,
									r.originalAmount === null ? '' : r.originalAmount / 100,
									r.shared ? 'כן' : '',
									r.note,
								]
									.map(cell)
									.join(','),
							)
						await logAccess(db, user.id, 'אני', 'ייצוא לאקסל')
						return file(`\uFEFF${[head.join(','), ...lines].join('\r\n')}`, `transactions-${today()}.csv`, 'text/csv')
					}),
				{ auth: true },
			)
			.get(
				'/me/backup',
				async ({ viewer: { user } }) =>
					turns(user.id, async () => {
						const backup = await makeBackup(db, user.id)
						await logAccess(db, user.id, 'אני', 'הורדת גיבוי')
						return file(JSON.stringify(backup), `backup-${today()}.json`, 'application/json')
					}),
				{ auth: true },
			)
			.post(
				'/me/restore',
				async ({ viewer: { user }, body }) => {
					// Together: one that cannot be worked through is not kept, and the next one waits for the end of both.
					const restored = await whileRestoring(
						user.id,
						db.transaction(async tx => {
							const done = await restoreBackup(tx, user.id, body)
							await refreshInside(tx, user.id)
							return done
						}),
					)
					await logAccess(db, user.id, 'אני', 'שחזור מגיבוי')
					return restored
				},
				{ auth: true, body: t.Unknown() },
			)
			/** Everything goes, for good. The phone number typed again is the confirmation. */
			.post(
				'/me/delete',
				async ({ viewer: { user }, body }) => {
					if (body.phone.replace(/\D/g, '').slice(-9) !== (user.phoneNumber ?? '').replace(/\D/g, '').slice(-9))
						throw new AppError('INVALID', 'The phone number does not match')
					await deletePerson(db, user.id)
					return { ok: true as const }
				},
				{ auth: true, body: t.Object({ phone: t.String({ maxLength: 20 }) }) },
			)
	)
}
