/**
 * The AI apps a user connected over MCP: one per OAuth client they consented to. Disconnecting deletes the consent and
 * revokes every token the app holds for that user, so its next MCP call is refused (routes/mcp.ts looks both up on
 * every call) and its refresh token gets nothing new.
 */
import { AppError } from 'core'
import {
	and,
	type Database,
	desc,
	eq,
	isNull,
	lt,
	notExists,
	oauthAccessTokens,
	oauthClients,
	oauthConsents,
	oauthRefreshTokens,
} from 'db'
import { logAccess } from '../log'
import { DAY } from '../usage'
import { hostOf, SCOPE_WRITE } from './oauth'

export interface ConnectedApp {
	clientId: string
	name: string
	site: string | null
	access: 'read' | 'write'
	connectedAt: string | null
	lastUsedAt: string | null
}

const appName = (client: { name: string | null; uri: string | null }) =>
	client.name?.trim() || hostOf(client.uri) || 'AI app'

export const listConnectedApps = async (db: Database, userId: string): Promise<ConnectedApp[]> => {
	const rows = await db
		.select({ consent: oauthConsents, client: { name: oauthClients.name, uri: oauthClients.uri } })
		.from(oauthConsents)
		.innerJoin(oauthClients, eq(oauthClients.clientId, oauthConsents.clientId))
		.where(eq(oauthConsents.userId, userId))
		.orderBy(desc(oauthConsents.createdAt))
	return rows.map(({ consent, client }) => ({
		clientId: consent.clientId,
		name: appName(client),
		site: hostOf(client.uri),
		access: consent.scopes.includes(SCOPE_WRITE) ? 'write' : 'read',
		connectedAt: consent.createdAt?.toISOString() ?? null,
		lastUsedAt: consent.lastUsedAt?.toISOString() ?? null,
	}))
}

/** One app off: its consent, its access and refresh tokens for this user, and a line in the activity log. */
export const disconnectApp = async (db: Database, input: { userId: string; clientId: string }): Promise<void> => {
	await db.transaction(async tx => {
		const [client] = await tx
			.select({ name: oauthClients.name, uri: oauthClients.uri })
			.from(oauthClients)
			.where(eq(oauthClients.clientId, input.clientId))
		const gone = await tx
			.delete(oauthConsents)
			.where(and(eq(oauthConsents.userId, input.userId), eq(oauthConsents.clientId, input.clientId)))
			.returning({ id: oauthConsents.id })
		if (!client || gone.length === 0) throw new AppError('NOT_FOUND')
		const now = new Date()
		await tx
			.update(oauthAccessTokens)
			.set({ revoked: now })
			.where(
				and(
					eq(oauthAccessTokens.userId, input.userId),
					eq(oauthAccessTokens.clientId, input.clientId),
					isNull(oauthAccessTokens.revoked),
				),
			)
		await tx
			.update(oauthRefreshTokens)
			.set({ revoked: now })
			.where(
				and(
					eq(oauthRefreshTokens.userId, input.userId),
					eq(oauthRefreshTokens.clientId, input.clientId),
					isNull(oauthRefreshTokens.revoked),
				),
			)
		await logAccess(tx, input.userId, 'אני', `ניתוק ${appName(client)}`)
	})
}

/**
 * Registration is open to anyone, so apps nobody connected go after a day, and tokens once they expire. An app that
 * comes back later registers again.
 */
export const pruneOAuth = async (db: Database): Promise<void> => {
	const now = new Date()
	await db.delete(oauthAccessTokens).where(lt(oauthAccessTokens.expiresAt, now))
	await db.delete(oauthRefreshTokens).where(lt(oauthRefreshTokens.expiresAt, now))
	const unused = (table: typeof oauthConsents | typeof oauthAccessTokens | typeof oauthRefreshTokens) =>
		notExists(db.select({ id: table.id }).from(table).where(eq(table.clientId, oauthClients.clientId)))
	await db
		.delete(oauthClients)
		.where(
			and(
				lt(oauthClients.createdAt, new Date(now.getTime() - DAY)),
				unused(oauthConsents),
				unused(oauthAccessTokens),
				unused(oauthRefreshTokens),
			),
		)
}
