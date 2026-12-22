/** Talking with the money manager. An answer can take a minute, so asking returns at once and the screen reads on. */
import { AppError, isAppError } from 'core'
import { Elysia, t } from 'elysia'
import { authPlugin } from '../auth'
import type { Deps } from '../deps'
import { aiMessages, eq } from 'db'
import { ask, changesOf, checkAiBudget, messagesOf, threadOf } from '../lib/ai'
import { logAccess } from '../lib/log'
import { profileOf } from '../lib/finance'

export const aiRoutes = (deps: Deps) => {
	const { db, claude, logger } = deps
	/** One question at a time per person; what went wrong with the last one. */
	const busy = new Map<string, string>()
	const failed = new Map<string, { error: string; reason: string | null; retryAt: string | null }>()
	/** What still holds: not after the manager was turned on again, or the allowance opened. */
	const failureOf = (userId: string, enabled: boolean) => {
		const last = failed.get(userId)
		if (!last || (last.error === 'AI_OFF' && enabled) || (last.retryAt && last.retryAt <= new Date().toISOString()))
			return null
		return last
	}
	return (
		new Elysia({ prefix: '/ai' })
			.use(authPlugin(deps))
			.get(
				'',
				async ({ viewer: { user } }) => {
					const thread = await threadOf(db, user.id)
					const rows = thread ? await messagesOf(db, user.id, thread) : []
					const messages = rows.filter(r => r.text).map(r => ({ id: r.id, role: r.role, text: r.text ?? '' }))
					const changes = changesOf(rows)
					const question = busy.get(user.id) ?? null
					const shown = question !== null && rows.filter(r => r.role === 'user' && r.text).at(-1)?.text === question
					const enabled = (await profileOf(db, user.id)).aiEnabled
					const failure = failureOf(user.id, enabled)
					return {
						enabled,
						configured: claude !== null,
						messages,
						/** What it changed in the app during this conversation, each after the message it belongs under. */
						changes,
						waiting: question !== null,
						question: shown ? null : question,
						error: failure?.error ?? null,
						/** 'ai_budget' beside RATE_LIMITED: today's allowance ran out in the middle of the answer. */
						errorReason: failure?.reason ?? null,
						/** When asking works again, if that is known (ISO). */
						errorRetryAt: failure?.retryAt ?? null,
					}
				},
				{ auth: true },
			)
			/** Every conversation kept here, for good. */
			.delete(
				'',
				async ({ viewer: { user } }) => {
					if (busy.has(user.id)) throw new AppError('CONFLICT', 'Still answering')
					await db.delete(aiMessages).where(eq(aiMessages.userId, user.id))
					failed.delete(user.id)
					await logAccess(db, user.id, 'אני', 'מחיקת השיחות עם מנהל הכספים')
					return { ok: true as const }
				},
				{ auth: true },
			)
			.post(
				'/ask',
				async ({ viewer: { user }, body }) => {
					if (!claude) throw new AppError('NOT_CONFIGURED')
					if (!(await profileOf(db, user.id)).aiEnabled) throw new AppError('AI_OFF')
					await checkAiBudget(db, user.id, deps.env.aiBudget)
					if (busy.has(user.id)) throw new AppError('CONFLICT', 'Still answering')
					if (!deps.limiter.take(`ai:${user.id}`, null, { windowMs: 3_600_000, max: 60 }).ok)
						throw new AppError('RATE_LIMITED')
					busy.set(user.id, body.question)
					failed.delete(user.id)
					ask({ db, claude, logger, budget: deps.env.aiBudget }, user, body.question, body.fresh)
						.catch(error =>
							failed.set(user.id, {
								error: isAppError(error) ? (error.code === 'INVALID' ? error.message : error.code) : 'INTERNAL',
								reason: isAppError(error) && error.params?.reason ? String(error.params.reason) : null,
								retryAt: isAppError(error) && error.params?.retryAt ? String(error.params.retryAt) : null,
							}),
						)
						.finally(() => busy.delete(user.id))
					return { ok: true as const }
				},
				{
					auth: true,
					body: t.Object({ question: t.String({ minLength: 1, maxLength: 2000 }), fresh: t.Optional(t.Boolean()) }),
				},
			)
	)
}
